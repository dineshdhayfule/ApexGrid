"""
Centralized Dual-Mode Path Resolver
===================================
Supports both:
1. Developer Mode (`pip install -e .` inside a git clone): uses repo config/, data/, outputs/, logs/.
2. Standalone Pip Mode (installed wheel outside repo): reads bundled src/config/*.json and writes
   mutable runtime directories (outputs, data, cache, logs) under ~/.apexgrid/.
"""

import json
from dataclasses import dataclass
from importlib import resources
from pathlib import Path
from typing import Any, Dict, Optional, Union

from apexgrid.utils.logging_utils import get_logger

_paths_logger = get_logger("paths")

# Anchor to package root (src/apexgrid) and repository root
_PACKAGE_DIR = Path(__file__).resolve().parents[1]
_REPO_ROOT = Path(__file__).resolve().parents[3]
_FASTF1_CACHE_PATH: Optional[Path] = None


def is_dev_mode() -> bool:
    """True if running inside a git repo clone with local pyproject.toml and src/apexgrid/config/."""
    return (_REPO_ROOT / "pyproject.toml").exists() and (_PACKAGE_DIR / "config").is_dir()


def get_runtime_root() -> Path:
    """
    Returns the base mutable workspace root:
    - Dev mode: repository root
    - Standalone pip mode: ~/.apexgrid (created if missing)
    """
    if is_dev_mode():
        return _REPO_ROOT
    root = Path.home() / ".apexgrid"
    root.mkdir(parents=True, exist_ok=True)
    return root


def _validate_rel_subpath(value: str, base: Path) -> Path:
    """Validate that a relative subpath does not escape ``base``."""
    if not value or not isinstance(value, str):
        raise ValueError(f"Invalid relative path: {value!r}")
    rel = Path(value)
    if rel.is_absolute() or ".." in rel.parts:
        raise ValueError(f"Path traversal not allowed: {value!r}")
    base_resolved = base.resolve()
    resolved = (base_resolved / rel).resolve()
    if not resolved.is_relative_to(base_resolved):
        raise ValueError(f"Path traversal detected: {value!r}")
    return resolved


def get_config_path(filename: str) -> Path:
    """
    Resolve configuration files in priority:
    1. Bundled package config (apexgrid.config via importlib.resources)
    2. User home ~/.apexgrid/config/
    """
    _validate_rel_subpath(filename, Path.home() / ".apexgrid" / "config")
    try:
        traversable = resources.files("apexgrid.config").joinpath(filename)
        if traversable.is_file():
            try:
                bundled_cfg = Path(str(traversable))
                if bundled_cfg.exists():
                    return bundled_cfg
            except (TypeError, OSError):
                pass
            with resources.as_file(traversable) as tmp_path:
                if tmp_path.exists():
                    cached_cfg = Path.home() / ".apexgrid" / "config" / filename
                    if not cached_cfg.exists():
                        cached_cfg.parent.mkdir(parents=True, exist_ok=True)
                        cached_cfg.write_bytes(tmp_path.read_bytes())
                    return cached_cfg
    except (ModuleNotFoundError, TypeError, OSError, FileNotFoundError):
        pass

    pkg_cfg = _PACKAGE_DIR / "config" / filename
    if pkg_cfg.exists():
        return pkg_cfg

    user_cfg = Path.home() / ".apexgrid" / "config" / filename
    if user_cfg.exists():
        return user_cfg

    return pkg_cfg


def resolve_config_file(filename: str, root_dir: Optional[Path] = None) -> Path:
    """
    Resolve a config file, honoring an explicit root_dir config path if it exists
    (e.g., in isolated unit tests), otherwise falling back to get_config_path().
    """
    if root_dir is not None:
        base = Path(root_dir)
        for candidate in (
            base / "src" / "apexgrid" / "config" / filename,
            base / "src" / "config" / filename,
            base / "config" / filename,
        ):
            if candidate.exists():
                return candidate
    return get_config_path(filename)


def _normalize_runtime_root(root_dir: Optional[Union[str, Path]] = None) -> Path:
    root = Path(root_dir) if root_dir is not None else get_runtime_root()
    if root.name == "raw" and root.parent.name == "data":
        return root.parent.parent
    if root.name == "data":
        return root.parent
    return root


def _resolve_configured_path(root: Path, configured: Optional[str], default: str) -> Path:
    candidate = Path(configured or default).expanduser()
    return candidate.resolve() if candidate.is_absolute() else (root / candidate).resolve()


