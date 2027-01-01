"""Unit tests for scripts/weekend_watcher.py safety guards."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

_REPO_ROOT = Path(__file__).resolve().parents[1]
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from scripts import weekend_watcher


def _write_predictions(path: Path, rounds: list) -> None:
    path.write_text(
        json.dumps({"schema_version": 2, "season": 2026, "rounds": rounds}),
        encoding="utf-8",
    )


def _write_circuits(path: Path, count: int) -> None:
    circuits = [{"round": i + 1, "track_key": f"track_{i + 1}"} for i in range(count)]
    path.write_text(
        json.dumps({"season": 2026, "count": count, "circuits": circuits}),
        encoding="utf-8",
    )


def test_count_populated_rounds_and_sessions(tmp_path: Path) -> None:
    pred_path = tmp_path / "predictions_2026.json"
    assert weekend_watcher._count_populated_rounds_and_sessions(pred_path) == (0, 0)

    _write_predictions(pred_path, [])
    assert weekend_watcher._count_populated_rounds_and_sessions(pred_path) == (0, 0)

    _write_predictions(
        pred_path,
        [
            {"round": 1, "predictions": [{"abbr": "VER"}]},
            {
                "round": 2,
                "predictions": [{"abbr": "NOR"}],
                "stages": {
                    "after_fp1": {"predictions": [{"abbr": "NOR"}]},
                    "post_race": {"predictions": [{"abbr": "NOR"}]},
                },
            },
            {"round": 3, "predictions": []},
        ],
    )
    assert weekend_watcher._count_populated_rounds_and_sessions(pred_path) == (2, 3)


def test_validate_export_safety_blocks_empty_and_shrink(tmp_path: Path) -> None:
    existing_dir = tmp_path / "existing"
    staging_dir = tmp_path / "staging"
    existing_dir.mkdir()
    staging_dir.mkdir()

    _write_predictions(
        existing_dir / "predictions_2026.json",
        [
            {"round": 1, "predictions": [{"abbr": "VER"}]},
            {"round": 2, "predictions": [{"abbr": "NOR"}]},
        ],
    )
    _write_circuits(existing_dir / "circuits_2026.json", 2)

    # Empty new predictions must abort even with allow_shrink=True
    _write_predictions(staging_dir / "predictions_2026.json", [])
    _write_circuits(staging_dir / "circuits_2026.json", 2)
    assert weekend_watcher._validate_export_safety(2026, staging_dir, existing_dir, allow_shrink=False) is not None
    assert weekend_watcher._validate_export_safety(2026, staging_dir, existing_dir, allow_shrink=True) is not None

    # Shrunk rounds must abort unless allow_shrink=True
    _write_predictions(staging_dir / "predictions_2026.json", [{"round": 1, "predictions": [{"abbr": "VER"}]}])
    assert weekend_watcher._validate_export_safety(2026, staging_dir, existing_dir, allow_shrink=False) is not None
    assert weekend_watcher._validate_export_safety(2026, staging_dir, existing_dir, allow_shrink=True) is None

    # Empty circuits must abort
    _write_predictions(
        staging_dir / "predictions_2026.json",
        [
            {"round": 1, "predictions": [{"abbr": "VER"}]},
            {"round": 2, "predictions": [{"abbr": "NOR"}]},
        ],
    )
    _write_circuits(staging_dir / "circuits_2026.json", 0)
    assert weekend_watcher._validate_export_safety(2026, staging_dir, existing_dir, allow_shrink=False) is not None


def test_run_watcher_aborts_empty_export_without_overwriting(tmp_path: Path, monkeypatch, capsys) -> None:
    output_dir = tmp_path / "data"
    output_dir.mkdir()
    existing_pred = output_dir / "predictions_2026.json"
    existing_circ = output_dir / "circuits_2026.json"
    existing_manifest = output_dir / "manifest.json"
    _write_predictions(existing_pred, [{"round": 1, "predictions": [{"abbr": "VER"}]}])
    _write_circuits(existing_circ, 1)
    existing_manifest.write_text(json.dumps({"last_published_key": "2026_r01_post_race_complete"}), encoding="utf-8")

    gh_output = tmp_path / "gh_output.txt"
    monkeypatch.setenv("GITHUB_OUTPUT", str(gh_output))

    ev = SimpleNamespace(
        round_number=23,
        circuit_key="abu_dhabi",
        location="Yas Marina",
        event_name="Abu Dhabi Grand Prix",
        event_date="2026-12-06",
        is_sprint=False,
    )
    mock_cal = MagicMock()
    mock_cal.get_season_schedule.return_value = [ev]
    mock_stage_svc = MagicMock()
    mock_stage_svc.get_stages.return_value = [
        SimpleNamespace(key="post_race", selectable=True, status="YES")
    ]

    def fake_export_archive(year, stage, output_dir, root_dir, is_delayed, target_round):
        _write_predictions(output_dir / f"predictions_{year}.json", [])
        _write_circuits(output_dir / f"circuits_{year}.json", 23)
        manifest = {"last_published_key": "", "latest_p1_favorite": "", "latest_model_name": ""}
        (output_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        return manifest

    with (
        patch.object(weekend_watcher, "CalendarService", return_value=mock_cal),
        patch.object(weekend_watcher, "StageAvailabilityService", return_value=mock_stage_svc),
        patch.object(weekend_watcher, "_run_cli_step"),
        patch.object(weekend_watcher, "_cleanup_fastf1_cache"),
        patch.object(weekend_watcher, "export_archive", side_effect=fake_export_archive),
    ):
        rc = weekend_watcher.run_watcher(
            year=2026,
            target_round=23,
            output_dir=output_dir,
            manifest_path=None,
            force=True,
        )

    assert rc == 1
    captured = capsys.readouterr()
    assert "ERROR:" in captured.err
    assert "changed=false" in gh_output.read_text(encoding="utf-8")
    # Existing data must remain intact
    assert json.loads(existing_pred.read_text(encoding="utf-8"))["rounds"][0]["round"] == 1
    assert json.loads(existing_manifest.read_text(encoding="utf-8"))["last_published_key"] == "2026_r01_post_race_complete"


def test_run_watcher_force_publishes_when_valid(tmp_path: Path, monkeypatch) -> None:
    output_dir = tmp_path / "data"
    output_dir.mkdir()
    _write_predictions(output_dir / "predictions_2026.json", [{"round": 1, "predictions": [{"abbr": "VER"}]}])
    _write_circuits(output_dir / "circuits_2026.json", 1)
    (output_dir / "manifest.json").write_text(
        json.dumps({"last_published_key": "2026_r01_post_race_complete"}), encoding="utf-8"
    )

    gh_output = tmp_path / "gh_output.txt"
    monkeypatch.setenv("GITHUB_OUTPUT", str(gh_output))

    ev = SimpleNamespace(
        round_number=1,
        circuit_key="melbourne",
        location="Melbourne",
        event_name="Australian Grand Prix",
        event_date="2026-03-08",
        is_sprint=False,
    )
    mock_cal = MagicMock()
    mock_cal.get_season_schedule.return_value = [ev]
    mock_stage_svc = MagicMock()
    mock_stage_svc.get_stages.return_value = [
        SimpleNamespace(key="post_race", selectable=True, status="YES")
    ]

    def fake_export_archive(year, stage, output_dir, root_dir, is_delayed, target_round):
        _write_predictions(
            output_dir / f"predictions_{year}.json",
            [{"round": 1, "predictions": [{"abbr": "NOR"}]}],
        )
        _write_circuits(output_dir / f"circuits_{year}.json", 1)
        manifest = {
            "last_published_key": "2026_r01_post_race_complete",
            "latest_p1_favorite": "NOR",
            "latest_model_name": "auto",
        }
        (output_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        return manifest

    with (
        patch.object(weekend_watcher, "CalendarService", return_value=mock_cal),
        patch.object(weekend_watcher, "StageAvailabilityService", return_value=mock_stage_svc),
        patch.object(weekend_watcher, "_run_cli_step"),
        patch.object(weekend_watcher, "_cleanup_fastf1_cache"),
        patch.object(weekend_watcher, "export_archive", side_effect=fake_export_archive),
    ):
        rc = weekend_watcher.run_watcher(
            year=2026,
            target_round=1,
            output_dir=output_dir,
            manifest_path=None,
            force=True,
        )

    assert rc == 0
    assert "changed=true" in gh_output.read_text(encoding="utf-8")
    updated = json.loads((output_dir / "predictions_2026.json").read_text(encoding="utf-8"))
    assert updated["rounds"][0]["predictions"][0]["abbr"] == "NOR"


def test_stage_availability_unverified_not_selectable_and_watcher_picks_pre_fp1() -> None:
    from apexgrid.services import StageAvailabilityService

    ev = SimpleNamespace(
        round_number=1,
        circuit_key="melbourne",
        location="Melbourne",
        event_name="Australian Grand Prix",
        circuit_name="Albert Park",
        event_date="2026-03-08",
        sessions={"Practice 1": "2099-03-06T01:30:00Z", "Race": "2099-03-08T04:00:00Z"},
        is_sprint=False,
    )
    svc = StageAvailabilityService()
    dtos = svc.get_stages(ev, 2026, 1, "melbourne", is_sprint=False, is_online=True)
    by_key = {d.key: d for d in dtos}
    assert by_key["pre_fp1"].selectable is True
    assert by_key["post_race"].status == "UNVERIFIED"
    assert by_key["post_race"].selectable is False

    stage_key, quality = weekend_watcher._pick_latest_available_stage(ev, 2026, svc)
    assert stage_key == "pre_fp1"
    assert quality == "complete"


def test_filesystem_availability_checker_detects_cached_future_and_missing(tmp_path: Path) -> None:
    from apexgrid.services import StageAvailabilityService, make_filesystem_availability_checker

    season_dir = tmp_path / "data" / "raw" / "season" / "2026"
    season_dir.mkdir(parents=True)
    fp1_csv = season_dir / "2026_round_1_fp1.csv"
    fp1_csv.write_text(
        "Driver,LapTimeSeconds,TeamName,Compound\n"
        "VER,78.123,Red Bull Racing,SOFT\n"
        "NOR,78.234,McLaren,SOFT\n",
        encoding="utf-8",
    )

    ev = SimpleNamespace(
        round_number=1,
        circuit_key="melbourne",
        location="Melbourne",
        event_name="Australian Grand Prix",
        circuit_name="Albert Park",
        event_date="2020-03-08",
        sessions={
            "Practice 1": "2020-03-06T01:30:00Z",
            "Practice 2": "2020-03-06T05:00:00Z",
            "Race": "2099-03-08T04:00:00Z",
        },
        is_sprint=False,
    )
    svc = StageAvailabilityService(availability_checker=make_filesystem_availability_checker(tmp_path))
    dtos = svc.get_stages(ev, 2026, 1, "melbourne", is_sprint=False, is_online=False)
    by_key = {d.key: d for d in dtos}
    assert by_key["after_fp1"].status == "YES"
    assert by_key["after_fp1"].selectable is True
    assert by_key["after_fp2"].status == "NO"
    assert by_key["after_fp2"].selectable is False
    assert by_key["post_race"].status == "FUTURE"
    assert by_key["post_race"].selectable is False

    stage_key, _ = weekend_watcher._pick_latest_available_stage(ev, 2026, svc)
    assert stage_key == "after_fp1"


def test_discover_grand_prix_data_cli_kwargs_aligned() -> None:
    import inspect

    from apexgrid.data.data_manager import DataManager

    sig = inspect.signature(DataManager.discover_grand_prix_data)
    assert "track_key" in sig.parameters

    repo_root = Path(__file__).resolve().parents[1]
    dm_src = (repo_root / "src" / "apexgrid" / "cli" / "screens" / "data_management.py").read_text(encoding="utf-8")
    typer_src = (repo_root / "src" / "apexgrid" / "cli" / "typer_app.py").read_text(encoding="utf-8")
    assert "discover_grand_prix_data(\n            track_key=sel_k," in dm_src
    assert "discover_grand_prix_data(track_key=" in typer_src


def test_run_watcher_handles_calendar_unavailable_error(tmp_path: Path) -> None:
    from apexgrid.data.calendar_service import CalendarUnavailableError

    mock_cal = MagicMock()
    mock_cal.get_season_schedule.side_effect = CalendarUnavailableError("no 2027 schedule")
    output_dir = tmp_path / "data"
    output_dir.mkdir()

    with patch.object(weekend_watcher, "CalendarService", return_value=mock_cal):
        assert (
            weekend_watcher.run_watcher(
                year=2027,
                target_round=None,
                output_dir=output_dir,
                manifest_path=None,
                force=False,
            )
            == 0
        )
        assert (
            weekend_watcher.run_watcher(
                year=2027,
                target_round=None,
                output_dir=output_dir,
                manifest_path=None,
                force=True,
            )
            == 1
        )
        assert (
            weekend_watcher.run_watcher(
                year=2027,
                target_round=1,
                output_dir=output_dir,
                manifest_path=None,
                force=False,
            )
            == 1
        )
