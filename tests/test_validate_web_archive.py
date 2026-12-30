"""Unit tests for scripts/validate_web_archive.py and archive integrity fixes."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

_SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
if str(_SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS_DIR))

from export_web_archive import _compute_championship_projection  # noqa: E402
from validate_web_archive import validate_archive  # noqa: E402

from apexgrid.models.dnf_hazard import DNFHazardModel  # noqa: E402


def _make_driver(i: int, team: str = "TeamA", dnf: float = 10.0) -> dict:
    return {
        "abbr": f"D{i:02d}",
        "team": team,
        "quali_pos": i + 1,
        "grid_pos": i + 1,
        "is_pit_lane_start": False,
        "predicted_pos": i + 1,
        "expected_finish": float(i + 1),
        "p5": i + 1,
        "p10": i + 1,
        "p25": i + 1,
        "p50": i + 1,
        "p75": i + 1,
        "p90": i + 1,
        "p95": i + 1,
        "win_prob": 100.0 if i == 0 else 0.0,
        "top3_prob": 100.0 if i < 3 else 0.0,
        "top5_prob": 100.0 if i < 5 else 0.0,
        "points_prob": 100.0 if i < 10 else 0.0,
        "dnf_prob": dnf,
        "actual_pos": i + 1,
        "actual_points": 25.0 if i == 0 else 0.0,
    }


def _write_minimal_archive(tmp_path: Path, rounds: list[dict]) -> None:
    circuits = {
        "season": 2026,
        "count": len(rounds),
        "circuits": [{"round": r["round"], "track_key": r["track_key"]} for r in rounds],
    }
    preds = {
        "schema_version": 2,
        "season": 2026,
        "summary": {
            "evaluated_rounds": sum(1 for r in rounds if r.get("evaluated")),
            "winner_hits": sum(1 for r in rounds if r.get("evaluated") and r.get("winner_hit")),
            "winner_in_podium_hits": sum(1 for r in rounds if r.get("evaluated") and r.get("winner_in_podium")),
        },
        "rounds": rounds,
    }
    manifest = {
        "schema_version": 2,
        "seasons": [2026],
        "files": {"2026": {"predictions": "predictions_2026.json", "circuits": "circuits_2026.json"}},
    }
    (tmp_path / "circuits_2026.json").write_text(json.dumps(circuits), encoding="utf-8")
    (tmp_path / "predictions_2026.json").write_text(json.dumps(preds), encoding="utf-8")
    (tmp_path / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")


def test_validate_archive_passes_clean_fixture(tmp_path: Path) -> None:
    r1 = {
        "round": 1,
        "track_key": "bahrain",
        "stage": "post_race",
        "evaluated": True,
        "winner_hit": True,
        "winner_in_podium": True,
        "model_comparison": [{"model_name": "RF", "mae": 2.0, "spearman": 0.8, "pairwise_accuracy": 0.8}],
        "evaluation": {"mae_expected": 2.1, "spearman": 0.82, "dnf_accuracy": 90.0},
        "predictions": [_make_driver(i, team=f"T{i // 2}", dnf=10.0 + i * 0.2) for i in range(20)],
    }
    _write_minimal_archive(tmp_path, [r1])
    res = validate_archive(tmp_path)
    assert res["errors"] == 0
    assert res["warnings"] == 0


def test_validate_archive_flags_dnf_blowup_and_cp_decrease(tmp_path: Path) -> None:
    r1 = {
        "round": 1,
        "track_key": "bahrain",
        "stage": "post_race",
        "evaluated": True,
        "winner_hit": True,
        "winner_in_podium": True,
        "model_comparison": [{"model_name": "RF"}],
        "evaluation": {"mae_expected": 2.0},
        "predictions": [_make_driver(i, dnf=85.0) for i in range(20)],
        "championship_projection": {
            "remaining_rounds": 2,
            "drivers": [{"abbr": "D00", "current_points": 25.0, "title_prob": 100.0}],
            "constructors": [{"team": "TeamA", "current_points": 25.0, "title_prob": 100.0}],
        },
    }
    r2 = {
        "round": 2,
        "track_key": "jeddah",
        "stage": "post_race",
        "evaluated": True,
        "winner_hit": True,
        "winner_in_podium": True,
        "model_comparison": [{"model_name": "RF"}],
        "evaluation": {"mae_expected": 2.0},
        "predictions": [_make_driver(i, dnf=10.0) for i in range(20)],
        "championship_projection": {
            "remaining_rounds": 1,
            "drivers": [{"abbr": "D00", "current_points": 25.0, "title_prob": 100.0}],
            "constructors": [{"team": "TeamA", "current_points": 10.0, "title_prob": 100.0}],
        },
    }
    _write_minimal_archive(tmp_path, [r1, r2])
    res = validate_archive(tmp_path)
    checks = {i["check"] for i in res["issues"]}
    assert "dnf_mean_outlier" in checks
    assert "cp_team_pts_decreased" in checks
    assert res["errors"] >= 2


def test_championship_projection_preserves_team_points_on_driver_switch() -> None:
    rounds = [
        {
            "round": 1,
            "predictions": [
                {"abbr": "LAW", "team": "Racing Bulls", "actual_points": 10.0, "expected_points": 4.0, "p10": 5, "p90": 15},
                {"abbr": "VER", "team": "Red Bull", "actual_points": 25.0, "expected_points": 20.0, "p10": 1, "p90": 4},
            ],
        },
        {
            "round": 2,
            "predictions": [
                {"abbr": "LAW", "team": "Red Bull Racing", "actual_points": 8.0, "expected_points": 8.0, "p10": 4, "p90": 12},
                {"abbr": "VER", "team": "Red Bull Racing", "actual_points": 18.0, "expected_points": 18.0, "p10": 1, "p90": 5},
            ],
        },
    ]
    proj = _compute_championship_projection(rounds, total_rounds=5, sprint_round_nums=set(), n_simulations=100)
    assert proj is not None
    by_team = {c["team"]: c["current_points"] for c in proj["constructors"]}
    assert by_team["Racing Bulls"] == 10.0
    assert by_team["Red Bull Racing"] == 51.0


def test_dnf_hazard_small_sample_shrinks_and_avoids_grid_inversion() -> None:
    # 38 rows (<60) where pole-sitters retired and backmarkers finished
    df = pd.DataFrame(
        [
            {
                "Round": r,
                "DNFTarget": 1 if i < 3 else 0,
                "driver_dnf_rate": 0.4 if i < 3 else 0.05,
                "GridPosition": float(i + 1),
                "rain_probability": 0.2,
                "wet_conditions_indicator": 0.0,
            }
            for r in (1, 2)
            for i in range(19)
        ]
    )
    model = DNFHazardModel(random_state=42).fit(df)
    probs = model.predict_proba(df[df["Round"] == 2])
    assert np.all((probs >= 0.03) & (probs <= 0.35))
    # Small-sample gate blends completely to empirical prior -> no inverted correlation
    assert np.std(probs) < 1e-6
