"""Automated F1 weekend watcher for ApexGrid decoupled single-model (`auto`) data publishing."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional, Tuple

import pandas as pd

_REPO_ROOT = Path(__file__).resolve().parents[1]
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))
_SRC_DIR = _REPO_ROOT / "src"
if _SRC_DIR.is_dir() and str(_SRC_DIR) not in sys.path:
    sys.path.insert(0, str(_SRC_DIR))

from apexgrid.data.calendar_service import CalendarEvent, CalendarService, CalendarUnavailableError
from apexgrid.services import StageAvailabilityService, make_filesystem_availability_checker
from apexgrid.utils.logging_utils import get_logger
from apexgrid.utils.paths import get_cache_dir, get_fastf1_cache_dir, get_runtime_root
from scripts.export_web_archive import export_archive

logger = get_logger(__name__)

CANDIDATE_STAGE_ORDER: Tuple[str, ...] = (
    "post_race",
    "before_race",
    "after_qualifying",
    "after_sprint_race",
    "after_sprint_qualifying",
    "after_fp3",
    "after_fp2",
    "after_fp1",
    "pre_fp1",
)


def _select_active_event(
    events: List[CalendarEvent],
    target_round: Optional[int],
) -> Optional[CalendarEvent]:
    """Select either the requested round or the latest event whose window has started."""
    if not events:
        return None
    if target_round is not None:
        return next((e for e in events if int(e.round_number) == int(target_round)), None)

    now_utc = datetime.now(timezone.utc)
    started: List[CalendarEvent] = []
    for ev in events:
        if not ev.event_date:
            continue
        ts = pd.to_datetime(ev.event_date, errors="coerce")
        if pd.isna(ts):
            continue
        dt = ts.tz_convert(timezone.utc) if ts.tzinfo is not None else ts.tz_localize(timezone.utc)
        if dt <= now_utc:
            started.append(ev)
    return started[-1] if started else events[0]


def _pick_latest_available_stage(
    ev: CalendarEvent,
    year: int,
    stage_svc: StageAvailabilityService,
) -> Tuple[str, str]:
    """Walk candidate stages top-down and return (stage_key, status_quality)."""
    t_key = ev.circuit_key or ev.location.lower().replace(" ", "_")
    stages = stage_svc.get_stages(
        selected_event=ev,
        year=year,
        round_num=int(ev.round_number),
        track_key=t_key,
        is_sprint=bool(ev.is_sprint),
        is_online=True,
    )
    by_key = {s.key: s for s in stages}
    for stage_key in CANDIDATE_STAGE_ORDER:
        dto = by_key.get(stage_key)
        if dto is None:
            continue
        if dto.selectable and dto.status in ("YES", "READY", "RECENT_DELAY"):
            quality = "delayed" if dto.status == "RECENT_DELAY" else "complete"
            return stage_key, quality
    return "pre_fp1", "complete"


def _read_last_published_key(manifest_path: Optional[Path]) -> str:
    if manifest_path is None or not manifest_path.is_file():
        return ""
    try:
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        return str(data.get("last_published_key") or "")
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        logger.warning("Unable to read last_published_key from %s: %s", manifest_path, exc)
        return ""


def _run_cli_step(args: List[str], root_dir: Path) -> None:
    exe = shutil.which("apexgrid")
    cmd = [exe, *args] if exe else [sys.executable, "-m", "apexgrid.cli", *args]
    proc = subprocess.run(cmd, cwd=str(root_dir), check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"Command {' '.join(cmd)} failed with exit code {proc.returncode}")


def _cleanup_fastf1_cache(root_dir: Path) -> None:
    """Delete heavy FastF1 pickles while preserving raw season CSVs and calendar/grid/walk_forward caches."""
    ff1_dir = get_fastf1_cache_dir(root_dir)
    if ff1_dir.exists():
        shutil.rmtree(ff1_dir, ignore_errors=True)
        logger.info("Cleaned FastF1 pickle cache: %s", ff1_dir)

    raw_season_dir = root_dir / "data" / "raw" / "season"
    if raw_season_dir.is_dir():
        current_year = datetime.now(timezone.utc).year
        for child in raw_season_dir.iterdir():
            if child.is_dir() and child.name.isdigit() and int(child.name) < current_year - 3:
                shutil.rmtree(child, ignore_errors=True)

    cache_dir = get_cache_dir(root_dir)
    (cache_dir / "calendar").mkdir(parents=True, exist_ok=True)
    (cache_dir / "grids").mkdir(parents=True, exist_ok=True)
    (cache_dir / "walk_forward").mkdir(parents=True, exist_ok=True)


def _count_populated_rounds_and_sessions(pred_path: Path) -> Tuple[int, int]:
    """Return (populated_rounds, populated_sessions) from a predictions_<year>.json file."""
    if not pred_path.is_file():
        return 0, 0
    try:
        payload = json.loads(pred_path.read_text(encoding="utf-8"))
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        logger.warning("Unable to count populated rounds in %s: %s", pred_path, exc)
        return 0, 0
    if not isinstance(payload, dict):
        return 0, 0
    rounds = payload.get("rounds")
    if not isinstance(rounds, list):
        return 0, 0

    populated_rounds = 0
    populated_sessions = 0
    for r in rounds:
        if not isinstance(r, dict):
            continue
        stages = r.get("stages")
        if isinstance(stages, dict) and stages:
            round_sessions = sum(
                1
                for snap in stages.values()
                if isinstance(snap, dict) and isinstance(snap.get("predictions"), list) and len(snap["predictions"]) > 0
            )
            if round_sessions > 0:
                populated_rounds += 1
                populated_sessions += round_sessions
        else:
            preds = r.get("predictions")
            if isinstance(preds, list) and len(preds) > 0:
                populated_rounds += 1
                populated_sessions += 1
    return populated_rounds, populated_sessions


def _count_circuits(circuits_path: Path) -> int:
    """Return number of circuits in a circuits_<year>.json file."""
    if not circuits_path.is_file():
        return 0
    try:
        payload = json.loads(circuits_path.read_text(encoding="utf-8"))
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        logger.warning("Unable to count circuits in %s: %s", circuits_path, exc)
        return 0
    if not isinstance(payload, dict):
        return 0
    circuits = payload.get("circuits")
    return len(circuits) if isinstance(circuits, list) else 0


def _validate_export_safety(
    year: int,
    staging_dir: Path,
    existing_dir: Path,
    allow_shrink: bool = False,
) -> Optional[str]:
    """Verify newly exported predictions and circuits are non-empty and not shrunk.

    Returns None if valid, or an error message string if the export must be aborted.
    """
    new_pred_path = staging_dir / f"predictions_{year}.json"
    old_pred_path = existing_dir / f"predictions_{year}.json"
    new_rounds, new_sessions = _count_populated_rounds_and_sessions(new_pred_path)
    old_rounds, old_sessions = _count_populated_rounds_and_sessions(old_pred_path)

    if new_rounds == 0 or new_sessions == 0:
        return (
            f"Aborting export: newly generated predictions_{year}.json is empty "
            f"(rounds={new_rounds}, sessions={new_sessions}; "
            f"existing had rounds={old_rounds}, sessions={old_sessions})."
        )

    if not allow_shrink and (new_rounds < old_rounds or new_sessions < old_sessions):
        return (
            f"Aborting export: newly generated predictions_{year}.json shrunk "
            f"(new rounds={new_rounds}, sessions={new_sessions} < "
            f"existing rounds={old_rounds}, sessions={old_sessions}). "
            f"Pass --allow-shrink to override."
        )

    new_circuits_path = staging_dir / f"circuits_{year}.json"
    old_circuits_path = existing_dir / f"circuits_{year}.json"
    new_circuits = _count_circuits(new_circuits_path)
    old_circuits = _count_circuits(old_circuits_path)
    if new_circuits == 0:
        return (
            f"Aborting export: newly generated circuits_{year}.json is empty "
            f"(existing had {old_circuits} circuits)."
        )
    if not allow_shrink and old_circuits > 0 and new_circuits < old_circuits:
        return (
            f"Aborting export: newly generated circuits_{year}.json shrunk "
            f"(new={new_circuits} < existing={old_circuits}). Pass --allow-shrink to override."
        )

    return None


def _write_github_output(
    *,
    changed: bool,
    published_key: str = "",
    event_name: str = "",
    round_num: int = 0,
    stage: str = "",
    p1_favorite: str = "",
    selected_model: str = "auto",
) -> None:
    gh_output = os.getenv("GITHUB_OUTPUT")
    if not gh_output:
        return
    with open(gh_output, "a", encoding="utf-8") as fh:
        fh.write(f"published_key={published_key}\n")
        fh.write(f"event_name={event_name}\n")
        fh.write(f"round_num={round_num}\n")
        fh.write(f"stage={stage}\n")
        fh.write(f"p1_favorite={p1_favorite}\n")
        fh.write(f"selected_model={selected_model}\n")
        fh.write(f"changed={'true' if changed else 'false'}\n")


def run_watcher(
    year: int,
    target_round: Optional[int],
    output_dir: Path,
    manifest_path: Optional[Path],
    force: bool,
    allow_shrink: bool = False,
) -> int:
    root = get_runtime_root()
    cal = CalendarService(root_dir=root, enable_cache=True)
    try:
        events = cal.get_season_schedule(year, force_refresh=True)
    except CalendarUnavailableError as exc:
        if not force and target_round is None:
            logger.warning("Schedule for season %s is not available yet; skipping no-op run. (%s)", year, exc)
            return 0
        logger.error("Schedule for season %s is unavailable for forced/targeted run (round=%s): %s", year, target_round, exc)
        return 1
    except (OSError, ValueError, RuntimeError) as exc:
        logger.warning("Live calendar refresh failed for %s (%s); falling back to cached schedule.", year, exc)
        try:
            events = cal.get_season_schedule(year, force_refresh=False)
        except CalendarUnavailableError as fallback_exc:
            if not force and target_round is None:
                logger.warning("Schedule for season %s is not available yet; skipping no-op run. (%s)", year, fallback_exc)
                return 0
            logger.error("Schedule for season %s is unavailable for forced/targeted run (round=%s): %s", year, target_round, fallback_exc)
            return 1

    ev = _select_active_event(events, target_round)
    if ev is None:
        logger.info("No matching event found for %s (round=%s).", year, target_round)
        return 0

    stage_svc = StageAvailabilityService(
        availability_checker=make_filesystem_availability_checker(root),
    )
    stage_key, status_quality = _pick_latest_available_stage(ev, year, stage_svc)
    candidate_key = f"{year}_r{int(ev.round_number):02d}_{stage_key}_{status_quality}"

    existing_key = _read_last_published_key(manifest_path or (output_dir / "manifest.json"))
    if not force and existing_key and existing_key == candidate_key:
        logger.info("No-op: %s already matches last_published_key.", candidate_key)
        return 0

    t_key = ev.circuit_key or ev.location.lower().replace(" ", "_")
    try:
        _run_cli_step(["collect", "--year", str(year), "--track", t_key], root)
    finally:
        _cleanup_fastf1_cache(root)

    if stage_key == "post_race":
        logger.info(
            "Skipping pre-race leakage validate for stage 'post_race' "
            "(post-race evaluation runs during export_archive)."
        )
    elif int(ev.round_number) >= 2:
        _run_cli_step(
            ["validate", "--track", t_key, "--year", str(year), "--stage", stage_key],
            root,
        )
    else:
        logger.info(
            "Skipping walk-forward validate for Round %s "
            "(requires Round >= 2).",
            ev.round_number,
        )

    output_dir.mkdir(parents=True, exist_ok=True)
    staging_dir = output_dir / ".staging"
    if staging_dir.exists():
        shutil.rmtree(staging_dir, ignore_errors=True)
    staging_dir.mkdir(parents=True, exist_ok=True)

    try:
        # Seed staging_dir with existing archive JSONs so export_archive preserves prior rounds
        for existing_file in output_dir.glob("*.json"):
            shutil.copy2(existing_file, staging_dir / existing_file.name)

        manifest = export_archive(
            year=year,
            stage=stage_key,
            output_dir=staging_dir,
            root_dir=root,
            is_delayed=(status_quality == "delayed"),
            target_round=int(ev.round_number),
        )

        error_msg = _validate_export_safety(
            year=year,
            staging_dir=staging_dir,
            existing_dir=output_dir,
            allow_shrink=allow_shrink,
        )
        if error_msg is not None:
            logger.error("ERROR: %s", error_msg)
            _write_github_output(
                changed=False,
                published_key=existing_key,
                event_name=ev.event_name,
                round_num=int(ev.round_number),
                stage=stage_key,
            )
            return 1

        for staged_file in staging_dir.glob("*.json"):
            shutil.copy2(staged_file, output_dir / staged_file.name)
    finally:
        shutil.rmtree(staging_dir, ignore_errors=True)

    changed = bool(force or manifest["last_published_key"] != existing_key)
    _write_github_output(
        changed=changed,
        published_key=manifest["last_published_key"],
        event_name=ev.event_name,
        round_num=int(ev.round_number),
        stage=stage_key,
        p1_favorite=manifest.get("latest_p1_favorite", ""),
        selected_model=manifest.get("latest_model_name", "auto"),
    )

    logger.info(
        "Watcher published %s (%s · %s · P1=%s)",
        manifest["last_published_key"],
        ev.event_name,
        stage_key,
        manifest.get("latest_p1_favorite", ""),
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Automated F1 weekend watcher.")
    parser.add_argument("--year", type=int, default=datetime.now(timezone.utc).year)
    parser.add_argument("--round", type=int, default=None, dest="round_num")
    parser.add_argument("--output-dir", type=Path, default=Path(tempfile.gettempdir()) / "apexgrid-data")
    parser.add_argument("--manifest-path", type=Path, default=None)
    parser.add_argument("--force", action="store_true")
    parser.add_argument(
        "--allow-shrink",
        action="store_true",
        help="Allow overwriting existing predictions/circuits even if populated rounds/sessions decreased.",
    )
    args = parser.parse_args()

    return run_watcher(
        year=args.year,
        target_round=args.round_num,
        output_dir=args.output_dir,
        manifest_path=args.manifest_path,
        force=args.force,
        allow_shrink=args.allow_shrink,
    )


if __name__ == "__main__":
    raise SystemExit(main())
