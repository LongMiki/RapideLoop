"""Small internal result container shared by raster/vector pipelines."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class FloorOutcome:
    floor: dict[str, Any]
    status: str
    failure_types: list[str]
    warnings: list[dict[str, Any]]
    diagnostics: dict[str, Any]
    source_kind: str = "raster"
    width: float = 0.0
    height: float = 0.0
    page: int | None = None
