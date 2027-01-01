"""Tests for dynamic season rollover, off-season resolution, and CLI __main__."""

from __future__ import annotations

import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from typer.testing import CliRunner

from apexgrid.cli.typer_app import app
from apexgrid.data.calendar_service import CalendarUnavailableError
from apexgrid.utils.season_utils import discover_available_seasons, resolve_available_season


def test_python_module_cli_help() -> None:
    proc = subprocess.run(
        [sys.executable, "-m", "apexgrid.cli", "--help"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr
    assert "apexgrid" in proc.stdout.lower()


def test_discover_available_seasons_from_cache_raw_and_manifest(tmp_path: Path) -> None:
    cal_dir = tmp_path / "data" / "cache" / "calendar"
    cal_dir.mkdir(parents=True)
    (cal_dir / "schedule_2025.json").write_text("{}", encoding="utf-8")

    raw_2026 = tmp_path / "data" / "raw" / "season" / "2026"
    raw_2026.mkdir(parents=True)
    (raw_2026 / "2026_round_1_race.csv").write_text("Round\n1\n", encoding="utf-8")

    # Empty raw dir should be ignored
    (tmp_path / "data" / "raw" / "season" / "2027").mkdir(parents=True)

    manifest_dir = tmp_path / "web" / "public" / "data"
    manifest_dir.mkdir(parents=True)
    (manifest_dir / "manifest.json").write_text(
        json.dumps({"default_season": 2024, "seasons": [2023, 2024]}),
        encoding="utf-8",
    )

    assert discover_available_seasons(root_dir=tmp_path) == [2023, 2024, 2025, 2026]


def test_resolve_available_season_dynamic_fallback_and_explicit(tmp_path: Path) -> None:
    raw_2026 = tmp_path / "data" / "raw" / "season" / "2026"
    raw_2026.mkdir(parents=True)
    (raw_2026 / "2026_round_1_race.csv").write_text("Round\n1\n", encoding="utf-8")

    ref_2027 = datetime(2027, 1, 1, tzinfo=timezone.utc)

    # Without calendar_service: falls back dynamically to 2026
    yr, used_fallback = resolve_available_season(root_dir=tmp_path, ref_dt=ref_2027)
    assert (yr, used_fallback) == (2026, True)

    # With calendar_service failing for 2027: falls back dynamically to 2026
    mock_cal = MagicMock()
    mock_cal.get_season_schedule.side_effect = CalendarUnavailableError("no 2027 schedule")
    yr, used_fallback = resolve_available_season(
        root_dir=tmp_path,
        calendar_service=mock_cal,
        ref_dt=ref_2027,
    )
    assert (yr, used_fallback) == (2026, True)

    # Explicit year never substitutes another season
    yr, used_fallback = resolve_available_season(
        requested_year=2027,
        root_dir=tmp_path,
        calendar_service=mock_cal,
        ref_dt=ref_2027,
    )
    assert (yr, used_fallback) == (2027, False)


def test_circuits_cmd_off_season_fallback_and_explicit_year_failure(tmp_path: Path) -> None:
    raw_2026 = tmp_path / "data" / "raw" / "season" / "2026"
    raw_2026.mkdir(parents=True)
    (raw_2026 / "2026_round_1_race.csv").write_text("Round\n1\n", encoding="utf-8")

    sample_event = SimpleNamespace(
        round_number=1,
        circuit_key="melbourne",
        event_name="Australian Grand Prix",
        circuit_name="Albert Park",
        country="Australia",
        is_sprint=False,
    )

    def _schedule(year: int):
        if year == 2027:
            raise CalendarUnavailableError("not published")
        if year == 2026:
            return [sample_event]
        raise CalendarUnavailableError("unknown")

    mock_cal = MagicMock()
    mock_cal.get_season_schedule.side_effect = _schedule
    mock_loader = SimpleNamespace(tracks_config={"melbourne": {"track_length_km": 5.278, "circuit_type": "street"}})

    runner = CliRunner()
    with (
        patch("apexgrid.cli.typer_app.PROJECT_ROOT", tmp_path),
        patch("apexgrid.cli.typer_app.get_active_season", return_value=2027),
        patch("apexgrid.data.calendar_service.CalendarService", return_value=mock_cal),
        patch("apexgrid.data.data_loader.DataLoader", return_value=mock_loader),
    ):
        # Default (no --year): warns and falls back to 2026
        res_default = runner.invoke(app, ["circuits"], env={"COLUMNS": "140"})
        assert res_default.exit_code == 0, res_default.output
        assert "Schedule for 2027 is not published yet; showing latest available season 2026" in res_default.output
        normalized_out = " ".join(res_default.output.split())
        assert "2026 FIA Formula 1 World Championship Calendar" in normalized_out
        assert "Australian Grand Prix" in normalized_out
        assert "melbourne" in normalized_out

        # Explicit --year 2027: fails with non-zero exit code
        res_explicit = runner.invoke(app, ["circuits", "--year", "2027"], env={"COLUMNS": "140"})
        assert res_explicit.exit_code == 1
        assert "unavailable" in res_explicit.output.lower()
