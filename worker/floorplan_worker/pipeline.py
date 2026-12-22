"""Top-level content-sniffing recognition pipeline shared by HTTP and CLI."""

from __future__ import annotations

import hashlib
import importlib.util
import time
from typing import Any

from .constants import (
    PARSER_ID,
    PARSER_VERSION,
    SCHEMA_VERSION,
)
from .deps import optional_dependency_status
from .errors import ParseInputError, UnsupportedInputError, WorkerError
from .model import FloorOutcome
from .pdf import recognize_pdf
from .preprocess import decode_raster, preprocess_image
from .raster import analyze_raster
from .schema import build_parser_output, geometry_hash
from .sniff import SniffResult, sniff_bytes
from .svg import parse_svg
from .vector_common import build_vector_outcome


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _num(value: float) -> int | float:
    value = float(value)
    if abs(value - round(value)) < 1e-9:
        return int(round(value))
    return round(value, 4)


def _top_source_kind(sniff: SniffResult, outcomes: list[FloorOutcome], pages: list[dict[str, Any]]) -> str:
    if sniff.family == "raster":
        return outcomes[0].source_kind if outcomes else "unknown"
    if sniff.family == "svg":
        return "vector"
    if sniff.family == "pdf":
        used_vector = [bool(page.get("usedVector")) for page in pages]
        if used_vector and all(used_vector):
            return "vector"
        if any(used_vector):
            return "unknown"
        kinds = [outcome.source_kind for outcome in outcomes]
        if kinds and all(kind == "scan" for kind in kinds):
            return "scan"
        return "raster"
    return "unknown"


def _stage_summary(outcome: FloorOutcome) -> dict[str, Any]:
    diag = outcome.diagnostics
    return {
        "floorId": outcome.floor.get("id"),
        "status": outcome.status,
        "overallConfidence": outcome.floor.get("recognition", {}).get("overallConfidence"),
        "wallCount": diag.get("wallCount"),
        "spaceCount": diag.get("spaceCount"),
        "elevatorCandidateCount": len(diag.get("elevatorCandidates") or []),
        "stairCount": diag.get("stairCount", 0),
        "spaceMethod": diag.get("spaceMethod"),
        "failureTypes": outcome.failure_types,
    }


def _cad_failure(family: str) -> None:
    dependency = "ezdxf" if family == "dxf" else "ifcopenshell"
    if importlib.util.find_spec(dependency) is None:
        raise UnsupportedInputError(
            "OPTIONAL_DEPENDENCY_MISSING",
            f"{family.upper()} content was detected, but the optional '{dependency}' library is not installed. "
            f"Install requirements-optional.txt or convert the drawing to PDF/SVG.",
            details={"dependency": dependency, "feature": family, "installed": False},
        )
    raise UnsupportedInputError(
        "CAD_PARSER_NOT_IMPLEMENTED",
        f"{family.upper()} content was detected and '{dependency}' is installed, but direct {family.upper()} parsing "
        f"is not implemented in this worker build. Convert the drawing to PDF/SVG first.",
        details={"dependency": dependency, "feature": family, "installed": True, "implemented": False},
    )


