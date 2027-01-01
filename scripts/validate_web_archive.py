"""Pre-ship integrity & statistical invariant validator for ApexGrid web archives."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from collections import Counter
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence


@dataclass(frozen=True)
class ValidationIssue:
    severity: str  # "ERROR" | "WARN"
    year: Optional[int]
    round_num: Optional[int]
    stage: Optional[str]
    check: str
    detail: str


def _sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _is_finite_num(val: Any) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(float(val))


def _pearson(xs: Sequence[float], ys: Sequence[float]) -> Optional[float]:
    if len(xs) < 5 or len(xs) != len(ys):
        return None
    mx = sum(xs) / len(xs)
    my = sum(ys) / len(ys)
    cov = sum((x - mx) * (y - my) for x, y in zip(xs, ys, strict=True))
    sx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    sy = math.sqrt(sum((y - my) ** 2 for y in ys))
    if sx <= 0.0 or sy <= 0.0:
        return None
    return cov / (sx * sy)


def _validate_round_snapshot(
    issues: List[ValidationIssue],
    year: int,
    rn: Optional[int],
    stage: str,
    snap: Dict[str, Any],
) -> None:
    preds = snap.get("predictions")
    if not isinstance(preds, list) or not preds:
        issues.append(ValidationIssue("ERROR", year, rn, stage, "missing_predictions", "predictions array is empty"))
        return

    n_drv = len(preds)
    if n_drv < 18 or n_drv > 22:
        issues.append(ValidationIssue("WARN", year, rn, stage, "driver_count_outlier", f"n={n_drv}"))

    abbrs = [p.get("abbr") for p in preds]
    if len(abbrs) != len(set(abbrs)):
        dups = {k: v for k, v in Counter(abbrs).items() if v > 1}
        issues.append(ValidationIssue("ERROR", year, rn, stage, "duplicate_abbr", str(dups)))

    grids = [
        p.get("grid_pos")
        for p in preds
        if _is_finite_num(p.get("grid_pos")) and float(p["grid_pos"]) > 0 and not p.get("is_pit_lane_start")
    ]
    if len(grids) != len(set(grids)):
        dups = {k: v for k, v in Counter(grids).items() if v > 1}
        issues.append(ValidationIssue("WARN", year, rn, stage, "duplicate_grid_pos", str(dups)))

    act_pos = [
        p.get("actual_pos")
        for p in preds
        if _is_finite_num(p.get("actual_pos")) and float(p["actual_pos"]) > 0
    ]
    if len(act_pos) != len(set(act_pos)):
        dups = {k: v for k, v in Counter(act_pos).items() if v > 1}
        issues.append(ValidationIssue("WARN", year, rn, stage, "duplicate_actual_pos", str(dups)))

    w_sum = sum(float(p.get("win_prob") or 0.0) for p in preds)
    p3_sum = sum(float(p.get("top3_prob") or 0.0) for p in preds)
    pts_sum = sum(float(p.get("points_prob") or 0.0) for p in preds)
    dnf_vals = [float(p["dnf_prob"]) for p in preds if _is_finite_num(p.get("dnf_prob"))]
    dnf_mean = sum(dnf_vals) / len(dnf_vals) if dnf_vals else 0.0

    if abs(w_sum - 100.0) > 3.0:
        issues.append(ValidationIssue("ERROR", year, rn, stage, "win_prob_sum", f"{w_sum:.2f}"))
    if abs(p3_sum - 300.0) > 8.0:
        issues.append(ValidationIssue("ERROR", year, rn, stage, "top3_prob_sum", f"{p3_sum:.2f}"))
    if abs(pts_sum - 1000.0) > 25.0:
        issues.append(ValidationIssue("ERROR", year, rn, stage, "points_prob_sum", f"{pts_sum:.2f}"))
    if not (3.0 <= dnf_mean <= 45.0):
        issues.append(ValidationIssue("ERROR", year, rn, stage, "dnf_mean_outlier", f"{dnf_mean:.2f}%"))

    corr_pairs = [
        (float(p["dnf_prob"]), float(p["expected_finish"]))
        for p in preds
        if _is_finite_num(p.get("dnf_prob")) and _is_finite_num(p.get("expected_finish"))
    ]
    if corr_pairs:
        corr = _pearson([a for a, _ in corr_pairs], [b for _, b in corr_pairs])
        if corr is not None and corr < -0.20:
            issues.append(ValidationIssue("WARN", year, rn, stage, "dnf_exp_finish_neg_corr", f"r={corr:.3f}"))

    for p in preds:
        ab = str(p.get("abbr") or "")
        tm = p.get("team")
        if not tm or not str(tm).strip():
            issues.append(ValidationIssue("ERROR", year, rn, stage, "empty_team", ab))

        for pname in ("win_prob", "top3_prob", "top5_prob", "points_prob", "dnf_prob"):
            pv = p.get(pname)
            if not _is_finite_num(pv) or not (0.0 <= float(pv) <= 100.0):
                issues.append(ValidationIssue("ERROR", year, rn, stage, "prob_out_of_range", f"{ab} {pname}={pv}"))

        wp = float(p.get("win_prob") or 0.0)
        t3 = float(p.get("top3_prob") or 0.0)
        t5 = float(p.get("top5_prob") or 0.0)
        pp = float(p.get("points_prob") or 0.0)
        if not (wp <= t3 + 0.05 and t3 <= t5 + 0.05 and t5 <= pp + 0.05):
            issues.append(
                ValidationIssue(
                    "ERROR", year, rn, stage, "prob_monotonicity", f"{ab} w={wp} t3={t3} t5={t5} pts={pp}"
                )
            )

        qs = [p.get(k) for k in ("p5", "p10", "p25", "p50", "p75", "p90", "p95")]
        if all(_is_finite_num(q) for q in qs):
            qvals = [float(q) for q in qs]
            if not all(qvals[i] <= qvals[i + 1] for i in range(len(qvals) - 1)):
                issues.append(ValidationIssue("ERROR", year, rn, stage, "quantile_monotonicity", f"{ab} {qvals}"))

        apts = p.get("actual_points")
        if apts is not None and (not _is_finite_num(apts) or not (0.0 <= float(apts) <= 26.0)):
            issues.append(ValidationIssue("ERROR", year, rn, stage, "actual_points_oob", f"{ab} {apts}"))
        spts = p.get("sprint_points")
        if spts is not None and (not _is_finite_num(spts) or not (0.0 <= float(spts) <= 8.0)):
            issues.append(ValidationIssue("ERROR", year, rn, stage, "sprint_points_oob", f"{ab} {spts}"))


def validate_archive(
    data_dir: Path,
    manifest_path: Optional[Path] = None,
    years: Optional[Sequence[int]] = None,
) -> Dict[str, Any]:
    """Validate exported web archive files and return structured issue summary."""
    issues: List[ValidationIssue] = []
    m_path = manifest_path or (data_dir / "manifest.json")
    if not m_path.is_file():
        issues.append(ValidationIssue("ERROR", None, None, None, "missing_manifest", str(m_path)))
        return {"errors": 1, "warnings": 0, "issues": [asdict(i) for i in issues]}

    try:
        manifest_raw = json.loads(m_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        issues.append(ValidationIssue("ERROR", None, None, None, "invalid_manifest_json", str(exc)))
        return {"errors": 1, "warnings": 0, "issues": [asdict(i) for i in issues]}
    if not isinstance(manifest_raw, dict):
        issues.append(ValidationIssue("ERROR", None, None, None, "invalid_manifest_json", "manifest root is not an object"))
        return {"errors": 1, "warnings": 0, "issues": [asdict(i) for i in issues]}
    manifest: Dict[str, Any] = manifest_raw

    manifest_seasons = manifest.get("seasons")
    if not isinstance(manifest_seasons, list) or not manifest_seasons:
        issues.append(ValidationIssue("ERROR", None, None, None, "empty_manifest_seasons", str(manifest_seasons)))
        return {"errors": 1, "warnings": 0, "issues": [asdict(i) for i in issues]}

    target_years = list(years) if years else [int(y) for y in manifest_seasons]
    raw_files_map = manifest.get("files")
    files_map: Dict[str, Any] = raw_files_map if isinstance(raw_files_map, dict) else {}

    for year in target_years:
        raw_entry = files_map.get(str(year))
        entry: Dict[str, Any] = raw_entry if isinstance(raw_entry, dict) else {}
        pred_name = str(entry.get("predictions") or f"predictions_{year}.json")
        circ_name = str(entry.get("circuits") or f"circuits_{year}.json")
        idx_name = entry.get("index")
        raw_hashes = entry.get("hashes")
        hashes: Dict[str, Any] = raw_hashes if isinstance(raw_hashes, dict) else {}

        pf = data_dir / pred_name
        cf = data_dir / circ_name
        if not pf.is_file():
            issues.append(ValidationIssue("ERROR", year, None, None, "missing_file", pred_name))
            continue
        if not cf.is_file():
            issues.append(ValidationIssue("ERROR", year, None, None, "missing_file", circ_name))
            continue

        for hkey, fpath in (("predictions", pf), ("circuits", cf)):
            expected_h = hashes.get(hkey)
            if isinstance(expected_h, str) and expected_h and _sha256_file(fpath) != expected_h:
                issues.append(ValidationIssue("ERROR", year, None, None, "hash_mismatch", f"{fpath.name}"))

        if isinstance(idx_name, str) and idx_name:
            ixf = data_dir / idx_name
            expected_idx_h = hashes.get("index")
            if not ixf.is_file():
                issues.append(ValidationIssue("ERROR", year, None, None, "missing_file", idx_name))
            elif isinstance(expected_idx_h, str) and expected_idx_h and _sha256_file(ixf) != expected_idx_h:
                issues.append(ValidationIssue("ERROR", year, None, None, "hash_mismatch", idx_name))

        try:
            pdata_raw = json.loads(pf.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError, ValueError) as exc:
            issues.append(ValidationIssue("ERROR", year, None, None, "invalid_predictions_json", str(exc)))
            continue
        try:
            cdata_raw = json.loads(cf.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError, ValueError) as exc:
            issues.append(ValidationIssue("ERROR", year, None, None, "invalid_circuits_json", str(exc)))
            continue

        if not isinstance(pdata_raw, dict):
            issues.append(ValidationIssue("ERROR", year, None, None, "invalid_predictions_json", "predictions root is not an object"))
            continue
        if not isinstance(cdata_raw, dict):
            issues.append(ValidationIssue("ERROR", year, None, None, "invalid_circuits_json", "circuits root is not an object"))
            continue

        pdata: Dict[str, Any] = pdata_raw
        cdata: Dict[str, Any] = cdata_raw
        p_rounds = pdata.get("rounds") or []
        c_rounds = cdata.get("circuits") or []

        if len(p_rounds) != len(c_rounds):
            issues.append(
                ValidationIssue(
                    "ERROR", year, None, None, "round_count_mismatch", f"pred={len(p_rounds)} vs circ={len(c_rounds)}"
                )
            )
        p_keys = [(r.get("round"), r.get("track_key")) for r in p_rounds]
        c_keys = [(c.get("round"), c.get("track_key")) for c in c_rounds]
        if p_keys != c_keys:
            issues.append(ValidationIssue("ERROR", year, None, None, "track_key_mismatch", f"{year} round keys differ"))

        # Summary parity
        summary = pdata.get("summary") or {}
        eval_rds = [r for r in p_rounds if r.get("evaluated")]
        if summary.get("evaluated_rounds") != len(eval_rds):
            issues.append(
                ValidationIssue(
                    "ERROR",
                    year,
                    None,
                    None,
                    "summary_evaluated_mismatch",
                    f"summary={summary.get('evaluated_rounds')} actual={len(eval_rds)}",
                )
            )
        if summary.get("winner_hits") != sum(1 for r in eval_rds if r.get("winner_hit")):
            issues.append(ValidationIssue("ERROR", year, None, None, "summary_winner_hits_mismatch", "mismatch"))
        if summary.get("winner_in_podium_hits") != sum(1 for r in eval_rds if r.get("winner_in_podium")):
            issues.append(ValidationIssue("ERROR", year, None, None, "summary_podium_hits_mismatch", "mismatch"))

        prev_drv_pts: Dict[str, float] = {}
        prev_tm_pts: Dict[str, float] = {}
        prev_rem: Optional[int] = None

        for r in p_rounds:
            rn = r.get("round")
            st = str(r.get("stage") or "post_race")
            _validate_round_snapshot(issues, year, rn, st, r)

            stages_dict = r.get("stages")
            if isinstance(stages_dict, dict):
                if "post_race" in stages_dict and stages_dict["post_race"].get("predictions") != r.get("predictions"):
                    issues.append(
                        ValidationIssue("WARN", year, rn, "post_race", "post_race_stage_drift", "stages.post_race != root")
                    )
                for sk, ssnap in stages_dict.items():
                    if isinstance(ssnap, dict) and sk != st:
                        _validate_round_snapshot(issues, year, rn, str(sk), ssnap)

            mc = r.get("model_comparison")
            if not mc and (year >= 2023 or (isinstance(rn, int) and rn > 4)):
                issues.append(ValidationIssue("WARN", year, rn, st, "missing_model_comparison", "empty"))

            ev = r.get("evaluation") or {}
            if r.get("evaluated"):
                for mk in (
                    "mae_expected",
                    "mae_predicted",
                    "podium_brier",
                    "dnf_brier",
                    "win_brier",
                    "points_brier",
                    "rps",
                    "win_log_loss",
                    "podium_log_loss",
                    "cv_mae",
                ):
                    mv = ev.get(mk)
                    if mv is not None and (not _is_finite_num(mv) or float(mv) < 0.0):
                        issues.append(ValidationIssue("ERROR", year, rn, st, "eval_metric_oob", f"{mk}={mv}"))
                acc = ev.get("dnf_accuracy")
                if acc is not None and (not _is_finite_num(acc) or not (0.0 <= float(acc) <= 100.0)):
                    issues.append(ValidationIssue("ERROR", year, rn, st, "eval_acc_oob", f"dnf_accuracy={acc}"))
                sp = ev.get("spearman")
                if sp is not None and (not _is_finite_num(sp) or not (-1.0 <= float(sp) <= 1.0)):
                    issues.append(ValidationIssue("ERROR", year, rn, st, "spearman_oob", f"{sp}"))

            cp = r.get("championship_projection")
            if isinstance(cp, dict):
                rem = cp.get("remaining_rounds")
                if isinstance(rem, int):
                    if prev_rem is not None and rem >= prev_rem:
                        issues.append(
                            ValidationIssue("ERROR", year, rn, st, "cp_rem_not_decreasing", f"{prev_rem} -> {rem}")
                        )
                    prev_rem = rem

                cp_drvs = cp.get("drivers") or []
                d_prob_sum = sum(float(d.get("title_prob") or 0.0) for d in cp_drvs)
                if abs(d_prob_sum - 100.0) > 2.0:
                    issues.append(
                        ValidationIssue("WARN", year, rn, st, "cp_driver_title_prob_sum", f"{d_prob_sum:.1f}")
                    )
                for d in cp_drvs:
                    ab = str(d.get("abbr") or "")
                    pt = float(d.get("current_points") or 0.0)
                    if ab in prev_drv_pts and pt < prev_drv_pts[ab] - 1e-6:
                        issues.append(
                            ValidationIssue(
                                "ERROR", year, rn, st, "cp_driver_pts_decreased", f"{ab}: {prev_drv_pts[ab]} -> {pt}"
                            )
                        )
                    prev_drv_pts[ab] = pt

                cp_tms = cp.get("constructors") or []
                t_prob_sum = sum(float(t.get("title_prob") or 0.0) for t in cp_tms)
                if abs(t_prob_sum - 100.0) > 2.0:
                    issues.append(
                        ValidationIssue("WARN", year, rn, st, "cp_team_title_prob_sum", f"{t_prob_sum:.1f}")
                    )
                for t in cp_tms:
                    tn = str(t.get("team") or "")
                    pt = float(t.get("current_points") or 0.0)
                    if tn in prev_tm_pts and pt < prev_tm_pts[tn] - 1e-6:
                        issues.append(
                            ValidationIssue(
                                "ERROR", year, rn, st, "cp_team_pts_decreased", f"{tn}: {prev_tm_pts[tn]} -> {pt}"
                            )
                        )
                    prev_tm_pts[tn] = pt

    err_count = sum(1 for i in issues if i.severity == "ERROR")
    warn_count = sum(1 for i in issues if i.severity == "WARN")
    return {
        "errors": err_count,
        "warnings": warn_count,
        "issues": [asdict(i) for i in issues],
    }


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Validate ApexGrid exported static web archives.")
    parser.add_argument("--data-dir", type=Path, default=Path("web/public/data"))
    parser.add_argument("--manifest", type=Path, default=None)
    parser.add_argument("--years", type=int, nargs="*", default=None)
    parser.add_argument("--strict", action="store_true", help="Exit non-zero on warnings as well as errors.")
    parser.add_argument("--json-report", type=Path, default=None)
    args = parser.parse_args(argv)

    result = validate_archive(args.data_dir, manifest_path=args.manifest, years=args.years)
    for item in result["issues"]:
        loc = f"{item['year'] or '-'}"
        if item["round_num"] is not None:
            loc += f" R{int(item['round_num']):02d}"
        if item["stage"]:
            loc += f" ({item['stage']})"
        print(f"[{item['severity']}] {loc} {item['check']}: {item['detail']}")

    print(
        f"Validation complete: {result['errors']} ERROR(s), {result['warnings']} WARN(s).",
        file=sys.stderr if result["errors"] else sys.stdout,
    )
    if args.json_report is not None:
        args.json_report.write_text(json.dumps(result, indent=2), encoding="utf-8")

    if result["errors"] > 0:
        return 1
    if args.strict and result["warnings"] > 0:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
