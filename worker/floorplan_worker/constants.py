"""Shared constants and explicit status/failure semantics.

The worker keeps the frozen TwinFloor contract values and adds additive fields
(`failureType`, `failureTypes`, `diagnostics`, `provenance`, `registration`,
per-floor `status`).  Existing consumers may ignore the new fields.
"""

from __future__ import annotations

SCHEMA_VERSION = "0.1.0"
PARSER_ID = "rl-floorplan-worker"
PARSER_VERSION = "0.2.0"
SERVICE_ID = "rapidloop-floorplan-worker"
API_VERSION = "0.1.0"

#: ParseStatus values from spikes/shared/twin-contracts.ts.
VALID_STATUSES = ("ok", "needs_review", "points_missing", "recognition_failed", "unsupported")

#: Worst-first ordering used when aggregating multi-page results.
STATUS_SEVERITY = {
    "recognition_failed": 3,
    "unsupported": 3,
    "points_missing": 2,
    "needs_review": 1,
    "ok": 0,
}

#: Primary-failure priority (highest first).  `scale_unconfirmed` is the
#: lowest-priority caveat: it is reported for nearly every draft because no
#: reliable metric scale is recovered, but it does not by itself force a
#: non-ok status.
FAILURE_PRIORITY = (
    "unsupported",
    "recognition_failed",
    "structure_missing",
    "points_missing",
    "elevator_candidate_missing",
    "scale_unconfirmed",
)

FAILURE_SEMANTICS = {
    "unsupported": "The input is not a supported format, or a required optional parser dependency is absent. No draft is produced.",
    "recognition_failed": "The input was decoded but the recognizer could not extract usable structure. Treatment: manual entry or a better scan.",
    "structure_missing": "The draft exists but walls and/or a footprint could not be recovered. Review the structure before use.",
    "points_missing": "The draft has structure but no placement point/elevator candidates. The UI must ask for manual points.",
    "elevator_candidate_missing": "More specific form of points_missing: no elevator/shaft/door candidate was found.",
    "scale_unconfirmed": "No reliable scale/dimension chain was recovered; metric values are display defaults (scaleKnown=false).",
}

STATUS_SEMANTICS = {
    "ok": "Walls+spaces and points were recovered and no review-triggering warning (low resolution, unresolved rooms, unconfirmed lift candidate, unconfirmed stair) was raised. Geometry is still an automatically generated draft and must be reviewed before publishing.",
    "needs_review": "A draft exists with candidates, but at least one warning requires human review (unconfirmed lift/stair candidate, unresolved rooms, low resolution, weak confidence).",
    "points_missing": "A structural draft exists but no elevator/shaft/door point candidates were found. Manual points are required.",
    "recognition_failed": "No usable structure (walls+spaces) was recovered and/or the source could not be parsed.",
    "unsupported": "No recognition path exists for this content (unknown format or missing optional dependency).",
}

WARNING_SEVERITY_SEMANTICS = {
    "info": "Informational; does not require action by itself.",
    "warn": "Requires review or may make the draft less reliable.",
    "error": "The draft/result should not be used without re-processing.",
}

SUPPORTED_RASTER_FORMATS = ("png", "jpeg", "webp", "bmp", "tiff")
SUPPORTED_VECTOR_FORMATS = ("svg", "pdf")
OPTIONAL_CAD_FORMATS = ("dxf", "ifc")

# Preprocessing thresholds (documented in README).  Keeping these conservative
# is deliberate: clean authored fixtures should not be altered silently.
LOW_RES_MIN_SIDE_THRESHOLD = 600  # Phase 0 LOW_RESOLUTION warning threshold
LOW_RES_TARGET_MAX_SIDE = 1600
LOW_RES_MAX_UPSCALE = 2.5
CLAHE_CONTRAST_P99_MAX = 246
CLAHE_CONTRAST_RANGE_MAX = 215
CLAHE_CONTRAST_P1_MIN = 25
DENOISE_NOISE_THRESHOLD = 18.0
SKEW_MIN_SEGMENTS = 12
SKEW_MIN_RATIO = 0.55
SKEW_MIN_ABS_DEGREES = 1.0
SKEW_MAX_ABS_DEGREES = 15.0

MAX_UPLOAD_BYTES_DEFAULT = 64 * 1024 * 1024