def recognize_bytes(
    data: bytes,
    *,
    building_id: str,
    floor_id: str,
    floor_name: str = "",
    level: int = 1,
    source_name: str = "upload",
) -> dict[str, Any]:
    """Recognize one uploaded byte stream.

    Format dispatch is based only on `sniff_bytes`; `source_name` is copied to
    metadata and never used by recognition logic.
    """
    started = time.perf_counter()
    resolved_floor_name = floor_name or floor_id
    sniff = sniff_bytes(data)
    sha = _sha256(data)
    extra_diagnostics: dict[str, Any] = {}

    if sniff.family == "raster":
        try:
            image, exif_info = decode_raster(data)
        except Exception as error:  # noqa: BLE001
            raise ParseInputError(
                "RASTER_DECODE_FAILED",
                f"Raster bytes could not be decoded: {type(error).__name__}: {error}",
                details={"detectedFormat": sniff.format},
            ) from error
        try:
            preprocessed = preprocess_image(image, exif_info)
            outcome = analyze_raster(
                preprocessed.image,
                preprocessed,
                building_id=building_id,
                floor_id=floor_id,
                floor_name=resolved_floor_name,
                level=level,
                file_name=source_name,
            )
        except WorkerError:
            raise
        except Exception as error:  # noqa: BLE001
            raise ParseInputError(
                "RASTER_RECOGNITION_FAILED",
                f"Raster recognition failed: {type(error).__name__}: {error}",
                details={"detectedFormat": sniff.format},
            ) from error
        outcomes = [outcome]
        pages = [
            {
                "page": 1,
                "usedVector": False,
                "width": _num(outcome.width),
                "height": _num(outcome.height),
                "status": outcome.status,
            }
        ]
    elif sniff.family == "svg":
        try:
            scene = parse_svg(data)
            outcome = build_vector_outcome(
                scene,
                building_id=building_id,
                floor_id=floor_id,
                floor_name=resolved_floor_name,
                level=level,
                file_name=source_name,
                format_label="svg",
            )
        except WorkerError:
            raise
        except Exception as error:  # noqa: BLE001
            raise ParseInputError(
                "SVG_RECOGNITION_FAILED",
                f"SVG recognition failed: {type(error).__name__}: {error}",
                details={"detectedFormat": sniff.format},
            ) from error
        outcomes = [outcome]
        pages = [
            {
                "page": 1,
                "usedVector": True,
                "width": _num(outcome.width),
                "height": _num(outcome.height),
                "status": outcome.status,
            }
        ]
    elif sniff.family == "pdf":
        try:
            outcomes, pdf_diag = recognize_pdf(
                data,
                building_id=building_id,
                floor_id=floor_id,
                floor_name=resolved_floor_name,
                level=level,
                file_name=source_name,
            )
        except WorkerError:
            raise
        except Exception as error:  # noqa: BLE001
            raise ParseInputError(
                "PDF_RECOGNITION_FAILED",
                f"PDF recognition failed: {type(error).__name__}: {error}",
                details={"detectedFormat": sniff.format},
            ) from error
        pages = pdf_diag.get("pages", [])
        extra_diagnostics.update(pdf_diag)
    elif sniff.family in {"dxf", "ifc"}:
        _cad_failure(sniff.family)
        raise AssertionError("unreachable")  # pragma: no cover
    else:
        raise UnsupportedInputError(
            "UNSUPPORTED_CONTENT",
            "The uploaded content is not a supported PNG/JPEG/WebP/BMP/TIFF, PDF, SVG, DXF or IFC file "
            "(content sniffing did not find a supported signature).",
            details={"detectedFormat": sniff.format, "formatDetail": sniff.detail},
        )

    if not outcomes:
        raise ParseInputError("NO_FLOORS_PRODUCED", "The source produced no floor drafts.")

    source = {
        "fileName": source_name or "upload",
        "mimeType": sniff.mime,
        "sha256": sha,
        "widthPx": _num(outcomes[0].width),
        "heightPx": _num(outcomes[0].height),
        "kind": _top_source_kind(sniff, outcomes, pages),
        "targetBuildingId": building_id,
        "targetFloorId": floor_id,
        "detectedFormat": sniff.format,
        "byteSize": len(data),
    }
    parser = {"id": PARSER_ID, "version": PARSER_VERSION}
    floor_diags = [outcome.diagnostics for outcome in outcomes]

    if not extra_diagnostics:
        extra_diagnostics["pageCount"] = len(outcomes)
    extra_diagnostics["pages"] = pages

    diagnostics: dict[str, Any] = {
        "detectedFormat": sniff.format,
        "mimeType": sniff.mime,
        "formatDetail": sniff.detail,
        "byteSize": len(data),
        "inputSha256": sha,
        "parserFamily": sniff.family,
        "floorCount": len(outcomes),
        "scaleConfirmed": False,
        "stages": [_stage_summary(outcome) for outcome in outcomes],
        "floors": floor_diags,
        "preprocessing": floor_diags[0].get("preprocessing") if floor_diags else None,
        "processTimeMs": round((time.perf_counter() - started) * 1000.0, 1),
        "durationSeconds": round(time.perf_counter() - started, 3),
        "limitations": [
            "This is an automatic recognition draft, not a survey/CAD-grade reconstruction.",
            "Metric values are display defaults unless a reliable scale is confirmed (scaleKnown=false).",
            "Floor registration/alignment is not inferred without a shared reference; alignment.status=needs_confirmation.",
            "Raster walls, rooms and lift/stair candidates are heuristic and require human review.",
        ],
        **extra_diagnostics,
    }
    output = build_parser_output(source=source, outcomes=outcomes, diagnostics=diagnostics, parser=parser)
    output["diagnostics"]["reproducibility"] = {
        "geometryHash": output["diagnostics"]["geometryHash"],
        "algorithm": "sha256(canonical JSON of floorDrafts with coordinateSystem.source.fileName removed)",
        "deterministic": True,
        "hashExcludes": ["coordinateSystem.source.fileName", "timing fields"],
    }
    return output