@dataclass(frozen=True)
class PathSettings:
    """Resolved runtime data, output, and cache directories from settings.json."""

    root_dir: Path
    raw_data_dir: Path
    processed_data_dir: Path
    outputs_dir: Path
    cache_dir: Path
    settings_path: Path
    settings: Dict[str, Any]

    @classmethod
    def from_root(cls, root_dir: Optional[Union[str, Path]] = None) -> "PathSettings":
        root = _normalize_runtime_root(root_dir).resolve()
        settings_path = resolve_config_file("settings.json", root)
        settings_data: Dict[str, Any] = {}
        if settings_path.exists():
            try:
                loaded = json.loads(settings_path.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    settings_data = loaded
            except (OSError, ValueError, TypeError) as exc:
                _paths_logger.warning("Unable to load configured paths from %s: %s", settings_path, exc)
        paths_cfg = settings_data.get("paths", {})
        if not isinstance(paths_cfg, dict):
            paths_cfg = {}

        return cls(
            root_dir=root,
            raw_data_dir=_resolve_configured_path(
                root,
                paths_cfg.get("raw_data_dir") or paths_cfg.get("data_raw"),
                "data/raw",
            ),
            processed_data_dir=_resolve_configured_path(
                root,
                paths_cfg.get("processed_data_dir") or paths_cfg.get("data_processed"),
                "data/processed",
            ),
            outputs_dir=_resolve_configured_path(
                root,
                paths_cfg.get("outputs_dir") or paths_cfg.get("outputs"),
                "outputs",
            ),
            cache_dir=_resolve_configured_path(
                root,
                paths_cfg.get("cache_dir"),
                "data/cache",
            ),
            settings_path=settings_path,
            settings=settings_data,
        )


def get_cache_dir(root_dir: Optional[Path] = None) -> Path:
    """Resolve the configured application cache root relative to the runtime root."""
    return PathSettings.from_root(root_dir).cache_dir


def get_fastf1_cache_dir(root_dir: Optional[Path] = None) -> Path:
    """Return the FastF1 namespace inside the configured cache root."""
    return get_cache_dir(root_dir) / "fastf1"


def get_walk_forward_cache_dir(root_dir: Optional[Path] = None) -> Path:
    """Return the walk-forward OOF cache namespace inside the configured cache root."""
    return get_cache_dir(root_dir) / "walk_forward"


def get_feature_cache_dir(root_dir: Optional[Path] = None) -> Path:
    """Return the built training-feature cache namespace inside the configured cache root."""
    return get_cache_dir(root_dir) / "features"


def get_fastf1_cache_metadata(root_dir: Optional[Path] = None) -> Optional[dict]:
    """Read the FastF1 cache version stamp if present and valid."""
    meta_path = get_fastf1_cache_dir(root_dir) / "fastf1_cache_meta.json"
    if not meta_path.is_file():
        return None
    try:
        data = json.loads(meta_path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, ValueError):
        return None


def enable_fastf1_cache(
    root_dir: Optional[Path] = None,
    cache_dir: Optional[Path] = None,
) -> Path:
    """Enable FastF1's persistent HTTP cache in the configured namespace."""
    import fastf1

    global _FASTF1_CACHE_PATH
    cache_path = (
        Path(cache_dir).expanduser().resolve()
        if cache_dir is not None
        else get_fastf1_cache_dir(root_dir)
    )
    cache_path.mkdir(parents=True, exist_ok=True)
    meta_path = cache_path / "fastf1_cache_meta.json"
    ff1_version = str(getattr(fastf1, "__version__", "unknown"))
    meta_payload = {"fastf1_version": ff1_version, "schema_version": 1}
    try:
        meta_path.write_text(json.dumps(meta_payload), encoding="utf-8")
    except OSError:
        pass
    configure_cache = getattr(fastf1.Cache, "configure", None)
    if configure_cache is not None:
        configure_cache(cache_dir=str(cache_path))
    else:
        fastf1.Cache.enable_cache(str(cache_path))
    _FASTF1_CACHE_PATH = cache_path.resolve()
    return _FASTF1_CACHE_PATH


def is_fastf1_cache_active(cache_dir: Optional[Path] = None) -> bool:
    """Report whether ApexGrid enabled FastF1 caching for this process/path."""
    if _FASTF1_CACHE_PATH is None:
        return False
    if cache_dir is None:
        return True
    expected_path = Path(cache_dir).expanduser().resolve()
    if expected_path.name != "fastf1":
        expected_path = expected_path / "fastf1"
    return _FASTF1_CACHE_PATH == expected_path


def get_workspace_dir(category: str) -> Path:
    """
    Resolve mutable working directories ('outputs', 'data/raw', 'data/cache', 'logs').
    In dev mode: returns repo_root / category.
    In standalone mode: returns ~/.apexgrid / category.
    Automatically creates the directory if it does not exist.
    """
    path = _validate_rel_subpath(category, get_runtime_root())
    path.mkdir(parents=True, exist_ok=True)
    return path
