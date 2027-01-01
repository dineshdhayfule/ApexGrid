"""F1 Race Prediction Root Package."""

import os
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from apexgrid.pipeline.race_prediction_pipeline import RacePredictionPipeline

__version__ = "1.6.0"

__all__ = ["RacePredictionPipeline", "__version__", "load_runtime_dotenv"]


def load_runtime_dotenv() -> None:
    """Load `.env` credentials without overriding explicit environment variables."""
    try:
        from dotenv import load_dotenv
    except ImportError:
        return

    candidates = [Path.cwd() / ".env"]
    try:
        from apexgrid.utils.paths import get_runtime_root

        runtime_env = get_runtime_root() / ".env"
        if runtime_env not in candidates:
            candidates.append(runtime_env)
    except (OSError, RuntimeError, ValueError) as exc:
        import logging

        logging.getLogger("apexgrid").debug("Skipping runtime root .env discovery: %s", exc)

    for env_path in candidates:
        if env_path.is_file():
            load_dotenv(dotenv_path=env_path, override=False)

    if "F1_USERNAME" not in os.environ and "email" in os.environ:
        os.environ["F1_USERNAME"] = os.environ["email"]
    if "F1_PASSWORD" not in os.environ and "pass" in os.environ:
        os.environ["F1_PASSWORD"] = os.environ["pass"]


load_runtime_dotenv()


def __getattr__(name: str) -> Any:
    if name == "RacePredictionPipeline":
        from apexgrid.pipeline.race_prediction_pipeline import RacePredictionPipeline

        globals()["RacePredictionPipeline"] = RacePredictionPipeline
        return RacePredictionPipeline
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