def error_output(
    error: WorkerError,
    *,
    data: bytes = b"",
    source_name: str = "",
    building_id: str = "",
    floor_id: str = "",
    started: float | None = None,
) -> dict[str, Any]:
    """Build the documented clean JSON error envelope (HTTP 415/422)."""
    sniff = sniff_bytes(data) if data else SniffResult("unknown", "application/octet-stream", "unknown", "no bytes")
    failure_type = error.failure_type if error.failure_type in {"unsupported", "recognition_failed"} else "recognition_failed"
    status = "unsupported" if failure_type == "unsupported" else "recognition_failed"
    warning_code = "UNSUPPORTED_OBJECT" if status == "unsupported" else "PARSER_FALLBACK_MANUAL"
    source: dict[str, Any] = {
        "fileName": source_name or "upload",
        "mimeType": sniff.mime,
        "sha256": _sha256(data) if data else "",
        "widthPx": 0,
        "heightPx": 0,
        "kind": "unknown",
        "targetBuildingId": building_id,
        "targetFloorId": floor_id,
        "detectedFormat": sniff.format,
        "byteSize": len(data),
    }
    process_ms = round((time.perf_counter() - started) * 1000.0, 1) if started is not None else 0.0
    message = error.message
    body = {
        "schemaVersion": SCHEMA_VERSION,
        "parser": {"id": PARSER_ID, "version": PARSER_VERSION},
        "source": source,
        "status": status,
        "failureType": failure_type,
        "failureTypes": [failure_type],
        "warnings": [
            {
                "code": warning_code,
                "message": message,
                "severity": "error",
                "confidence": 0.0,
            }
        ],
        "floorDrafts": [],
        "error": {"code": error.code, "message": message, "details": error.details},
        "diagnostics": {
            "detectedFormat": sniff.format,
            "mimeType": sniff.mime,
            "formatDetail": sniff.detail,
            "byteSize": len(data),
            "inputSha256": source["sha256"],
            "processTimeMs": process_ms,
            "failureType": failure_type,
            "error": {"code": error.code, "message": message, "details": error.details},
            "optionalDependencies": optional_dependency_status(),
            "cleanErrorEnvelope": True,
        },
    }
    return body


def recognize_file(
    path: str,
    *,
    building_id: str = "12",
    floor_id: str = "1F",
    floor_name: str = "",
    level: int = 1,
) -> dict[str, Any]:
    """CLI helper: read a file's bytes and run the same generic pipeline."""
    from pathlib import Path

    file_path = Path(path)
    data = file_path.read_bytes()
    return recognize_bytes(
        data,
        building_id=building_id,
        floor_id=floor_id,
        floor_name=floor_name,
        level=level,
        source_name=file_path.name,
    )
