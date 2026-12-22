"""Shared vector scene model and builder for SVG and vector PDF input.

SVG/PDF parsers produce a flat scene of polygons/lines/texts.  This module
turns that scene into the same TwinFloor-style draft as the raster pipeline,
with vector provenance and explicit review warnings.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Any, Iterable

import numpy as np

from .constants import PARSER_ID, PARSER_VERSION
from .model import FloorOutcome
from .schema import (
    alignment_needs_confirmation,
    coordinate_system,
    finalize_floor,
    make_warning,
    provenance,
    space_kind_from_text,
)


@dataclass
class VectorShape:
    points: list[tuple[float, float]]
    closed: bool = True
    fill: tuple[int, int, int] | None = None
    stroke: tuple[int, int, int] | None = None
    stroke_width: float = 0.0
    curved: bool = False
    element: str = ""


@dataclass
class VectorText:
    text: str
    center: tuple[float, float]
    bbox: tuple[float, float, float, float]
    size: float = 12.0
    score: float = 0.95


@dataclass
class VectorScene:
    width: float
    height: float
    shapes: list[VectorShape] = field(default_factory=list)
    texts: list[VectorText] = field(default_factory=list)
    stats: dict[str, Any] = field(default_factory=dict)
    unsupported: list[str] = field(default_factory=list)
    curve_approximated: bool = False
    warnings: list[dict[str, Any]] = field(default_factory=list)


def _luminance(color: tuple[int, int, int] | None) -> float:
    if color is None:
        return 0.0
    r, g, b = color
    return 0.299 * r + 0.587 * g + 0.114 * b


def polygon_area(points: Iterable[tuple[float, float]]) -> float:
    pts = list(points)
    if len(pts) < 3:
        return 0.0
    total = 0.0
    for index in range(len(pts)):
        x1, y1 = pts[index]
        x2, y2 = pts[(index + 1) % len(pts)]
        total += x1 * y2 - x2 * y1
    return abs(total) / 2.0


def polygon_centroid(points: Iterable[tuple[float, float]]) -> tuple[float, float]:
    pts = list(points)
    if not pts:
        return (0.0, 0.0)
    if len(pts) < 3:
        return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
    twice_area = 0.0
    cx = cy = 0.0
    for index in range(len(pts)):
        x1, y1 = pts[index]
        x2, y2 = pts[(index + 1) % len(pts)]
        cross = x1 * y2 - x2 * y1
        twice_area += cross
        cx += (x1 + x2) * cross
        cy += (y1 + y2) * cross
    if abs(twice_area) < 1e-9:
        return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
    return (cx / (3.0 * twice_area), cy / (3.0 * twice_area))


def point_in_polygon(point: tuple[float, float], polygon: list[tuple[float, float]], tolerance: float = 1e-6) -> bool:
    x, y = point
    inside = False
    count = len(polygon)
    for index in range(count):
        x1, y1 = polygon[index]
        x2, y2 = polygon[(index + 1) % count]
        # Boundary counts as inside.
        if _point_segment_distance(x, y, x1, y1, x2, y2) <= tolerance:
            return True
        if (y1 > y) != (y2 > y):
            x_intersect = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            if x < x_intersect:
                inside = not inside
    return inside


def _point_segment_distance(px: float, py: float, x1: float, y1: float, x2: float, y2: float) -> float:
    dx, dy = x2 - x1, y2 - y1
    length_sq = dx * dx + dy * dy
    if length_sq < 1e-12:
        return math.hypot(px - x1, py - y1)
    t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / length_sq))
    return math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))


def _bbox(points: Iterable[tuple[float, float]]) -> tuple[float, float, float, float]:
    pts = list(points)
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return min(xs), min(ys), max(xs), max(ys)


def _source_box(bbox: tuple[float, float, float, float], width: float, height: float) -> dict[str, float]:
    x0, y0, x1, y1 = bbox
    return {
        "u0": round(max(0.0, min(1.0, x0 / width)), 6),
        "v0": round(max(0.0, min(1.0, y0 / height)), 6),
        "u1": round(max(0.0, min(1.0, x1 / width)), 6),
        "v1": round(max(0.0, min(1.0, y1 / height)), 6),
    }


def _point2(x: float, y: float, width: float, height: float) -> dict[str, float]:
    return {
        "u": round(max(0.0, min(1.0, x / width)), 6),
        "v": round(max(0.0, min(1.0, y / height)), 6),
    }


def _remap_scale(points: list[tuple[float, float]], factor_x: float, factor_y: float) -> list[tuple[float, float]]:
    return [(x * factor_x, y * factor_y) for x, y in points]


def _merge_segments(segments: list[tuple[tuple[float, float], tuple[float, float]]], width: float, height: float) -> list[tuple[tuple[float, float], tuple[float, float]]]:
    """Merge collinear overlapping/touching wall segments.

    Simplistic but deterministic: group by 0.5-degree direction and signed
    perpendicular offset, then merge intervals along the line.  Non-axis-aware
    rotated shapes are preserved to within the grouping tolerance.
    """
    if not segments:
        return []
    rho_tolerance = max(0.75, 0.0015 * max(width, height))
    gap_tolerance = max(0.75, 0.0015 * max(width, height))
    groups: dict[tuple[float, float], dict[str, Any]] = {}
    for p1, p2 in segments:
        dx, dy = p2[0] - p1[0], p2[1] - p1[1]
        length = math.hypot(dx, dy)
        if length < 1e-6:
            continue
        if dx < 0 or (abs(dx) < 1e-12 and dy < 0):
            p1, p2 = p2, p1
            dx, dy = -dx, -dy
        angle = math.degrees(math.atan2(dy, dx)) % 180.0
        theta = math.radians(angle)
        ux, uy = math.cos(theta), math.sin(theta)
        nx, ny = -uy, ux
        rho = nx * p1[0] + ny * p1[1]
        key = (round(angle / 0.5) * 0.5, round(rho / rho_tolerance))
        entry = groups.setdefault(key, {"angle": angle, "rho_sum": 0.0, "rho_count": 0, "intervals": []})
        entry["rho_sum"] += rho
        entry["rho_count"] += 1
        t1 = ux * p1[0] + uy * p1[1]
        t2 = ux * p2[0] + uy * p2[1]
        entry["intervals"].append((min(t1, t2), max(t1, t2)))
    merged: list[tuple[tuple[float, float], tuple[float, float]]] = []
    for entry in groups.values():
        angle = entry["angle"]
        theta = math.radians(angle)
        ux, uy = math.cos(theta), math.sin(theta)
        nx, ny = -uy, ux
        rho = entry["rho_sum"] / max(1, entry["rho_count"])
        intervals = sorted(entry["intervals"])
        current_start, current_end = intervals[0]
        for start, end in intervals[1:]:
            if start <= current_end + gap_tolerance:
                current_end = max(current_end, end)
            else:
                merged.append(
                    (
                        (ux * current_start + nx * rho, uy * current_start + ny * rho),
                        (ux * current_end + nx * rho, uy * current_end + ny * rho),
                    )
                )
                current_start, current_end = start, end
        merged.append(
            (
                (ux * current_start + nx * rho, uy * current_start + ny * rho),
                (ux * current_end + nx * rho, uy * current_end + ny * rho),
            )
        )
    merged.sort(key=lambda seg: (round(min(seg[0][1], seg[1][1]), 3), round(min(seg[0][0], seg[1][0]), 3), round(seg[0][0], 3), round(seg[0][1], 3)))
    return merged


def _is_exterior(segment: tuple[tuple[float, float], tuple[float, float]], footprint: list[tuple[float, float]] | None, tolerance: float) -> bool:
    if not footprint:
        return False
    for point in segment:
        near = False
        for index in range(len(footprint)):
            x1, y1 = footprint[index]
            x2, y2 = footprint[(index + 1) % len(footprint)]
            if _point_segment_distance(point[0], point[1], x1, y1, x2, y2) <= tolerance:
                near = True
                break
        if not near:
            return False
    return True


def _elevator_kind(text: str) -> str:
    if re.search(r"货|FREIGHT|SERVICE", text, re.I):
        return "freight"
    if re.search(r"消防|FIRE", text, re.I):
        return "fire"
    if re.search(r"无障碍|ACCESS", text, re.I):
        return "accessible"
    if re.search(r"客|PASSENGER|梯门|ELEVATOR|LIFT|ELEV\b", text, re.I):
        return "passenger"
    return "unknown"


def build_vector_outcome(
    scene: VectorScene,
    *,
    building_id: str,
    floor_id: str,
    floor_name: str,
    level: int,
    file_name: str,
    page: int | None = None,
    format_label: str = "vector",
    extra_warnings: list[dict[str, Any]] | None = None,
) -> FloorOutcome:
    from .raster import is_dimension_label, is_elevator_text, is_floor_label, label_kind

    width, height = float(scene.width), float(scene.height)
    canvas_area = max(1.0, width * height)
    shapes = scene.shapes
    texts = scene.texts
    stats = dict(scene.stats)
    warnings: list[dict[str, Any]] = []
    diagnostics: dict[str, Any] = {"format": format_label}

    # --- light filled polygons: footprint + spaces -------------------------
    light_candidates: list[dict[str, Any]] = []
    for shape_index, shape in enumerate(shapes):
        if not shape.closed or shape.fill is None:
            continue
        if _luminance(shape.fill) < 150.0:
            continue
        pts = shape.points
        area = polygon_area(pts)
        if area / canvas_area > 0.9:
            continue  # paper/background rectangle
        if area / canvas_area < 0.002:
            continue
        light_candidates.append(
            {
                "shapeIndex": shape_index,
                "points": pts,
                "area": area,
                "bbox": _bbox(pts),
                "stroke": shape.stroke,
                "fill": shape.fill,
                "element": shape.element,
            }
        )
    light_candidates.sort(key=lambda item: -item["area"])

    footprint_candidate: dict[str, Any] | None = None
    for index, candidate in enumerate(light_candidates):
        contained = 0
        for other_index, other in enumerate(light_candidates):
            if index == other_index or other["area"] >= candidate["area"]:
                continue
            centroid = polygon_centroid(other["points"])
            if point_in_polygon(centroid, candidate["points"]):
                contained += 1
        candidate["contained"] = contained
        if footprint_candidate is None and contained >= 2:
            footprint_candidate = candidate
    if footprint_candidate is None and light_candidates:
        # Fall back to the largest labelled light polygon when there is no
        # obvious outer envelope (e.g. a single room drawing).
        labelled = [item for item in light_candidates if any(point_in_polygon(t.center, item["points"]) for t in texts)]
        if labelled:
            largest = max(labelled, key=lambda item: item["area"])
            if largest["area"] / canvas_area >= 0.25:
                footprint_candidate = largest
                footprint_candidate.setdefault("contained", 0)
    space_candidates = [item for item in light_candidates if item is not footprint_candidate]

    # Assign each non-elevator text to the smallest containing light polygon.
    label_polygon: dict[int, dict[str, Any]] = {}
    for text_index, text in enumerate(texts):
        if is_elevator_text(text.text) or is_floor_label(text.text) or is_dimension_label(text.text):
            continue
        best: dict[str, Any] | None = None
        for candidate in light_candidates:
            if point_in_polygon(text.center, candidate["points"]):
                if best is None or candidate["area"] < best["area"]:
                    best = candidate
        if best is not None:
            label_polygon[text_index] = best

    spaces: list[dict[str, Any]] = []
    space_items = sorted(space_candidates, key=lambda item: (round(item["bbox"][1], 3), round(item["bbox"][0], 3), -item["area"]))
    for item in space_items:
        assigned = [texts[index].text for index, candidate in label_polygon.items() if candidate is item]
        label = " / ".join(assigned) if assigned else None
        kind = space_kind_from_text(label or "")
        spaces.append(
            {
                "id": f"space-{len(spaces) + 1}",
                "kind": kind,
                "label": label,
                "polygon": [_point2(x, y, width, height) for x, y in item["points"]],
                "confidence": 0.9 if label else 0.65,
                "sourceBounds": _source_box(item["bbox"], width, height),
                "_points": item["points"],
                "_area": item["area"],
                "_shapeIndex": item["shapeIndex"],
            }
        )

    footprint_polygon_px = footprint_candidate["points"] if footprint_candidate else None
    footprint = None
    if footprint_candidate is not None:
        footprint = {
            "polygon": [_point2(x, y, width, height) for x, y in footprint_candidate["points"]],
            "confidence": 0.9,
            "source": "vector",
        }

    # --- walls from strokes (and thin dark fills) --------------------------
    wall_segments: list[tuple[tuple[float, float], tuple[float, float]]] = []
    for shape in shapes:
        pts = shape.points
        if shape.stroke is not None and shape.stroke_width > 0 and _luminance(shape.stroke) < 170.0:
            if shape.closed and len(pts) >= 3:
                for index in range(len(pts)):
                    wall_segments.append((pts[index], pts[(index + 1) % len(pts)]))
            else:
                for index in range(len(pts) - 1):
                    wall_segments.append((pts[index], pts[index + 1]))
        if shape.closed and shape.fill is not None and _luminance(shape.fill) < 120.0 and len(pts) >= 3:
            area = polygon_area(pts)
            if 0.0002 * canvas_area <= area <= 0.02 * canvas_area:
                x0, y0, x1, y1 = _bbox(pts)
                w, h = x1 - x0, y1 - y0
                # Thin filled bars are often wall poche; lift doors are near-square.
                if min(w, h) > 0 and max(w, h) / max(1e-9, min(w, h)) >= 4.0:
                    if w >= h:
                        cy = (y0 + y1) / 2.0
                        wall_segments.append(((x0, cy), (x1, cy)))
                    else:
                        cx = (x0 + x1) / 2.0
                        wall_segments.append(((cx, y0), (cx, y1)))
    merged_walls = _merge_segments(wall_segments, width, height)
    tolerance = max(0.5, 0.002 * max(width, height))
    walls: list[dict[str, Any]] = []
    for p1, p2 in merged_walls:
        kind = "exterior" if _is_exterior((p1, p2), footprint_polygon_px, tolerance) else "interior"
        walls.append(
            {
                "id": f"wall-{len(walls) + 1}",
                "kind": kind,
                "points": [_point2(p1[0], p1[1], width, height), _point2(p2[0], p2[1], width, height)],
                "thicknessMeters": 0.18,
                "heightMeters": 3.0,
                "source": "vector",
                "confidence": 0.88,
                "sourceBounds": _source_box((min(p1[0], p2[0]), min(p1[1], p2[1]), max(p1[0], p2[0]), max(p1[1], p2[1])), width, height),
            }
        )

    # --- elevator candidates: dark door symbols + elevator text -----------
    elevator_texts = [(index, text) for index, text in enumerate(texts) if is_elevator_text(text.text)]
    dark_shapes: list[dict[str, Any]] = []
    for shape_index, shape in enumerate(shapes):
        if not shape.closed or shape.fill is None or _luminance(shape.fill) >= 120.0:
            continue
        pts = shape.points
        area = polygon_area(pts)
        if not (0.0008 * canvas_area <= area <= 0.10 * canvas_area):
            continue
        x0, y0, x1, y1 = _bbox(pts)
        bw, bh = x1 - x0, y1 - y0
        if bw <= 0 or bh <= 0:
            continue
        aspect = bw / bh
        if aspect < 0.3 or aspect > 3.0:
            continue
        dark_shapes.append({"shapeIndex": shape_index, "points": pts, "bbox": (x0, y0, x1, y1), "center": ((x0 + x1) / 2.0, (y0 + y1) / 2.0), "area": area, "fill": shape.fill})
    dark_shapes.sort(key=lambda item: -item["area"])

    shafts: list[dict[str, Any]] = []
    doors: list[dict[str, Any]] = []
    elevators: list[dict[str, Any]] = []
    elevator_diagnostics: list[dict[str, Any]] = []
    used_dark: set[int] = set()
    match_threshold = 0.25 * max(width, height)
    pairs: list[tuple[float, int, int]] = []
    for text_index, text in elevator_texts:
        for dark_index, dark in enumerate(dark_shapes):
            distance = math.hypot(text.center[0] - dark["center"][0], text.center[1] - dark["center"][1])
            pairs.append((distance, text_index, dark_index))
    pairs.sort(key=lambda item: item[0])
    text_to_dark: dict[int, int] = {}
    dark_to_text: dict[int, int] = {}
    for distance, text_index, dark_index in pairs:
        if distance > match_threshold:
            continue
        if text_index in text_to_dark or dark_index in dark_to_text:
            continue
        text_to_dark[text_index] = dark_index
        dark_to_text[dark_index] = text_index
    for text_index, text in elevator_texts:
        dark_index = text_to_dark.get(text_index)
        label_text = text.text
        confidence = 0.84
        diagnostic_type = "vector_dark_symbol"
        if dark_index is not None:
            dark = dark_shapes[dark_index]
            used_dark.add(dark_index)
            polygon_px = dark["points"]
            bbox = dark["bbox"]
            center_px = dark["center"]
        else:
            x0, y0, x1, y1 = text.bbox
            pad_x, pad_y = max(2.0, 0.12 * (x1 - x0)), max(2.0, 0.12 * (y1 - y0))
            bbox = (x0 - pad_x, y0 - pad_y, x1 + pad_x, y1 + pad_y)
            polygon_px = [(bbox[0], bbox[1]), (bbox[2], bbox[1]), (bbox[2], bbox[3]), (bbox[0], bbox[3])]
            center_px = text.center
            confidence = 0.4
            diagnostic_type = "label_only"
            warnings.append(
                make_warning(
                    "ELEVATOR_LABEL_UNREADABLE",
                    "An elevator/lift label was read but no matching door/shaft geometry was found; a low-confidence label-position candidate was created.",
                    "warn",
                    confidence,
                )
            )
        kind = _elevator_kind(label_text)
        shaft_id = f"shaft-{len(shafts) + 1}"
        door_id = f"door-{len(doors) + 1}"
        elevator_id = f"elev-{len(elevators) + 1}"
        shafts.append(
            {
                "id": shaft_id,
                "label": label_text,
                "kind": kind,
                "polygon": [_point2(x, y, width, height) for x, y in polygon_px],
                "confidence": confidence,
                "sourceBounds": _source_box(bbox, width, height),
            }
        )
        doors.append(
            {
                "id": door_id,
                "kind": "elevator",
                "label": label_text,
                "center": _point2(center_px[0], center_px[1], width, height),
                "shaftId": shaft_id,
                "confidence": confidence,
                "sourceBounds": _source_box(bbox, width, height),
            }
        )
        elevators.append(
            {
                "id": elevator_id,
                "label": label_text,
                "shaftId": shaft_id,
                "kind": kind,
                "doorIds": [door_id],
                "center": _point2(center_px[0], center_px[1], width, height),
                "confidence": confidence,
            }
        )
        elevator_diagnostics.append(
            {
                "id": elevator_id,
                "type": diagnostic_type,
                "label": label_text,
                "labelScore": round(float(text.score), 3),
                "confidence": confidence,
                "centerPx": [round(center_px[0], 3), round(center_px[1], 3)],
            }
        )

    # --- staircases: only with stair OCR text and a matching stair space ----
    stair_texts = [text for text in texts if is_stair_text_placeholder(text.text)]
    staircases: list[dict[str, Any]] = []
    stair_diagnostics: list[dict[str, Any]] = []
    class_placeholder = None  # noqa: F841 (keeps module imports explicit)
    for text in stair_texts:
        matched = None
        for space in spaces:
            label = space.get("label") or ""
            if not is_stair_text_placeholder(label) and space.get("kind") != "stairwell":
                continue
            pts_px = space.get("_points", [])
            if pts_px and point_in_polygon(text.center, pts_px):
                matched = space
                break
        if matched is None:
            stair_diagnostics.append({"label": text.text, "method": "none", "confidence": 0.0})
            warnings.append(
                make_warning(
                    "STAIR_CANDIDATE_UNCONFIRMED",
                    "Stair text was recognized but no matching stair space polygon was found; no staircase candidate was created.",
                    "warn",
                    0.2,
                    source="stair_candidate",
                )
            )
            continue
        confidence = 0.82
        staircases.append(
            {
                "id": f"stair-{len(staircases) + 1}",
                "label": text.text,
                "polygon": matched["polygon"],
                "direction": "unknown",
                "confidence": confidence,
            }
        )
        stair_diagnostics.append({"label": text.text, "method": "ocr_stair_text+space_polygon", "confidence": confidence, "spaceId": matched["id"]})
        warnings.append(
            make_warning(
                "STAIR_CANDIDATE_UNCONFIRMED",
                "A staircase candidate was inferred from stair text and an enclosed space; step direction and completeness are unverified.",
                "warn",
                confidence,
                source="stair_candidate",
            )
        )

    # --- labels ------------------------------------------------------------
    labels: list[dict[str, Any]] = []
    for index, text in enumerate(texts):
        labels.append(
            {
                "id": f"label-{index + 1}",
                "text": text.text,
                "kind": label_kind(text.text),
                "center": _point2(text.center[0], text.center[1], width, height),
                "bbox": _source_box(text.bbox, width, height),
                "confidence": round(float(text.score), 4),
            }
        )

    if scene.curve_approximated:
        warnings.append(
            make_warning(
                "CURVE_APPROXIMATED",
                "Curved vector segments were flattened into polylines for the draft geometry.",
                "info",
                0.8,
            )
        )

    # --- warnings ----------------------------------------------------------
    warnings.insert(
        0,
        make_warning(
            "NO_SCALE",
            "No reliable physical scale was established for this vector source; metric values are display defaults and scaleKnown=false.",
            "warn",
            0.3,
        ),
    )
    if not spaces:
        warnings.append(make_warning("ROOM_UNRESOLVED", "No enclosed room spaces were resolved from the vector fills.", "warn", 0.3))
    if not texts:
        warnings.append(make_warning("TEXT_UNREADABLE", "No text labels were found in the vector source; room semantics are unavailable.", "warn", 0.2))
    if not elevators:
        warnings.append(
            make_warning(
                "PARSER_FALLBACK_MANUAL",
                "No elevator/lift-door candidates were found; mark points manually or provide a drawing with lift symbols.",
                "warn",
                0.3,
            )
        )
    if scene.unsupported:
        warnings.append(
            make_warning(
                "UNSUPPORTED_OBJECT",
                "Some vector primitives were not supported and were skipped: " + ", ".join(sorted(set(scene.unsupported))[:8]),
                "info",
                0.7,
            )
        )
    warnings.extend(extra_warnings or [])
    warnings.extend(scene.warnings)
    warnings.append(
        make_warning(
            "PARSER_FALLBACK_MANUAL",
            "This is an automatic vector draft; geometry, room semantics and lift devices require review and cannot be published directly.",
            "info",
            0.5,
        )
    )

    # --- confidence / status / failure classification ----------------------
    score = 0.55
    if walls:
        score += 0.15
    if spaces:
        score += 0.17
    if elevators:
        score += 0.12
    if labels:
        score += 0.03
    if any(warning["code"] == "ROOM_UNRESOLVED" for warning in warnings):
        score -= 0.15
    score = round(max(0.05, min(0.95, score)), 3)

    if not walls and not spaces:
        status = "recognition_failed"
    elif not elevators:
        status = "points_missing"
    elif any(
        warning["code"]
        in {
            "ELEVATOR_CANDIDATE_UNCONFIRMED",
            "ELEVATOR_LABEL_UNREADABLE",
            "ROOM_UNRESOLVED",
            "STAIR_CANDIDATE_UNCONFIRMED",
            "LOW_RESOLUTION",
        }
        for warning in warnings
    ):
        status = "needs_review"
    elif not walls or footprint is None or score < 0.65:
        status = "needs_review"
    else:
        status = "ok"

    failure_types: list[str] = []
    if status == "recognition_failed":
        failure_types = ["recognition_failed", "structure_missing"]
    else:
        if not walls or footprint is None:
            failure_types.append("structure_missing")
        if not elevators:
            failure_types.extend(["points_missing", "elevator_candidate_missing"])
    failure_types.append("scale_unconfirmed")

    floor: dict[str, Any] = {
        "id": floor_id,
        "name": floor_name,
        "level": level,
        "coordinateSystem": coordinate_system(width, height, file_name, page=page),
        "provenance": provenance(
            "vector",
            "vector",
            "Vector source parsing (direct geometry)",
            f"Parsed directly from {format_label.upper()} vector primitives; geometry is source-exact but physical scale and floor registration were not inferred and require confirmation.",
        ),
        "alignment": alignment_needs_confirmation(
            "No reliable grid, control points or shared reference were provided; no floor registration/alignment transform was inferred."
        ),
        "footprint": footprint,
        "walls": walls,
        "spaces": [{key: value for key, value in space.items() if not key.startswith("_")} for space in spaces],
        "doors": doors,
        "shafts": shafts,
        "elevators": elevators,
        "staircases": staircases,
        "labels": labels,
    }
    finalize_floor(floor, warnings=warnings, overall_confidence=score, status=status, failure_types=failure_types)

    diagnostics.update(
        {
            "dimensions": [width, height],
            "sourceKind": "vector",
            "shapeCount": len(shapes),
            "textCount": len(texts),
            "lineShapeCount": sum(1 for shape in shapes if shape.stroke is not None and (shape.stroke_width or 0) > 0),
            "filledShapeCount": sum(1 for shape in shapes if shape.fill is not None),
            "wallCount": len(walls),
            "spaceCount": len(spaces),
            "stairCount": len(staircases),
            "elevatorCandidates": elevator_diagnostics,
            "stairLabels": [text.text for text in stair_texts],
            "stairCandidates": stair_diagnostics,
            "footprintFound": footprint is not None,
            "curveApproximated": scene.curve_approximated,
            "unsupportedElements": sorted(set(scene.unsupported)),
            "status": status,
            "overallConfidence": score,
            "scaleKnown": False,
            "vectorStats": stats,
            "preprocessing": {"steps": [], "note": "not applicable: direct vector primitive parsing"},
        }
    )
    return FloorOutcome(
        floor=floor,
        status=status,
        failure_types=failure_types,
        warnings=warnings,
        diagnostics=diagnostics,
        source_kind="vector",
        width=width,
        height=height,
        page=page,
    )


def is_stair_text_placeholder(text: str) -> bool:
    return bool(re.search(r"(STAIR|STAIRS|STAIRCASE|STAIRWELL|STEP|STEPS|楼梯|樓梯|扶梯|台阶|臺階)", text or "", re.I))
