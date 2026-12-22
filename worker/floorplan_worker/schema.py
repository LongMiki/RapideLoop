"""Output assembly helpers for the frozen TwinFloor / ParserOutput contract."""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Iterable

from .constants import FAILURE_PRIORITY, SCHEMA_VERSION

DEFAULT_METRIC = {
    "scaleKnown": False,
    "floorElevationMeters": 0.0,
    "floorToFloorMeters": 3.2,
    "wallHeightMeters": 3.0,
    "slabThicknessMeters": 0.18,
    "doorHeightMeters": 2.2,
    "shaftHeightMeters": 3.2,
}
DEFAULT_WALL_THICKNESS_METERS = 0.18
DEFAULT_WALL_HEIGHT_METERS = 3.0


def ordered_failure_types(types: Iterable[str]) -> list[str]:
    """Deduplicate and sort failure types by explicit priority."""
    unique: list[str] = []
    for item in types:
        if item and item not in unique:
            unique.append(item)
    order = {name: index for index, name in enumerate(FAILURE_PRIORITY)}
    return sorted(unique, key=lambda name: order.get(name, 999))


def primary_failure_type(status: str, failure_types: Iterable[str]) -> str | None:
    """Primary failure type for display.  `ok` drafts have no primary failure."""
    if status == "ok":
        return None
    ordered = ordered_failure_types(failure_types)
    if ordered:
        return ordered[0]
    return {
        "recognition_failed": "recognition_failed",
        "points_missing": "points_missing",
        "needs_review": "scale_unconfirmed",
    }.get(status)


def coordinate_system(
    width: float,
    height: float,
    file_name: str,
    *,
    page: int | None = None,
) -> dict[str, Any]:
    source: dict[str, Any] = {"widthPx": _number(width), "heightPx": _number(height), "fileName": file_name}
    if page is not None:
        source["page"] = page
    return {
        "normalized": {
            "origin": "top-left",
            "uAxis": "right",
            "vAxis": "down",
            "uRange": [0, 1],
            "vRange": [0, 1],
        },
        "source": source,
        "metric": dict(DEFAULT_METRIC),
    }


def _number(value: float) -> int | float:
    value = float(value)
    if abs(value - round(value)) < 1e-9:
        return int(round(value))
    return round(value, 4)


def provenance(source: str, precision: str, label: str, note: str) -> dict[str, str]:
    return {"source": source, "precision": precision, "label": label, "note": note}


def alignment_needs_confirmation(reason: str) -> dict[str, str]:
    """TwinFloor.alignment for drafts without a shared registration reference.

    Contract values are 'base' | 'aligned' | 'needs_confirmation'.
    """
    return {
        "status": "needs_confirmation",
        "reference": "none",
        "note": reason,
    }


# Backward-compatible alias used by early worker code paths.
registration_unconfirmed = alignment_needs_confirmation


def space_kind_from_text(text: str) -> str:
    if re.search(r"(CORRIDOR|连廊|走廊)", text, re.I):
        return "corridor"
    if re.search(r"(HALL|LANDING|候梯厅|门厅|前厅)", text, re.I):
        return "hall"
    if re.search(r"(LOBBY|大堂)", text, re.I):
        return "lobby"
    if re.search(r"(STAIR|STEPS|STAIRCASE|楼梯|樓梯)", text, re.I):
        return "stairwell"
    if re.search(r"(SHAFT|井道)", text, re.I):
        return "shaft"
    if re.search(r"(SERVICE|储藏|设备间)", text, re.I):
        return "service"
    return "room"


def finalize_floor(
    floor: dict[str, Any],
    *,
    warnings: list[dict[str, Any]],
    overall_confidence: float,
    status: str,
    failure_types: list[str],
) -> dict[str, Any]:
    types = ordered_failure_types(failure_types)
    floor["recognition"] = {
        "overallConfidence": round(float(overall_confidence), 3),
        "warnings": warnings,
    }
    # Additive display helpers.  TwinFloor itself has no status/failure field.
    floor["status"] = status
    floor["failureTypes"] = types
    floor["failureType"] = primary_failure_type(status, types)
    return floor


def canonical_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def geometry_hash(floor_drafts: list[dict[str, Any]]) -> str:
    """Hash recognition geometry, excluding the source file name and timings.

    The same bytes uploaded under a different name must produce the same hash.
    """
    stripped: list[dict[str, Any]] = []
    for draft in floor_drafts:
        copy = json.loads(json.dumps(draft, ensure_ascii=False))
        coord = copy.get("coordinateSystem", {})
        source = coord.get("source", {})
        source.pop("fileName", None)
        stripped.append(copy)
    return sha256_text(canonical_json(stripped))


def make_warning(
    code: str,
    message: str,
    severity: str = "warn",
    confidence: float | None = None,
    **extra: Any,
) -> dict[str, Any]:
    warning: dict[str, Any] = {"code": code, "message": message, "severity": severity}
    if confidence is not None:
        warning["confidence"] = round(float(confidence), 3)
    for key, value in extra.items():
        if value is not None:
            warning[key] = value
    return warning


def warning_set(warnings: Iterable[dict[str, Any]]) -> set[str]:
    return {str(item.get("code")) for item in warnings}


def aggregate_warnings(outcomes: Iterable[Any]) -> list[dict[str, Any]]:
    merged: list[dict[str, Any]] = []
    seen: set[str] = set()
    for outcome in outcomes:
        for warning in outcome.warnings:
            key = canonical_json(warning)
            if key in seen:
                continue
            seen.add(key)
            merged.append(warning)
    return merged


def aggregate_failure_types(outcomes: Iterable[Any]) -> list[str]:
    types: list[str] = []
    for outcome in outcomes:
        types.extend(outcome.failure_types)
    return ordered_failure_types(types)


def aggregate_status(outcomes: list[Any]) -> str:
    if not outcomes:
        return "recognition_failed"
    rank = {"ok": 0, "needs_review": 1, "points_missing": 2, "recognition_failed": 3, "unsupported": 3}
    return max((outcome.status for outcome in outcomes), key=lambda status: rank.get(status, 0))


def build_parser_output(
    *,
    source: dict[str, Any],
    outcomes: list[Any],
    diagnostics: dict[str, Any],
    parser: dict[str, str],
) -> dict[str, Any]:
    from .constants import PARSER_ID, PARSER_VERSION

    status = aggregate_status(outcomes)
    failure_types = aggregate_failure_types(outcomes)
    output: dict[str, Any] = {
        "schemaVersion": SCHEMA_VERSION,
        "parser": parser or {"id": PARSER_ID, "version": PARSER_VERSION},
        "source": source,
        "status": status,
        "failureType": primary_failure_type(status, failure_types),
        "failureTypes": failure_types,
        "warnings": aggregate_warnings(outcomes),
        "floorDrafts": [outcome.floor for outcome in outcomes],
        "diagnostics": diagnostics,
    }
    diagnostics["geometryHash"] = geometry_hash(output["floorDrafts"])
    diagnostics["status"] = status
    diagnostics["failureType"] = output["failureType"]
    diagnostics["failureTypes"] = failure_types
    return output
