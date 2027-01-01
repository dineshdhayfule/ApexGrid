"""
Dynamic Season Resolution & Off-Season Telemetry Guards
=======================================================
"""

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import TYPE_CHECKING, Any, Collection, Dict, List, Optional, Tuple

if TYPE_CHECKING:
    import pandas as pd

_SCHEDULE_FILE_RE = re.compile(r"^schedule_(\d{4})\.json$")
_YEAR_DIR_RE = re.compile(r"^(\d{4})$")


def get_active_season(ref_dt: Optional[datetime] = None) -> int:
    """Returns the current UTC calendar year as the active championship season."""
    return (ref_dt or datetime.now(timezone.utc)).year


def discover_available_seasons(root_dir: Optional[Path] = None) -> List[int]:
    """Discover populated championship seasons from cached schedules, raw data, and manifest.json."""
    from apexgrid.utils.paths import get_cache_dir, get_runtime_root

    root = Path(root_dir) if root_dir is not None else get_runtime_root()
    years: set[int] = set()

    # 1. Cached normalized schedules: data/cache/calendar/schedule_<YYYY>.json
    calendar_dir = get_cache_dir(root) / "calendar"
    if calendar_dir.is_dir():
        for entry in calendar_dir.iterdir():
            if not entry.is_file():
                continue
            match = _SCHEDULE_FILE_RE.match(entry.name)
            if match:
                yr = int(match.group(1))
                if yr >= 1950:
                    years.add(yr)

    # 2. Raw season directories: data/raw/season/<YYYY>
    raw_season_dir = root / "data" / "raw" / "season"
    if raw_season_dir.is_dir():
        for entry in raw_season_dir.iterdir():
            if not entry.is_dir():
                continue
            match = _YEAR_DIR_RE.match(entry.name)
            if not match:
                continue
            yr = int(match.group(1))
            if yr >= 1950 and any(child.is_file() for child in entry.iterdir()):
                years.add(yr)

    # 3. Published web manifest: web/public/data/manifest.json
    manifest_path = root / "web" / "public" / "data" / "manifest.json"
    if manifest_path.is_file():
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            if isinstance(manifest, dict):
                default_season = manifest.get("default_season")
                if isinstance(default_season, int) and default_season >= 1950:
                    years.add(default_season)
                raw_seasons = manifest.get("seasons")
                if isinstance(raw_seasons, list):
                    for item in raw_seasons:
                        if isinstance(item, int) and item >= 1950:
                            years.add(item)
        except (OSError, ValueError, json.JSONDecodeError):
            pass

    return sorted(years)


def resolve_available_season(
    requested_year: Optional[int] = None,
    root_dir: Optional[Path] = None,
    calendar_service: Optional[Any] = None,
    ref_dt: Optional[datetime] = None,
    exclude_years: Optional[Collection[int]] = None,
) -> Tuple[int, bool]:
    """
    Resolve which championship season to use.

    - If ``requested_year`` is provided explicitly, returns ``(requested_year, False)``
      without substituting another season.
    - If omitted, prefers ``get_active_season(ref_dt)`` when available (via
      ``calendar_service`` if supplied, else local caches/raw data/manifest).
      Otherwise falls back dynamically to the latest populated season ``<= active_year``.

    Returns:
        ``(resolved_year, used_fallback)``
    """
    if requested_year is not None:
        return int(requested_year), False

    active_year = get_active_season(ref_dt)
    excluded = {int(y) for y in exclude_years} if exclude_years else set()

    if active_year not in excluded:
        if calendar_service is not None:
            from apexgrid.data.calendar_service import CalendarUnavailableError

            try:
                events = calendar_service.get_season_schedule(active_year)
                if events:
                    return active_year, False
            except CalendarUnavailableError:
                pass
        else:
            available_now = discover_available_seasons(root_dir=root_dir)
            if active_year in available_now:
                return active_year, False
            candidates = [y for y in available_now if y <= active_year and y not in excluded]
            if candidates:
                return max(candidates), True
            fallback_any = [y for y in available_now if y not in excluded]
            if fallback_any:
                return max(fallback_any), True
            return active_year, False

    available = [y for y in discover_available_seasons(root_dir=root_dir) if y not in excluded]
    candidates = [y for y in available if y <= active_year]
    if candidates:
        return max(candidates), True
    if available:
        return max(available), True
    return active_year, False


class MissingSessionTelemetryError(RuntimeError):
    """Raised when no completed session telemetry exists for the requested year/round."""

    def __init__(self, year: int, round_num: Optional[int] = None):
        round_label = f" Round {round_num}" if round_num is not None else ""
        super().__init__(
            f"No completed session telemetry found for {year}{round_label}. "
            f"To run predictions on historical seasons, specify `--year <YYYY> --round <R>`."
        )
        self.year = year
        self.round_num = round_num


