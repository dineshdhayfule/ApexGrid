"""Typing protocol for GridRetriever host attributes and helpers used by grid source mixins."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional, Protocol, Tuple, Union

import pandas as pd


class GridRetrieverProtocol(Protocol):
    """Structural interface satisfied by GridRetriever for grid source mixins."""

    root_dir: Path
    raw_data_dir: Path

    @staticmethod
    def _cache_context(
        source: str,
        year: int,
        round_num: int,
        track_key: str,
        stage: str,
        root_dir: Optional[Union[str, Path]] = None,
    ) -> Dict[str, Any]: ...

    def _grid_cache_path(self, context: Dict[str, Any], source: str) -> Path: ...

    def _legacy_grid_cache_path(self, source: str, year: int, round_num: int) -> Path: ...

    def _grid_payload_matches(
        self,
        data: Dict[str, Any],
        year: int,
        round_num: int,
        track_key: str,
    ) -> bool: ...

    def _load_grid_cache(
        self,
        path: Path,
        legacy_path: Path,
        context: Dict[str, Any],
        year: int,
        round_num: int,
        track_key: str,
    ) -> Tuple[Optional[Dict[str, Any]], bool]: ...

    @staticmethod
    def _write_grid_cache(path: Path, data: Dict[str, Any], context: Dict[str, Any]) -> None: ...

    def validate_manifest_json(self, data: Dict[str, Any]) -> Tuple[bool, List[str]]: ...

    def validate_grid_dataframe(
        self,
        df: pd.DataFrame,
        expected_grid_size: int = 22,
    ) -> Tuple[bool, List[str]]: ...

    def _manifest_to_dataframe(
        self,
        manifest_data: Dict[str, Any],
        expected_grid_size: int = 22,
    ) -> pd.DataFrame: ...
