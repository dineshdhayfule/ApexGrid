"""In-memory single-model (`auto`) static web archive exporter for ApexGrid."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

_REPO_ROOT = Path(__file__).resolve().parents[1]
_SRC_DIR = _REPO_ROOT / "src"
if _SRC_DIR.is_dir() and str(_SRC_DIR) not in sys.path:
    sys.path.insert(0, str(_SRC_DIR))

from apexgrid.data.calendar_service import CalendarEvent, CalendarService
from apexgrid.data.data_loader import DataLoader
from apexgrid.features.season_features import classify_race_status
from apexgrid.pipeline import RacePredictionPipeline
from apexgrid.pipeline.post_race_evaluator import PostRaceEvaluator
from apexgrid.services import ReadinessAuditService
from apexgrid.utils.logging_utils import get_logger
from apexgrid.utils.paths import get_runtime_root, resolve_config_file
from apexgrid.utils.team_mapping import normalize_team_name

logger = get_logger(__name__)


def _clean_num(val: Any, decimals: Optional[int] = None) -> Optional[float | int]:
    """Convert numpy/pandas numeric values to JSON-safe Python numbers or None."""
    if val is None:
        return None
    try:
        f = float(val)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(f):
        return None
    if decimals is not None:
        return round(f, decimals)
    if f.is_integer():
        return int(f)
    return f


def _clean_int(val: Any) -> Optional[int]:
    num = _clean_num(val)
    return int(round(num)) if num is not None else None


def _clean_str(val: Any) -> Optional[str]:
    if val is None:
        return None
    s = str(val).strip()
    return None if s in ("", "nan", "None", "NaT") else s


def _dump_json(payload: Any) -> str:
    """Serialize JSON compactly to minimize archive byte size and parse time."""
    return json.dumps(payload, separators=(",", ":"))


def _sha256_file(path: Path) -> Optional[str]:
    """Return hex SHA-256 digest of a file if it exists."""
    if not path.is_file():
        return None
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build_season_index_payload(year: int, predictions_payload: Dict[str, Any]) -> Dict[str, Any]:
    """Build lightweight season_<year>_index.json without simulation/driver arrays."""
    rounds_index: List[Dict[str, Any]] = []
    for r in predictions_payload.get("rounds", []):
        if not isinstance(r, dict):
            continue
        root_stage = str(r.get("stage") or "post_race")
        raw_stages = r.get("stages")
        stage_keys = [str(k) for k in raw_stages.keys()] if isinstance(raw_stages, dict) else []
        cached_stages = list(dict.fromkeys([*stage_keys, root_stage]))
        raw_preds = r.get("predictions")
        preds: List[Any] = raw_preds if isinstance(raw_preds, list) else []
        raw_ev = r.get("evaluation")
        ev: Dict[str, Any] = raw_ev if isinstance(raw_ev, dict) else {}
        rounds_index.append(
            {
                "round": r.get("round"),
                "track_key": r.get("track_key"),
                "race_name": r.get("race_name"),
                "stage": root_stage,
                "evaluated": bool(r.get("evaluated", False)),
                "status_quality": r.get("status_quality"),
                "winner_hit": bool(r.get("winner_hit", False)),
                "winner_in_podium": bool(r.get("winner_in_podium", False)),
                "n_simulations": r.get("n_simulations"),
                "model_name": r.get("model_name"),
                "selection_method": r.get("selection_method"),
                "selection_mae": r.get("selection_mae"),
                "weights": r.get("weights"),
                "cached_stages": cached_stages,
                "driver_count": len(preds),
                "starters": ev.get("starters") if ev.get("starters") is not None else len(preds),
                "evaluation": ev,
            }
        )
    return {
        "schema_version": predictions_payload.get("schema_version", 2),
        "season": year,
        "model_mode": predictions_payload.get("model_mode", "auto"),
        "n_simulations": predictions_payload.get("n_simulations", 10000),
        "summary": predictions_payload.get("summary") or {},
        "rounds": rounds_index,
    }


def _load_tracks_config(root_dir: Path) -> Dict[str, Any]:
    cfg_path = resolve_config_file("tracks.json", root_dir)
    data = json.loads(cfg_path.read_text(encoding="utf-8"))
    return data.get("tracks", {}) if isinstance(data, dict) else {}


def _session_name_to_slug(name: str) -> str:
    s = name.strip().lower()
    if s in ("practice 1", "fp1"):
        return "fp1"
    if s in ("practice 2", "fp2"):
        return "fp2"
    if s in ("practice 3", "fp3"):
        return "fp3"
    if s in ("sprint qualifying", "sprint shootout", "sprint_qualifying"):
        return "sprint_qualifying"
    if s in ("sprint", "sprint race", "sprint_race"):
        return "sprint_race"
    if s == "qualifying":
        return "qualifying"
    if s == "race":
        return "race"
    return s.replace(" ", "_")


def _to_utc_iso(raw_ts: Any) -> Optional[str]:
    if raw_ts is None:
        return None
    s = str(raw_ts).strip()
    if not s or s in ("nan", "None", "NaT"):
        return None
    try:
        ts = pd.Timestamp(s)
        if pd.isna(ts):
            return None
        if ts.tzinfo is not None:
            ts = ts.tz_convert(timezone.utc)
        return ts.strftime("%Y-%m-%dT%H:%M:%SZ")
    except (ValueError, TypeError) as exc:
        logger.debug("Unable to parse timestamp %r as UTC ISO: %s", s, exc)
        return s


def _map_sessions_list(raw_sessions: Any) -> List[Dict[str, str]]:
    if isinstance(raw_sessions, list):
        out: List[Dict[str, str]] = []
        for item in raw_sessions:
            if not isinstance(item, dict):
                continue
            name = _clean_str(item.get("name"))
            utc_val = _to_utc_iso(item.get("utc"))
            if name and utc_val:
                slug = _clean_str(item.get("slug")) or _session_name_to_slug(name)
                out.append({"name": name, "slug": slug, "utc": utc_val})
        return sorted(out, key=lambda x: x["utc"])
    if isinstance(raw_sessions, dict):
        out = []
        for s_name, s_dt in raw_sessions.items():
            utc_val = _to_utc_iso(s_dt)
            if s_name and utc_val:
                out.append({"name": str(s_name), "slug": _session_name_to_slug(str(s_name)), "utc": utc_val})
        return sorted(out, key=lambda x: x["utc"])
    return []


def _resolve_event_track_key(year: int, ev: CalendarEvent) -> str:
    """Resolve canonical track_key, disambiguating same-circuit double-headers."""
    t_key = ev.circuit_key or ev.location.lower().replace(" ", "_")
    ev_name = (getattr(ev, "event_name", None) or "").lower()
    if t_key == "austria" and ("styria" in ev_name or (year == 2021 and int(ev.round_number) == 8)):
        return "styria"
    return t_key


def _discover_season_rounds(
    root_dir: Path,
    year: int,
    tracks_config: Dict[str, Any],
) -> List[Dict[str, Any]]:
    """Discover rounds from CalendarService cache/live or existing circuits JSON."""
    events: List[CalendarEvent] = []
    try:
        cal = CalendarService(root_dir=root_dir, enable_cache=True)
        cached = cal._read_schedule_cache(year)
        if cached is not None and cached[0]:
            events = cached[0]
        else:
            events = cal.get_season_schedule(year)
    except (OSError, ValueError, RuntimeError) as exc:
        logger.warning("Calendar discovery failed for %s: %s", year, exc)
        events = []

    if events:
        rounds: List[Dict[str, Any]] = []
        for ev in events:
            t_key = _resolve_event_track_key(year, ev)
            cfg = tracks_config.get(t_key, {})
            sessions_list = _map_sessions_list(getattr(ev, "sessions", None))
            rounds.append(
                {
                    "round": int(ev.round_number),
                    "track_key": t_key,
                    "display_name": cfg.get("display_name") or ev.event_name,
                    "circuit_name": cfg.get("circuit_name") or ev.circuit_name,
                    "country": cfg.get("country") or ev.country,
                    "location": ev.location or "",
                    "event_date": ev.event_date,
                    "weekend_start_utc": sessions_list[0]["utc"] if sessions_list else None,
                    "weekend_end_utc": sessions_list[-1]["utc"] if sessions_list else None,
                    "timezone": getattr(ev, "timezone", None) or cfg.get("timezone") or getattr(ev, "utc_offset", None),
                    "is_sprint": bool(ev.is_sprint),
                    "sessions": sessions_list,
                }
            )
        return sorted(rounds, key=lambda r: r["round"])

    fallback_circuits = root_dir / "web" / "public" / "data" / f"circuits_{year}.json"
    if fallback_circuits.is_file():
        payload = json.loads(fallback_circuits.read_text(encoding="utf-8"))
        return list(payload.get("circuits", []))
    return []


def build_circuits_payload(
    year: int,
    rounds: List[Dict[str, Any]],
    tracks_config: Dict[str, Any],
) -> Dict[str, Any]:
    """Build circuits_<year>.json payload from calendar rounds and tracks.json."""
    circuits: List[Dict[str, Any]] = []
    for r in rounds:
        t_key = r["track_key"]
        cfg = tracks_config.get(t_key, {})
        sessions_list = _map_sessions_list(r.get("sessions"))
        circuits.append(
            {
                "round": r["round"],
                "track_key": t_key,
                "display_name": cfg.get("display_name") or r.get("display_name") or t_key.title(),
                "circuit_name": cfg.get("circuit_name") or r.get("circuit_name") or "",
                "country": cfg.get("country") or r.get("country") or "",
                "location": r.get("location", ""),
                "event_date": r.get("event_date"),
                "weekend_start_utc": r.get("weekend_start_utc") or (sessions_list[0]["utc"] if sessions_list else None),
                "weekend_end_utc": r.get("weekend_end_utc") or (sessions_list[-1]["utc"] if sessions_list else None),
                "timezone": r.get("timezone") or cfg.get("timezone"),
                "is_sprint": bool(r.get("is_sprint", False)),
                "sessions": sessions_list,
                "topology": {
                    "circuit_type": cfg.get("circuit_type", "permanent"),
                    "track_length_km": cfg.get("track_length_km"),
                    "laps": cfg.get("laps"),
                    "turns": cfg.get("turns"),
                    "drs_zones": cfg.get("drs_zones"),
                    "downforce_level": cfg.get("downforce_level"),
                    "tyre_stress": cfg.get("tyre_stress"),
                    "full_throttle_pct": cfg.get("full_throttle_pct"),
                    "overtaking_ease": cfg.get("overtaking_ease"),
                    "first_gp_year": cfg.get("first_gp_year"),
                    "lap_record": cfg.get("lap_record"),
                },
            }
        )
    return {
        "season": year,
        "count": len(circuits),
        "circuits": circuits,
    }


_GP_POINTS = {1: 25.0, 2: 18.0, 3: 15.0, 4: 12.0, 5: 10.0, 6: 8.0, 7: 6.0, 8: 4.0, 9: 2.0, 10: 1.0}
_SPRINT_POINTS = {1: 8.0, 2: 7.0, 3: 6.0, 4: 5.0, 5: 4.0, 6: 3.0, 7: 2.0, 8: 1.0}


def _is_classified_status(status: Optional[str]) -> bool:
    s = (status or "").strip()
    if not s:
        return True
    return classify_race_status(s) == "FINISHED"


def _load_sprint_results(root_dir: Path, year: int, round_num: int) -> Dict[str, Dict[str, Any]]:
    """Load sprint race classification & points from raw season CSV if available."""
    csv_path = root_dir / "data" / "raw" / "season" / str(year) / f"{year}_round_{round_num}_sprint_race.csv"
    if not csv_path.is_file():
        return {}
    try:
        df = pd.read_csv(csv_path)
    except (OSError, ValueError, pd.errors.EmptyDataError, pd.errors.ParserError) as exc:
        logger.warning("Failed to read sprint results CSV %s: %s", csv_path, exc)
        return {}
    if df.empty:
        return {}
    if "Abbreviation" not in df.columns and "Driver" in df.columns:
        df = df.rename(columns={"Driver": "Abbreviation"})
    pos_col = "Position" if "Position" in df.columns else "ActualFinish"
    status_col = "Status" if "Status" in df.columns else "RaceStatus"
    out: Dict[str, Dict[str, Any]] = {}
    for _, row in df.iterrows():
        abbr = _clean_str(row.get("Abbreviation"))
        if not abbr:
            continue
        pos = _clean_int(row.get(pos_col)) if pos_col in df.columns else None
        status = _clean_str(row.get(status_col)) if status_col in df.columns else None
        pts = _clean_num(row.get("Points"), 1) if "Points" in df.columns else None
        if pts is None and pos is not None and _is_classified_status(status):
            pts = _SPRINT_POINTS.get(pos, 0.0)
        out[abbr] = {
            "sprint_pos": pos,
            "sprint_points": pts,
            "sprint_status": status,
        }
    return out


def _normalize_team_name(raw_name: Optional[str]) -> str:
    """Map engine-suffixed constructor names to their canonical constructor name."""
    s = (raw_name or "").strip()
    if not s:
        return ""
    key = s.lower()
    canonical_rules = (
        ("aston martin", "Aston Martin"),
        ("kick sauber", "Kick Sauber"),
        ("red bull racing", "Red Bull Racing"),
        ("racing bulls", "Racing Bulls"),
        ("haas f1 team", "Haas F1 Team"),
        ("alfa romeo", "Alfa Romeo"),
        ("alphatauri", "AlphaTauri"),
        ("mclaren", "McLaren"),
        ("williams", "Williams"),
        ("alpine", "Alpine"),
        ("red bull", "Red Bull Racing"),
        ("sauber", "Kick Sauber"),
        ("haas", "Haas F1 Team"),
        ("audi", "Audi"),
        ("cadillac", "Cadillac"),
        ("mercedes", "Mercedes"),
        ("ferrari", "Ferrari"),
    )
    for pattern, canonical in canonical_rules:
        if pattern in key:
            return canonical
    if key == "rb" or key.startswith("rb "):
        return "RB"
    mapped = normalize_team_name(s)
    return s if mapped == "Unknown" else mapped


def _map_prediction_rows(
    sim_results: pd.DataFrame,
    actual_df: Optional[pd.DataFrame],
    sprint_by_abbr: Optional[Dict[str, Dict[str, Any]]] = None,
) -> List[Dict[str, Any]]:
    """Map pipeline sim_results DataFrame + optional actual race & sprint results to archive driver rows."""
    actual_by_abbr: Dict[str, Dict[str, Any]] = {}
    if actual_df is not None and not actual_df.empty:
        df_act = actual_df.copy()
        if "Abbreviation" not in df_act.columns and "Driver" in df_act.columns:
            df_act = df_act.rename(columns={"Driver": "Abbreviation"})
        pos_col = "Position" if "Position" in df_act.columns else "ActualFinish"
        status_col = "Status" if "Status" in df_act.columns else "RaceStatus"
        for _, row in df_act.iterrows():
            abbr = _clean_str(row.get("Abbreviation"))
            if not abbr:
                continue
            act_pos = _clean_int(row.get(pos_col)) if pos_col in df_act.columns else None
            act_status = _clean_str(row.get(status_col)) if status_col in df_act.columns else None
            act_pts = _clean_num(row.get("Points"), 1) if "Points" in df_act.columns else None
            if act_pts is None and act_pos is not None and _is_classified_status(act_status):
                act_pts = _GP_POINTS.get(act_pos, 0.0)
            actual_by_abbr[abbr] = {
                "actual_pos": act_pos,
                "actual_status": act_status,
                "actual_points": act_pts,
            }

    rows: List[Dict[str, Any]] = []
    for _, row in sim_results.iterrows():
        abbr = _clean_str(row.get("Abbreviation")) or ""
        act = actual_by_abbr.get(abbr, {})
        spr = (sprint_by_abbr or {}).get(abbr, {})
        pit_raw = row.get("is_pit_lane_start", False)
        is_pit = (
            bool(int(pit_raw))
            if isinstance(pit_raw, (int, float)) and math.isfinite(float(pit_raw))
            else bool(pit_raw)
        )
        entry: Dict[str, Any] = {
            "abbr": abbr,
            "team": _normalize_team_name(_clean_str(row.get("TeamName"))),
            "quali_pos": _clean_int(row.get("QualifyingPosition")),
            "grid_pos": _clean_int(row.get("ActualStartingGrid")),
            "is_pit_lane_start": is_pit,
            "predicted_pos": _clean_int(row.get("PredictedPosition")),
            "expected_finish": _clean_num(row.get("ExpectedFinish"), 2),
            "median_finish": _clean_int(row.get("MedianFinish")),
            "expected_points": _clean_num(row.get("ExpectedPoints"), 2),
            "p5": _clean_int(row.get("P5")),
            "p10": _clean_int(row.get("P10")),
            "p25": _clean_int(row.get("P25")),
            "p50": _clean_int(row.get("P50")),
            "p75": _clean_int(row.get("P75")),
            "p90": _clean_int(row.get("P90")),
            "p95": _clean_int(row.get("P95")),
            "win_prob": _clean_num(row.get("WinProbability"), 2) or 0.0,
            "top3_prob": _clean_num(row.get("Top3Probability"), 2) or 0.0,
            "top5_prob": _clean_num(row.get("Top5Probability"), 2) or 0.0,
            "points_prob": _clean_num(row.get("PointsProbability"), 2) or 0.0,
            "dnf_prob": _clean_num(row.get("DNFProbability"), 2) or 0.0,
            "strategy": _clean_str(row.get("RecommendedStrategy")),
            "optimal_stops": _clean_int(row.get("OptimalStops")),
            "strategy_delta_sec": _clean_num(row.get("StrategyDeltaSec"), 2),
            "actual_pos": act.get("actual_pos"),
            "actual_status": act.get("actual_status"),
            "actual_points": act.get("actual_points"),
        }
        if sprint_by_abbr:
            entry["sprint_pos"] = spr.get("sprint_pos")
            entry["sprint_points"] = spr.get("sprint_points")
            entry["sprint_status"] = spr.get("sprint_status")
        rows.append(entry)
    return rows


def _map_model_comparison(comp_df: Optional[pd.DataFrame]) -> List[Dict[str, Any]]:
    if comp_df is None or comp_df.empty:
        return []
    out: List[Dict[str, Any]] = []
    for _, row in comp_df.iterrows():
        rf_w = _clean_num(row.get("rf_weight"), 3)
        xgb_w = _clean_num(row.get("xgb_weight"), 3)
        ridge_w = _clean_num(row.get("ridge_weight"), 3)
        if ridge_w is None and rf_w is not None and xgb_w is not None:
            ridge_w = round(max(0.0, 1.0 - float(rf_w) - float(xgb_w)), 3)
        out.append(
            {
                "model_name": _clean_str(row.get("model_name")) or "",
                "rf_weight": rf_w,
                "xgb_weight": xgb_w,
                "ridge_weight": ridge_w,
                "mae": _clean_num(row.get("mae"), 4),
                "medae": _clean_num(row.get("medae"), 4),
                "rmse": _clean_num(row.get("rmse"), 4),
                "spearman": _clean_num(row.get("spearman"), 4),
                "pairwise_accuracy": _clean_num(row.get("pairwise_accuracy"), 4),
            }
        )
    return out


def _compute_round_evaluation(
    sim_results: pd.DataFrame,
    actual_df: Optional[pd.DataFrame],
    post_race_metrics: Optional[Dict[str, Any]],
    is_ready: bool,
    is_delayed: bool = False,
    cv_mae: Optional[float | int] = None,
) -> Tuple[bool, str, bool, bool, bool, Dict[str, Any]]:
    """Compute evaluation dict, winner_hit, winner_in_podium, exact_podium_set, status_quality."""
    if actual_df is None or actual_df.empty:
        empty_eval = {
            "starters": None,
            "classified": None,
            "dnf_count": None,
            "dns_count": None,
            "mae_expected": None,
            "mae_predicted": None,
            "spearman": None,
            "top3_overlap": None,
            "top5_overlap": None,
            "top10_overlap": None,
            "win_brier": None,
            "podium_brier": None,
            "points_brier": None,
            "dnf_brier": None,
            "rps": None,
            "cv_mae": _clean_num(cv_mae, 4),
            "dnf_accuracy": None,
        }
        return False, ("delayed" if is_delayed else "incomplete"), False, False, False, empty_eval

    metrics = post_race_metrics or PostRaceEvaluator().evaluate(sim_results, actual_df)
    pos_col = "Position" if "Position" in actual_df.columns else "ActualFinish"
    act_sorted = actual_df.copy()
    act_sorted["_pos"] = pd.to_numeric(act_sorted[pos_col], errors="coerce")
    act_sorted = act_sorted.dropna(subset=["_pos"]).sort_values("_pos")
    actual_winner = _clean_str(act_sorted.iloc[0]["Abbreviation"]) if not act_sorted.empty else None
    actual_top3 = {
        _clean_str(r["Abbreviation"])
        for _, r in act_sorted.head(3).iterrows()
        if _clean_str(r["Abbreviation"])
    }

    pred_sorted = sim_results.dropna(subset=["PredictedPosition"]).sort_values("PredictedPosition")
    pred_winner = _clean_str(pred_sorted.iloc[0]["Abbreviation"]) if not pred_sorted.empty else None
    pred_top3 = {
        _clean_str(r["Abbreviation"])
        for _, r in pred_sorted.head(3).iterrows()
        if _clean_str(r["Abbreviation"])
    }

    winner_hit = bool(actual_winner and pred_winner and actual_winner == pred_winner)
    winner_in_podium = bool(actual_winner and actual_winner in pred_top3)
    exact_podium = bool(len(actual_top3) == 3 and actual_top3 == pred_top3)

    dnf_acc_raw = _clean_num(metrics.get("dnf_accuracy"))
    dnf_acc_pct = round(float(dnf_acc_raw) * 100.0, 1) if dnf_acc_raw is not None else None

    starters = _clean_int(metrics.get("starters_count"))
    if is_delayed:
        status_quality = "delayed"
    elif is_ready and starters is not None and starters >= 10:
        status_quality = "complete"
    else:
        status_quality = "incomplete"

    # Compute additional calibration metrics (win_brier, points_brier, 4-cutoff rps)
    win_brier = _clean_num(metrics.get("win_brier_score"), 4)
    points_brier = _clean_num(metrics.get("points_brier_score"), 4)
    rps_val = _clean_num(metrics.get("rps"), 4)
    win_log_loss = _clean_num(metrics.get("win_log_loss"), 4)
    podium_log_loss = _clean_num(metrics.get("podium_log_loss"), 4)

    if (
        (win_brier is None or points_brier is None or rps_val is None)
        and "Abbreviation" in sim_results.columns
        and "Abbreviation" in act_sorted.columns
    ):
        act_pos_map = {
            _clean_str(r["Abbreviation"]): float(r["_pos"])
            for _, r in act_sorted.iterrows()
            if _clean_str(r["Abbreviation"])
        }
        win_sq: List[float] = []
        pts_sq: List[float] = []
        rps_sq: List[float] = []
        for _, row in sim_results.iterrows():
            abbr = _clean_str(row.get("Abbreviation"))
            if not abbr or abbr not in act_pos_map:
                continue
            act_p = act_pos_map[abbr]
            p_win = _clean_num(row.get("WinProbability"))
            p_top3 = _clean_num(row.get("Top3Probability"))
            p_top5 = _clean_num(row.get("Top5Probability"))
            p_pts = _clean_num(row.get("PointsProbability"))
            if p_win is not None:
                win_sq.append(((float(p_win) / 100.0) - (1.0 if act_p <= 1 else 0.0)) ** 2)
            if p_pts is not None:
                pts_sq.append(((float(p_pts) / 100.0) - (1.0 if act_p <= 10 else 0.0)) ** 2)
            if p_win is not None and p_top3 is not None and p_top5 is not None and p_pts is not None:
                driver_rps = (
                    ((float(p_win) / 100.0) - (1.0 if act_p <= 1 else 0.0)) ** 2
                    + ((float(p_top3) / 100.0) - (1.0 if act_p <= 3 else 0.0)) ** 2
                    + ((float(p_top5) / 100.0) - (1.0 if act_p <= 5 else 0.0)) ** 2
                    + ((float(p_pts) / 100.0) - (1.0 if act_p <= 10 else 0.0)) ** 2
                ) / 4.0
                rps_sq.append(driver_rps)
        if win_brier is None and win_sq:
            win_brier = round(sum(win_sq) / len(win_sq), 4)
        if points_brier is None and pts_sq:
            points_brier = round(sum(pts_sq) / len(pts_sq), 4)
        if rps_val is None and rps_sq:
            rps_val = round(sum(rps_sq) / len(rps_sq), 4)

    eval_dict = {
        "starters": starters,
        "classified": _clean_int(metrics.get("classified_count")),
        "dnf_count": _clean_int(metrics.get("retirements_count")),
        "dns_count": _clean_int(metrics.get("dns_count")),
        "mae_expected": _clean_num(metrics.get("mae_expected"), 2),
        "mae_predicted": _clean_num(metrics.get("mae_predicted"), 2),
        "spearman": _clean_num(metrics.get("spearman_rank_corr"), 4),
        "top3_overlap": _clean_int(metrics.get("top3_overlap")),
        "top5_overlap": _clean_int(metrics.get("top5_overlap")),
        "top10_overlap": _clean_int(metrics.get("top10_overlap")),
        "win_brier": win_brier,
        "podium_brier": _clean_num(metrics.get("podium_brier_score"), 4),
        "points_brier": points_brier,
        "dnf_brier": _clean_num(metrics.get("dnf_brier_score"), 4),
        "rps": rps_val,
        "win_log_loss": win_log_loss,
        "podium_log_loss": podium_log_loss,
        "cv_mae": _clean_num(cv_mae, 4),
        "dnf_accuracy": dnf_acc_pct,
    }
    return True, status_quality, winner_hit, winner_in_podium, exact_podium, eval_dict


def _compute_season_summary(rounds: List[Dict[str, Any]], total_rounds: int) -> Dict[str, Any]:
    """Compute season-level summary metrics from round payloads."""
    evaluated = [r for r in rounds if r.get("evaluated")]
    n_eval = len(evaluated)

    def _avg(vals: List[Optional[float | int]], decimals: int = 2) -> Optional[float]:
        clean = [float(v) for v in vals if v is not None and math.isfinite(float(v))]
        return round(sum(clean) / len(clean), decimals) if clean else None

    exact_podium_hits = sum(
        1 for r in evaluated
        if r.get("_exact_podium") or r.get("evaluation", {}).get("top3_overlap") == 3
    )
    return {
        "total_rounds": total_rounds,
        "predicted_rounds": len(rounds),
        "evaluated_rounds": n_eval,
        "winner_hits": sum(1 for r in evaluated if r.get("winner_hit")),
        "winner_in_podium_hits": sum(1 for r in evaluated if r.get("winner_in_podium")),
        "exact_podium_set_hits": exact_podium_hits,
        "avg_top3_overlap": _avg([r["evaluation"].get("top3_overlap") for r in evaluated], 2),
        "avg_top5_overlap": _avg([r["evaluation"].get("top5_overlap") for r in evaluated], 2),
        "avg_top10_overlap": _avg([r["evaluation"].get("top10_overlap") for r in evaluated], 2),
        "avg_mae_expected": _avg([r["evaluation"].get("mae_expected") for r in evaluated], 2),
        "avg_spearman": _avg([r["evaluation"].get("spearman") for r in evaluated], 4),
        "avg_dnf_accuracy": _avg([r["evaluation"].get("dnf_accuracy") for r in evaluated], 1),
        "avg_win_brier": _avg([r["evaluation"].get("win_brier") for r in evaluated], 4),
        "avg_podium_brier": _avg([r["evaluation"].get("podium_brier") for r in evaluated], 4),
        "avg_points_brier": _avg([r["evaluation"].get("points_brier") for r in evaluated], 4),
        "avg_rps": _avg([r["evaluation"].get("rps") for r in evaluated], 4),
        "avg_win_log_loss": _avg([r["evaluation"].get("win_log_loss") for r in evaluated], 4),
    }


def _compute_championship_projection(
    rounds_so_far: List[Dict[str, Any]],
    total_rounds: int,
    sprint_round_nums: set[int],
    n_simulations: int = 10000,
    seed: int = 42,
) -> Optional[Dict[str, Any]]:
    """Run a remaining-season Monte Carlo projection for WDC and WCC titles."""
    if not rounds_so_far or total_rounds <= 0:
        return None
    completed_nums = [int(r["round"]) for r in rounds_so_far if r.get("round") is not None]
    if not completed_nums:
        return None
    max_done = max(completed_nums)
    remaining_nums = [r for r in range(max_done + 1, int(total_rounds) + 1)]
    if not remaining_nums:
        return None

    driver_pts: Dict[str, float] = {}
    driver_team: Dict[str, str] = {}
    team_curr_pts: Dict[str, float] = {}
    driver_recent_exp: Dict[str, List[float]] = {}
    driver_recent_std: Dict[str, List[float]] = {}

    for rd in sorted(rounds_so_far, key=lambda x: int(x.get("round") or 0)):
        for p in rd.get("predictions") or []:
            abbr = _clean_str(p.get("abbr"))
            if not abbr:
                continue
            raw_team = _clean_str(p.get("team"))
            norm_team = _normalize_team_name(raw_team) if raw_team else driver_team.get(abbr, "Unknown")
            driver_team[abbr] = norm_team
            gp_pts = float(p.get("actual_points") or 0.0)
            sp_pts = float(p.get("sprint_points") or 0.0)
            round_pts = gp_pts + sp_pts
            driver_pts[abbr] = driver_pts.get(abbr, 0.0) + round_pts
            team_curr_pts[norm_team] = team_curr_pts.get(norm_team, 0.0) + round_pts

            exp_pts = p.get("expected_points")
            if exp_pts is None:
                pts_prob = float(p.get("points_prob") or 0.0) / 100.0
                exp_pts = max(0.0, pts_prob * 6.0)
            driver_recent_exp.setdefault(abbr, []).append(float(exp_pts))

            p10 = p.get("p10")
            p90 = p.get("p90")
            spread_std = max(2.0, ((float(p90) - float(p10)) / 2.563) * 1.15) if (p10 is not None and p90 is not None) else 4.5
            driver_recent_std.setdefault(abbr, []).append(min(8.5, spread_std))

    abbrs = sorted(driver_pts.keys())
    if not abbrs:
        return None

    n_rem = len(remaining_nums)
    n_sprints = sum(1 for r in remaining_nums if r in sprint_round_nums)
    sprint_scale = 1.0 + (0.28 * n_sprints / max(n_rem, 1))

    rng = np.random.default_rng(seed + max_done)
    n_drv = len(abbrs)
    mean_vec = np.zeros(n_drv, dtype=float)
    std_vec = np.zeros(n_drv, dtype=float)
    curr_vec = np.zeros(n_drv, dtype=float)

    for idx, abbr in enumerate(abbrs):
        curr_vec[idx] = driver_pts[abbr]
        recent = driver_recent_exp.get(abbr, [0.0])[-3:]
        weights = np.arange(1, len(recent) + 1, dtype=float)
        mean_vec[idx] = float(np.average(recent, weights=weights)) * sprint_scale
        stds = driver_recent_std.get(abbr, [4.5])[-3:]
        std_vec[idx] = float(np.mean(stds))

    # Draw remaining-season total points: (n_simulations, n_drv)
    rem_mean = mean_vec * n_rem
    rem_std = std_vec * math.sqrt(n_rem)
    draws = rng.normal(loc=rem_mean, scale=np.maximum(rem_std, 1.0), size=(n_simulations, n_drv))
    draws = np.clip(draws, 0.0, 26.0 * n_rem + 8.0 * n_sprints)
    totals = curr_vec + draws

    wdc_winners = np.argmax(totals, axis=1)
    wdc_counts = np.bincount(wdc_winners, minlength=n_drv)

    drivers_out: List[Dict[str, Any]] = []
    for idx, abbr in enumerate(abbrs):
        col = totals[:, idx]
        drivers_out.append({
            "abbr": abbr,
            "team": driver_team.get(abbr, "Unknown"),
            "current_points": round(float(curr_vec[idx]), 1),
            "proj_points_mean": round(float(np.mean(col)), 1),
            "proj_p10": round(float(np.percentile(col, 10)), 1),
            "proj_p90": round(float(np.percentile(col, 90)), 1),
            "title_prob": round(float(wdc_counts[idx] / n_simulations * 100.0), 1),
        })
    drivers_out.sort(key=lambda x: (-x["title_prob"], -x["proj_points_mean"], -x["current_points"]))

    teams = sorted(set(team_curr_pts.keys()) | {driver_team[a] for a in abbrs})
    n_tm = len(teams)
    team_totals = np.zeros((n_simulations, n_tm), dtype=float)
    team_curr = np.array([team_curr_pts.get(t, 0.0) for t in teams], dtype=float)
    team_idx_map = {t: i for i, t in enumerate(teams)}
    for idx, abbr in enumerate(abbrs):
        ti = team_idx_map[driver_team[abbr]]
        team_totals[:, ti] += draws[:, idx]
    team_totals += team_curr[None, :]

    wcc_winners = np.argmax(team_totals, axis=1)
    wcc_counts = np.bincount(wcc_winners, minlength=n_tm)
    constructors_out: List[Dict[str, Any]] = []
    for ti, tm in enumerate(teams):
        col = team_totals[:, ti]
        constructors_out.append({
            "team": tm,
            "current_points": round(float(team_curr[ti]), 1),
            "proj_points_mean": round(float(np.mean(col)), 1),
            "proj_p10": round(float(np.percentile(col, 10)), 1),
            "proj_p90": round(float(np.percentile(col, 90)), 1),
            "title_prob": round(float(wcc_counts[ti] / n_simulations * 100.0), 1),
        })
    constructors_out.sort(key=lambda x: (-x["title_prob"], -x["proj_points_mean"], -x["current_points"]))

    return {
        "remaining_rounds": n_rem,
        "drivers": drivers_out,
        "constructors": constructors_out,
    }


def _load_existing_rounds(path: Path) -> Dict[int, Dict[str, Any]]:
    if not path.is_file():
        return {}
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
        return {int(r["round"]): r for r in payload.get("rounds", []) if "round" in r}
    except (OSError, ValueError, json.JSONDecodeError, KeyError, TypeError) as exc:
        logger.warning("Failed to load existing rounds from %s: %s", path, exc)
        return {}


def _build_stage_snapshot(
    stage: str,
    evaluated: bool,
    status_quality: str,
    winner_hit: bool,
    winner_in_podium: bool,
    res: Dict[str, Any],
    sim_df: pd.DataFrame,
    actual_df: Optional[pd.DataFrame],
    eval_dict: Dict[str, Any],
    sprint_by_abbr: Optional[Dict[str, Dict[str, Any]]] = None,
    n_simulations: int = 10000,
) -> Dict[str, Any]:
    return {
        "stage": stage,
        "evaluated": evaluated,
        "status_quality": status_quality,
        "winner_hit": winner_hit,
        "winner_in_podium": winner_in_podium,
        "n_simulations": int(res.get("n_simulations") or n_simulations),
        "model_name": res.get("selected_model") or "auto",
        "selection_method": res.get("selection_method"),
        "selection_mae": _clean_num(res.get("selected_mae"), 4),
        "weights": {
            "rf": _clean_num(res.get("selected_rf_weight"), 3),
            "xgb": _clean_num(res.get("selected_xgb_weight"), 3),
            "ridge": _clean_num(res.get("selected_ridge_weight"), 3),
        },
        "evaluation": eval_dict,
        "model_comparison": _map_model_comparison(res.get("model_comparison")),
        "predictions": _map_prediction_rows(sim_df, actual_df, sprint_by_abbr=sprint_by_abbr),
    }


def compact_prior_year_to_post_race(
    year: int,
    output_dir: Path,
    root_dir: Optional[Path] = None,
) -> None:
    """Finalize all rounds of a completed prior season to post_race-only and strip intermediate stages."""
    pred_path = output_dir / f"predictions_{year}.json"
    if not pred_path.is_file():
        return
    try:
        payload = json.loads(pred_path.read_text(encoding="utf-8"))
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        logger.warning("Skipping prior-year compaction for %s (%s): %s", year, pred_path, exc)
        return
    rounds = payload.get("rounds", [])
    needs_compaction = any(
        "stages" in r or r.get("stage") != "post_race" or r.get("status_quality") != "complete"
        for r in rounds
    )
    if not needs_compaction:
        return

    root = root_dir or get_runtime_root()
    tracks_config = _load_tracks_config(root)
    season_rounds = _discover_season_rounds(root, year, tracks_config)
    by_round = {int(r["round"]): r for r in rounds if "round" in r}
    loader = DataLoader(root_dir=root)
    audit_svc = ReadinessAuditService(data_loader=loader)
    pipeline = RacePredictionPipeline(root_dir=root, data_loader=loader)

    compacted: List[Dict[str, Any]] = []
    for r_info in season_rounds:
        r_num = int(r_info["round"])
        t_key = r_info["track_key"]
        existing = by_round.get(r_num)
        if existing and existing.get("stage") == "post_race" and existing.get("status_quality") == "complete":
            clean_rec = {k: v for k, v in existing.items() if k != "stages"}
            compacted.append(clean_rec)
            continue

        # Run post_race for any round that was not finalized yet
        audit_dto = audit_svc.audit(
            track_key=t_key,
            year=year,
            round_num=r_num,
            stage="post_race",
            is_sprint=bool(r_info.get("is_sprint", False)),
            weekend_only=False,
        )
        can_run = audit_dto.is_ready and audit_dto.classification != "BLOCKED"
        if can_run:
            try:
                res = pipeline.run(
                    track_key=t_key,
                    year=year,
                    stage="post_race",
                    model="auto",
                    n_simulations=10000,
                    round_num=r_num,
                    weekend_only=False,
                )
                sim_df = res["predictions"]
                actual_df = res.get("actual_race_df")
                evaluated, status_quality, w_hit, w_pod, exact_pod, eval_dict = (
                    _compute_round_evaluation(
                        sim_df, actual_df, res.get("post_race_metrics"), is_ready=audit_dto.is_ready
                    )
                )
                if status_quality == "complete":
                    snap = _build_stage_snapshot(
                        "post_race", evaluated, status_quality, w_hit, w_pod, res, sim_df, actual_df, eval_dict
                    )
                    compacted.append(
                        {
                            "round": r_num,
                            "track_key": t_key,
                            "race_name": r_info.get("display_name") or res.get("track_name") or t_key,
                            **snap,
                            "_exact_podium": exact_pod,
                        }
                    )
                    continue
            except (OSError, ValueError, KeyError, TypeError, json.JSONDecodeError, FileNotFoundError) as exc:
                print(f"[warn] compact R{r_num:02d} {t_key} skipped: {exc}", file=sys.stderr)
            except Exception as exc:
                raise RuntimeError(f"Unexpected error compacting R{r_num:02d} {t_key}: {exc}") from exc
        if existing:
            compacted.append({k: v for k, v in existing.items() if k != "stages"})

    summary = _compute_season_summary(compacted, len(season_rounds) or len(compacted))
    for r in compacted:
        r.pop("_exact_podium", None)
    payload["summary"] = summary
    payload["rounds"] = compacted
    pred_path.write_text(_dump_json(payload), encoding="utf-8")


def export_archive(
    year: int,
    stage: str,
    output_dir: Path,
    root_dir: Optional[Path] = None,
    is_delayed: bool = False,
    target_round: Optional[int] = None,
    strict: bool = False,
) -> Dict[str, Any]:
    """Run in-memory `auto` predictions and write manifest, circuits, and predictions JSON."""
    os.environ.setdefault("APEXGRID_RF_N_JOBS", "1")
    root = root_dir or get_runtime_root()
    current_utc_year = datetime.now(timezone.utc).year
    keep_multi_stage = year >= current_utc_year

    # Year-end rollover: compact prior season to post_race-only when a new year begins
    if (output_dir / f"predictions_{year - 1}.json").exists():
        compact_prior_year_to_post_race(year - 1, output_dir, root_dir=root)

    tracks_config = _load_tracks_config(root)
    season_rounds = _discover_season_rounds(root, year, tracks_config)
    total_rounds = len(season_rounds)

    output_dir.mkdir(parents=True, exist_ok=True)

    circuits_payload = build_circuits_payload(year, season_rounds, tracks_config)
    (output_dir / f"circuits_{year}.json").write_text(
        _dump_json(circuits_payload), encoding="utf-8"
    )

    loader = DataLoader(root_dir=root)
    audit_svc = ReadinessAuditService(data_loader=loader)
    pipeline = RacePredictionPipeline(root_dir=root, data_loader=loader)

    out_predictions_path = output_dir / f"predictions_{year}.json"
    existing_rounds = _load_existing_rounds(out_predictions_path)
    if not existing_rounds:
        baseline_path = root / "web" / "public" / "data" / f"predictions_{year}.json"
        existing_rounds = _load_existing_rounds(baseline_path)

    rounds_out: List[Dict[str, Any]] = []
    published_stages: set[str] = set()
    latest_round_num = 0
    latest_stage = stage
    latest_quality = "complete"
    latest_p1 = ""
    latest_model_name = ""

    for r_info in season_rounds:
        r_num = int(r_info["round"])
        t_key = r_info["track_key"]
        is_sprint = bool(r_info.get("is_sprint", False))
        existing_rec = existing_rounds.get(r_num)

        if target_round is not None and r_num != int(target_round):
            round_record = existing_rec
        else:
            audit_dto = audit_svc.audit(
                track_key=t_key,
                year=year,
                round_num=r_num,
                stage=stage,
                is_sprint=is_sprint,
                weekend_only=False,
            )

            can_run = audit_dto.is_ready and audit_dto.classification != "BLOCKED"
            round1_verified = False
            if not can_run and r_num == 1:
                actual_check = loader.load_target_race(t_key, year=year, round_num=r_num)
                round1_verified = actual_check is not None and not actual_check.empty
                can_run = round1_verified

            round_record = None
            if can_run:
                try:
                    res = pipeline.run(
                        track_key=t_key,
                        year=year,
                        stage=stage,
                        model="auto",
                        n_simulations=10000,
                        round_num=r_num,
                        weekend_only=round1_verified,
                    )
                    sim_df = res["predictions"]
                    actual_df = res.get("actual_race_df")
                    evaluated, status_quality, w_hit, w_pod, exact_pod, eval_dict = (
                        _compute_round_evaluation(
                            sim_df,
                            actual_df,
                            res.get("post_race_metrics"),
                            is_ready=(audit_dto.is_ready or round1_verified),
                            is_delayed=is_delayed,
                            cv_mae=res.get("selected_mae"),
                        )
                    )
                    if stage == "post_race" and status_quality != "complete":
                        round_record = existing_rec
                    else:
                        sprint_by_abbr = _load_sprint_results(root, year, r_num) if is_sprint else None
                        snap = _build_stage_snapshot(
                            stage,
                            evaluated,
                            status_quality,
                            w_hit,
                            w_pod,
                            res,
                            sim_df,
                            actual_df,
                            eval_dict,
                            sprint_by_abbr=sprint_by_abbr,
                        )
                        round_record = {
                            "round": r_num,
                            "track_key": t_key,
                            "race_name": r_info.get("display_name") or res.get("track_name") or t_key,
                            **snap,
                            "_exact_podium": exact_pod,
                        }
                        if keep_multi_stage:
                            prev_stages = (
                                {
                                    k: v
                                    for k, v in existing_rec.get("stages", {}).items()
                                    if k != stage
                                }
                                if existing_rec and isinstance(existing_rec.get("stages"), dict)
                                else {}
                            )
                            if prev_stages:
                                round_record["stages"] = prev_stages
                except (OSError, ValueError, KeyError, TypeError, json.JSONDecodeError, FileNotFoundError) as exc:
                    if strict:
                        raise RuntimeError(f"Strict export failed for R{r_num:02d} {t_key} ({stage}): {exc}") from exc
                    print(f"[warn] auto R{r_num:02d} {t_key} ({stage}) skipped: {exc}", file=sys.stderr)
                    round_record = existing_rec
                except Exception as exc:
                    raise RuntimeError(f"Unexpected error exporting R{r_num:02d} {t_key} ({stage}): {exc}") from exc
            else:
                round_record = existing_rec

        if round_record is not None:
            if not keep_multi_stage and "stages" in round_record:
                round_record = {k: v for k, v in round_record.items() if k != "stages"}
            rounds_out.append(round_record)
            if keep_multi_stage and isinstance(round_record.get("stages"), dict):
                published_stages.update(round_record["stages"].keys())
            published_stages.add(str(round_record.get("stage") or stage))
            if r_num >= latest_round_num:
                latest_round_num = r_num
                latest_stage = str(round_record.get("stage") or stage)
                latest_quality = str(round_record.get("status_quality") or "complete")
                latest_model_name = str(round_record.get("model_name") or "auto")
                preds = round_record.get("predictions") or []
                p1_row = next((p for p in preds if p.get("predicted_pos") == 1), preds[0] if preds else None)
                latest_p1 = str(p1_row.get("abbr") or "") if p1_row else ""

    summary = _compute_season_summary(rounds_out, total_rounds or len(rounds_out))
    sprint_round_nums = {
        int(r["round"]) for r in rounds_out
        if any(p.get("sprint_points") is not None or p.get("sprint_pos") is not None for p in (r.get("predictions") or []))
    }
    eval_so_far: List[Dict[str, Any]] = []
    for r in rounds_out:
        r.pop("_exact_podium", None)
        if r.get("evaluated"):
            eval_so_far.append(r)
            if total_rounds and int(r.get("round") or 0) < total_rounds:
                proj = _compute_championship_projection(
                    eval_so_far,
                    total_rounds=total_rounds,
                    sprint_round_nums=sprint_round_nums,
                )
                if proj is not None:
                    r["championship_projection"] = proj

    predictions_payload = {
        "schema_version": 2,
        "season": year,
        "model_mode": "auto",
        "n_simulations": 10000,
        "summary": summary,
        "rounds": rounds_out,
    }
    out_predictions_path.write_text(_dump_json(predictions_payload), encoding="utf-8")
    season_index_payload = build_season_index_payload(year, predictions_payload)
    (output_dir / f"season_{year}_index.json").write_text(
        _dump_json(season_index_payload), encoding="utf-8"
    )

    # Discover all exported seasons in output_dir for manifest
    seasons_found = sorted(
        {
            int(p.stem.split("_")[1])
            for p in output_dir.glob("predictions_*.json")
            if p.stem.split("_")[1].isdigit()
        }
        | {year}
    )
    files_map: Dict[str, Any] = {}
    for y in seasons_found:
        pred_name = f"predictions_{y}.json"
        circ_name = f"circuits_{y}.json"
        idx_name = f"season_{y}_index.json"
        pred_file = output_dir / pred_name
        idx_file = output_dir / idx_name
        if pred_file.is_file() and not idx_file.is_file():
            try:
                y_payload = json.loads(pred_file.read_text(encoding="utf-8"))
                idx_file.write_text(
                    _dump_json(build_season_index_payload(y, y_payload)),
                    encoding="utf-8",
                )
            except (OSError, ValueError, json.JSONDecodeError, TypeError) as exc:
                logger.warning("Failed to build season index %s: %s", idx_file, exc)
        hashes: Dict[str, str] = {}
        for key, fname in (("predictions", pred_name), ("circuits", circ_name), ("index", idx_name)):
            digest = _sha256_file(output_dir / fname)
            if digest:
                hashes[key] = digest
        files_map[str(y)] = {
            "predictions": pred_name,
            "circuits": circ_name,
            "index": idx_name,
            "hashes": hashes,
        }

    last_published_key = (
        f"{year}_r{latest_round_num:02d}_{latest_stage}_{latest_quality}"
        if latest_round_num > 0
        else ""
    )
    manifest = {
        "schema_version": 2,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "default_season": year,
        "model_mode": "auto",
        "last_published_key": last_published_key,
        "latest_p1_favorite": latest_p1,
        "latest_model_name": latest_model_name,
        "published_stages": sorted(published_stages),
        "seasons": seasons_found,
        "files": files_map,
    }
    (output_dir / "manifest.json").write_text(_dump_json(manifest), encoding="utf-8")
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Export single-model (auto) ApexGrid web archive.")
    parser.add_argument("--year", type=int, default=datetime.now(timezone.utc).year)
    parser.add_argument("--stage", type=str, default="post_race")
    parser.add_argument("--output-dir", type=Path, default=Path(tempfile.gettempdir()) / "apexgrid-data")
    parser.add_argument("--strict", action="store_true", help="Fail immediately if any round fails to export.")
    args = parser.parse_args()

    manifest = export_archive(
        year=args.year,
        stage=args.stage,
        output_dir=args.output_dir,
        strict=args.strict,
    )
    print(
        f"Exported auto predictions for {args.year} "
        f"(last_published_key={manifest['last_published_key']}, "
        f"model={manifest['latest_model_name']}, p1={manifest['latest_p1_favorite']}) -> {args.output_dir}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
