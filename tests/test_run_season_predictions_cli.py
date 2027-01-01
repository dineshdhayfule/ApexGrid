"""Tests for interactive prompts and CLI routing in scripts/run_season_predictions.py."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest


def _load_script_module():
    script_path = Path(__file__).resolve().parents[1] / "scripts" / "run_season_predictions.py"
    spec = importlib.util.spec_from_file_location("run_season_predictions", script_path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_interactive_single_season_by_number(monkeypatch: pytest.MonkeyPatch) -> None:
    mod = _load_script_module()
    answers = iter(["1", "2026", "9-last", "7", "6"])
    monkeypatch.setattr("builtins.input", lambda _prompt="": next(answers))

    captured = {}

    def _fake_run_seasons(**kwargs):
        captured.update(kwargs)
        return []

    monkeypatch.setattr(mod, "run_seasons", _fake_run_seasons)
    mod.main([])

    assert captured["years"] == [2026]
    assert captured["round_range"] == (9, None)
    assert captured["rounds_filter"] is None
    assert captured["stage"] == "after_qualifying"
    assert captured["model"] == "ensemble"
    assert captured["rf_weight"] is None
    assert captured["xgb_weight"] is None


def test_interactive_custom_weights_and_weekend_only(monkeypatch: pytest.MonkeyPatch) -> None:
    mod = _load_script_module()
    assert len(mod.MODEL_OPTIONS) == 8

    answers = iter(["1", "2025", "1-8", "9", "5", "75"])
    monkeypatch.setattr("builtins.input", lambda _prompt="": next(answers))

    captured = {}

    def _fake_run_seasons(**kwargs):
        captured.update(kwargs)
        return []

    monkeypatch.setattr(mod, "run_seasons", _fake_run_seasons)
    mod.main([])

    assert captured["years"] == [2025]
    assert captured["round_range"] == (1, 8)
    assert captured["stage"] == "post_race"
    assert captured["model"] == "hybrid"
    assert captured["rf_weight"] == pytest.approx(0.75)
    assert captured["xgb_weight"] == pytest.approx(0.25)

    answers_wknd = iter(["1", "2025", "", "7", "7"])
    monkeypatch.setattr("builtins.input", lambda _prompt="": next(answers_wknd))
    captured.clear()
    mod.main([])
    assert captured["round_range"] is None
    assert captured["rounds_filter"] is None
    assert captured["model"] == "weekend_only"


def test_interactive_multi_season_defaults_and_names(monkeypatch: pytest.MonkeyPatch) -> None:
    mod = _load_script_module()
    answers = iter(["2", "2023, 2024 2025 2024", "1 5 9", "before_race", "xgb"])
    monkeypatch.setattr("builtins.input", lambda _prompt="": next(answers))

    captured = {}

    def _fake_run_seasons(**kwargs):
        captured.update(kwargs)
        return []

    monkeypatch.setattr(mod, "run_seasons", _fake_run_seasons)
    mod.main([])

    assert captured["years"] == [2023, 2024, 2025]
    assert captured["stage"] == "before_race"
    assert captured["model"] == "xgb"


def test_cli_flags_skip_prompts(monkeypatch: pytest.MonkeyPatch) -> None:
    mod = _load_script_module()

    def _fail_if_called(_prompt=""):
        raise AssertionError("input() should not be called when CLI flags are provided")

    monkeypatch.setattr("builtins.input", _fail_if_called)

    captured = {}

    def _fake_run_seasons(**kwargs):
        captured.update(kwargs)
        return []

    monkeypatch.setattr(mod, "run_seasons", _fake_run_seasons)
    mod.main(["--years", "2024", "2025", "--round-range", "9-last", "--stage", "after_qualifying", "--model", "rf"])

    assert captured["years"] == [2024, 2025]
    assert captured["round_range"] == (9, None)
    assert captured["stage"] == "after_qualifying"
    assert captured["model"] == "rf"
