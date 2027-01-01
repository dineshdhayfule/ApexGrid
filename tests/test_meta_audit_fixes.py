"""Regression tests for the 5 verified non-splitting meta-audit fixes."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import pandas as pd
import pytest

from apexgrid.cli.menu import InteractiveMenu
from apexgrid.cli.terminal_ui import TEAM_COLORS, get_team_colors
from apexgrid.models.evaluate import ModelEvaluator
from apexgrid.models.predict import Predictor
from apexgrid.pipeline.contracts import CapabilitiesSpec, RunExecutionSpec
from apexgrid.pipeline.race_prediction_pipeline import RacePredictionPipeline
from apexgrid.services.stage_availability import _STAGE_TO_SESSION_SLUG
from apexgrid.utils.team_mapping import normalize_team_name


def test_blending_weight_parity_and_after_quali_contract(model_config: dict) -> None:
    predictor = Predictor(model_config)
    for stage in ("after_qualifying", "before_race"):
        assert predictor.resolve_blending_weights(
            circuit_type="street",
            stage=stage,
            overtaking_ease=0.2,
            completed_season_rounds=1,
        ) == pytest.approx((1.0, 0.0))

    # Non-quali stage applies both overtaking_ease and < 8 rounds ramp
    w_ml_early, w_grid_early = predictor.resolve_blending_weights(
        circuit_type="street",
        stage="after_fp1",
        overtaking_ease=0.2,
        completed_season_rounds=2,
    )
    w_ml_late, w_grid_late = predictor.resolve_blending_weights(
        circuit_type="street",
        stage="after_fp1",
        overtaking_ease=0.2,
        completed_season_rounds=12,
    )
    assert w_grid_early > w_grid_late
    assert w_ml_early + w_grid_early == pytest.approx(1.0)
    assert w_ml_late + w_grid_late == pytest.approx(1.0)


def test_pipeline_metadata_blending_matches_predictor(isolated_root: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    pipeline = RacePredictionPipeline(root_dir=isolated_root)
    captured: dict = {}

    def spy_resolve(**kwargs):
        captured["kwargs"] = kwargs
        return (0.4, 0.6)

    monkeypatch.setattr(pipeline.predictor, "resolve_blending_weights", spy_resolve)
    ctx = {
        "track_key": "monaco",
        "year": 2026,
        "target_round": 3,
        "stage": "after_fp1",
        "model_choice": "weekend_only",
        "custom_weights": None,
        "weekend_only": True,
        "tracks": {},
        "track_profile": SimpleNamespace(circuit_type="street"),
    }
    data_ctx = {
        "starting_grid_df": pd.DataFrame(),
        "training_features": None,
        "target_features": pd.DataFrame([{"Abbreviation": "VER", "circuit_overtaking_ease": 0.15}]),
        "effective_features": [],
    }
    model_ctx = pipeline._fit_and_evaluate_models(ctx, data_ctx)
    assert captured["kwargs"]["overtaking_ease"] == pytest.approx(0.15)
    assert captured["kwargs"]["completed_season_rounds"] == 2
    assert (model_ctx["w_ml"], model_ctx["w_grid"]) == (0.4, 0.6)


def test_run_spec_forwards_fields_statelessly(isolated_root: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    pipeline = RacePredictionPipeline(root_dir=isolated_root)
    orig_root = pipeline.root_dir
    orig_out = pipeline.output_dir
    captured: dict = {}

    def fake_run(self, **kwargs):
        captured.update(kwargs)
        return {"ok": True}

    monkeypatch.setattr(RacePredictionPipeline, "run", fake_run)
    custom_out = tmp_path / "custom_out"
    spec = RunExecutionSpec(
        track_key="monaco",
        year=2026,
        stage="after_qualifying",
        model_choice="ensemble",
        custom_weights=(0.6, 0.4),
        weekend_only=False,
        expected_grid_size=22,
        effective_features=("grid_norm",),
        capabilities=CapabilitiesSpec(),
        random_seed=99,
        output_dir=custom_out,
        root_dir=isolated_root,
        n_simulations=50,
    )
    res = pipeline.run_spec(spec)
    assert res == {"ok": True}
    assert captured["expected_grid_size"] == 22
    assert captured["effective_features"] == ("grid_norm",)
    assert captured["random_seed"] == 99
    assert captured["output_dir"] == custom_out
    assert pipeline.root_dir == orig_root
    assert pipeline.output_dir == orig_out


def test_dataframe_signature_detects_value_swaps_and_unhashable_cells() -> None:
    df1 = pd.DataFrame({"a": [1, 2], "b": [10, 20]})
    df2 = pd.DataFrame({"a": [2, 1], "b": [10, 20]})
    assert RacePredictionPipeline._dataframe_signature(df1) != RacePredictionPipeline._dataframe_signature(df2)

    df_obj1 = pd.DataFrame({"a": [[1, 2], [3, 4]]})
    df_obj2 = pd.DataFrame({"a": [[1, 2], [3, 5]]})
    assert RacePredictionPipeline._dataframe_signature(df_obj1) != RacePredictionPipeline._dataframe_signature(df_obj2)


def test_training_features_cache_key_includes_code_fingerprint(isolated_root: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    p = RacePredictionPipeline(root_dir=isolated_root)
    k1 = p._training_features_cache_key(2026, [1, 2], False, "after_qualifying", None, 22, None, None, {})
    k2 = p._training_features_cache_key(2026, [1, 2], False, "after_qualifying", None, 22, None, None, {})
    assert k1 == k2

    monkeypatch.setattr(RacePredictionPipeline, "_feature_code_fingerprint", staticmethod(lambda: "changed_fp"))
    k3 = p._training_features_cache_key(2026, [1, 2], False, "after_qualifying", None, 22, None, None, {})
    assert k3 != k1


def test_stage_slug_and_team_alias_single_source_of_truth() -> None:
    assert _STAGE_TO_SESSION_SLUG["after_sprint"] == "sprint_race"
    assert _STAGE_TO_SESSION_SLUG["after_sprint_race"] == "sprint_race"
    assert InteractiveMenu._STAGE_TO_SESSION_SLUG == _STAGE_TO_SESSION_SLUG

    alias_cases = [
        ("VISA CASH APP RACING BULLS", "Racing Bulls", "racing_bulls"),
        ("STAKE F1", "Audi", "audi"),
        ("ANDRETTI CADILLAC", "Cadillac", "cadillac"),
        ("ALFA ROMEO", "Audi", "audi"),
        ("ALPHATAURI", "Racing Bulls", "racing_bulls"),
        ("TORO ROSSO", "Racing Bulls", "racing_bulls"),
    ]
    for raw, expected_name, expected_color_key in alias_cases:
        assert normalize_team_name(raw) == expected_name
        assert get_team_colors(raw) == TEAM_COLORS[expected_color_key]


def test_evaluate_probabilistic_calibration_rejects_dropped_driver(
    isolated_root: Path,
    model_config: dict,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import apexgrid.models.evaluate as eval_mod

    evaluator = ModelEvaluator(model_config, root_dir=isolated_root)
    rows = []
    for rnd in range(1, 5):
        for i in range(6):
            rows.append({
                "Year": 2026,
                "Round": rnd,
                "Abbreviation": f"D{i:02d}",
                "TeamName": f"Team{i % 3}",
                "ActualFinish": float(i + 1),
                "GridPosition": float(i + 1),
                "grid_norm": i / 5.0,
                "driver_finish_ewma": float(i + 1),
                "Status": "Finished",
                "PaceEligible": True,
                "DNFTarget": 0,
            })
    df = pd.DataFrame(rows)

    def fake_simulate(self, target_df, *args, **kwargs):
        # Drop one active driver to simulate silent merge mismatch
        trimmed = target_df.iloc[:-1].copy()
        trimmed["WinProbability"] = 20.0
        trimmed["Top3Probability"] = 50.0
        trimmed["PointsProbability"] = 90.0
        return trimmed, {}

    monkeypatch.setattr(eval_mod, "ModelEvaluator", ModelEvaluator)
    from apexgrid.simulation.monte_carlo import MonteCarloSimulator

    monkeypatch.setattr(MonteCarloSimulator, "simulate", fake_simulate)
    with pytest.raises(ValueError, match="Calibration merge row mismatch"):
        evaluator.evaluate_probabilistic_calibration(
            training_df=df,
            feature_cols=["grid_norm", "driver_finish_ewma"],
            n_simulations=10,
        )