def _remap_round_column(df: Optional["pd.DataFrame"], round_map: Dict[int, int]) -> "pd.DataFrame":
    import pandas as pd

    if df is None or df.empty:
        return pd.DataFrame()
    out = df.copy()
    if "Round" in out.columns:
        out["Round"] = pd.to_numeric(out["Round"], errors="coerce").map(round_map)
        out = out.dropna(subset=["Round"]).copy()
        out["Round"] = out["Round"].astype(int)
    return out


def load_cross_season_training_context(
    data_loader: Any,
    year: int,
    target_round: int,
    min_calibration_rounds: int = 8,
    prior_season_tail_rounds: int = 10,
) -> Tuple["pd.DataFrame", "pd.DataFrame", Dict[int, Dict[str, "pd.DataFrame"]], List[int], int, bool]:
    """
    Loads training rounds for ``year`` prior to ``target_round``.
    When ``target_round <= 1`` or fewer than ``min_calibration_rounds`` completed rounds
    exist in ``year``, automatically prepends up to ``prior_season_tail_rounds`` completed
    rounds from ``year - 1`` with sequentially remapped round indices so Rounds 1-8 avoid
    cold-start instability and the Round 5 sample-size cliff.
    """
    import pandas as pd
    current_rounds = [r for r in range(1, int(target_round))]
    if current_rounds:
        curr_races, curr_qualis = data_loader.load_season_rounds(year, current_rounds)
        curr_qualis = curr_qualis if curr_qualis is not None else pd.DataFrame()
        curr_sessions = data_loader.load_all_practice_sessions(year, current_rounds)
    else:
        curr_races = pd.DataFrame()
        curr_qualis = pd.DataFrame()
        curr_sessions = {}

    completed_curr: List[int] = []
    if curr_races is not None and not curr_races.empty and "Round" in curr_races.columns:
        completed_curr = sorted(
            pd.to_numeric(curr_races["Round"], errors="coerce").dropna().astype(int).unique().tolist()
        )

    if len(completed_curr) >= min_calibration_rounds:
        return curr_races, curr_qualis, curr_sessions, current_rounds, int(target_round), False

    from apexgrid.data.season_discovery import SeasonDiscovery

    prev_year = int(year) - 1
    prev_status = SeasonDiscovery(root_dir=data_loader.root_dir).get_season_status(prev_year)
    prev_rounds = sorted(int(r) for r in prev_status.get("completed_rounds", []))
    if prior_season_tail_rounds > 0 and len(prev_rounds) > prior_season_tail_rounds:
        prev_rounds = prev_rounds[-int(prior_season_tail_rounds):]

    if prev_rounds:
        prev_races, prev_qualis = data_loader.load_season_rounds(prev_year, prev_rounds)
        prev_qualis = prev_qualis if prev_qualis is not None else pd.DataFrame()
        prev_sessions = data_loader.load_all_practice_sessions(prev_year, prev_rounds)

        prev_completed: List[int] = []
        if prev_races is not None and not prev_races.empty and "Round" in prev_races.columns:
            prev_completed = sorted(
                pd.to_numeric(prev_races["Round"], errors="coerce").dropna().astype(int).unique().tolist()
            )

        if prev_completed:
            prev_map = {orig_r: idx + 1 for idx, orig_r in enumerate(prev_completed)}
            offset = len(prev_completed)
            curr_map = {orig_r: offset + idx + 1 for idx, orig_r in enumerate(completed_curr)}

            races_parts = [_remap_round_column(prev_races, prev_map), _remap_round_column(curr_races, curr_map)]
            qualis_parts = [_remap_round_column(prev_qualis, prev_map), _remap_round_column(curr_qualis, curr_map)]
            combined_races = pd.concat([p for p in races_parts if not p.empty], ignore_index=True) if any(not p.empty for p in races_parts) else pd.DataFrame()
            combined_qualis = pd.concat([p for p in qualis_parts if not p.empty], ignore_index=True) if any(not p.empty for p in qualis_parts) else pd.DataFrame()

            combined_sessions: Dict[int, Dict[str, pd.DataFrame]] = {}
            for orig_r, mapped_r in prev_map.items():
                if orig_r in prev_sessions:
                    combined_sessions[mapped_r] = prev_sessions[orig_r]
            for orig_r, mapped_r in curr_map.items():
                if orig_r in curr_sessions:
                    combined_sessions[mapped_r] = curr_sessions[orig_r]

            train_rounds = sorted(list(prev_map.values()) + list(curr_map.values()))
            effective_target_round = offset + max(int(target_round), 1)
            return combined_races, combined_qualis, combined_sessions, train_rounds, effective_target_round, True

    if curr_races is None or curr_races.empty:
        raise MissingSessionTelemetryError(year=year, round_num=target_round)

    return curr_races, curr_qualis, curr_sessions, current_rounds, int(target_round), False
