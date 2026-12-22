#!/usr/bin/env python3
"""Raster floor-plan recognition used by the RapideLoop Phase 4 worker.

Adapted from the Phase 0 content-only CV/OCR baseline
(`spikes/parser/parse_floorplan.py`).  The detector logic is intentionally
unchanged so the known golden behaviour remains comparable; the orchestration
now adds explicit preprocessing/mapping, Point2 output, staircase candidates,
provenance and failure classification.

Recognition never dispatches on file names or extensions.  Images arrive as
pixel arrays; OCR/model heuristics only see image content.
"""
from __future__ import annotations

import math
import re
import threading
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Any

import cv2
import numpy as np
from rapidocr_onnxruntime import RapidOCR
from skimage.filters import sobel
from skimage.segmentation import watershed

from .constants import PARSER_ID, PARSER_VERSION
from .preprocess import CoordinateMapper, PreprocessResult
from .schema import (
    DEFAULT_WALL_HEIGHT_METERS,
    DEFAULT_WALL_THICKNESS_METERS,
    coordinate_system,
    finalize_floor,
    make_warning,
    provenance,
    registration_unconfirmed,
    space_kind_from_text,
)

_OCR_ENGINE: RapidOCR | None = None
_OCR_LOCK = threading.Lock()
_PARSER_ID = PARSER_ID
_PARSER_VERSION = PARSER_VERSION


def get_ocr() -> RapidOCR:
    global _OCR_ENGINE
    if _OCR_ENGINE is None:
        with _OCR_LOCK:
            if _OCR_ENGINE is None:
                _OCR_ENGINE = RapidOCR()
    return _OCR_ENGINE


EXCLUDE_EXACT = {
    "WINDOW", "WINDOWS", "STREET", "FRONT", "AVENUE", "ROAD", "COURT", "PLACE",
    "DRIVE", "LANE", "NORTH", "SOUTH", "EAST", "WEST", "GRAND", "STAIR",
    "STAIRS", "SUPPORTING", "COLUMNS", "LIFT", "ELEVATOR", "SHAFT",
}
EXCLUDE_SUBSTR = [
    "示意", "固定样例", "非真实", "号楼", "5 M", "5M", "M (", "(示意)",
    "HADDOCK", "HOLDEN", "WACKER", "WABASH", "FRONT", "SOUTH", "NORTH",
    "EAST", "WEST", "COURT", "AVENUE", "STREET", "PLACE", "DRIVE",
    "SUPPORTING", "COLUMNS",
]
ELEVATOR_WORDS = ["ELEVATOR", "ELEVATORS", "LIFT", "LIFTS", "电梯", "梯门", "客梯", "货梯", "消防梯", "升降机"]


@dataclass
class OcrLabel:
    text: str
    score: float
    box: tuple[float, float, float, float]
    center: tuple[float, float]

    def as_dict(self) -> dict[str, Any]:
        return {"text": self.text, "score": round(self.score, 4), "box": [round(v, 2) for v in self.box], "center": [round(v, 2) for v in self.center]}


def is_scan_like(img: np.ndarray) -> bool:
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    colored = ((hsv[:, :, 1] > 15) & (hsv[:, :, 2] > 110) & (hsv[:, :, 2] < 252)).mean()
    return bool(colored < 0.04)


def detect_ocr(img: np.ndarray) -> list[OcrLabel]:
    """RapidOCR on the image; optionally upscale small inputs for better detection."""
    ocr = get_ocr()
    h, w = img.shape[:2]
    scale = 1.0
    src = img
    if max(h, w) < 1300:
        scale = min(2.0, 1600.0 / max(h, w))
        if scale > 1.05:
            src = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    with _OCR_LOCK:
        result, _ = ocr(src)
    labels: list[OcrLabel] = []
    for item in result or []:
        quad = item[0]
        xs = [float(p[0]) / scale for p in quad]
        ys = [float(p[1]) / scale for p in quad]
        box = (min(xs), min(ys), max(xs), max(ys))
        labels.append(OcrLabel(
            text=str(item[1]).strip(),
            score=float(item[2]),
            box=box,
            center=((box[0] + box[2]) / 2, (box[1] + box[3]) / 2),
        ))
    labels.sort(key=lambda item: (item.box[1], item.box[0]))
    return labels


def normalize_latin(text: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", text.upper())


def is_elevator_text(text: str, crop: bool = False) -> bool:
    raw = text.strip()
    if not raw:
        return False
    upper = raw.upper()
    if any(word in upper for word in ELEVATOR_WORDS):
        return True
    n = normalize_latin(raw)
    if not n:
        return False
    if "ELEV" in n or "LIFT" in n:
        return True
    # OCR of text crossed by an X often loses leading characters: KTOR, XTOR.
    if crop:
        for target in ("ELEVATOR", "LIFT"):
            if SequenceMatcher(None, n, target).ratio() >= 0.5:
                return True
    return False


def is_floor_label(text: str) -> bool:
    t = text.strip().upper()
    return bool(re.fullmatch(r"(?:B?\d{1,2}F|LEVEL\s*\d+|\d{1,2}\s*层|[一二三四五六七八九十]+层)", t))


def is_dimension_label(text: str) -> bool:
    return bool(re.search(r"\d", text) and re.search(r"(MM|CM|M|FT|IN|㎡|M²|M2|M\s*\(|英尺|米)", text.upper()))


def is_room_label(label: OcrLabel) -> bool:
    t = label.text.strip()
    u = t.upper()
    if label.score < 0.48 or len(t) <= 1:
        return False
    if u in EXCLUDE_EXACT:
        return False
    if any(s in u for s in EXCLUDE_SUBSTR):
        return False
    if is_elevator_text(t) or is_floor_label(t) or is_dimension_label(t):
        return False
    if re.fullmatch(r"[0-9\s.,:/()mM²-]+", t):
        return False
    compact = re.sub(r"\s+", "", t)
    digit_ratio = sum(ch.isdigit() for ch in compact) / max(1, len(compact))
    room_words = r"(ROOM|BED|HALL|OFFICE|KITCHEN|DINING|SITTING|STAIR|STORE|TREATY|DRESSING|LOBBY|CORRIDOR|LIBRARY|TOILET|BATH|室|厅|房|楼|间|店|铺)"
    if digit_ratio > 0.32 and not re.search(room_words, t, re.I):
        return False
    return True


def label_kind(text: str) -> str:
    if is_elevator_text(text):
        return "elevator"
    if is_floor_label(text):
        return "floor"
    if is_dimension_label(text):
        return "dimension"
    if re.search(r"(LEGEND|图例|NIVEAU|LEVEL\s*\d+)", text, re.I):
        return "legend"
    if re.search(r"(WINDOW|窗)", text, re.I):
        return "other"
    return "room"


def text_mask_for(labels: list[OcrLabel], shape: tuple[int, int], pad: int = 3) -> np.ndarray:
    mask = np.zeros(shape, np.uint8)
    for label in labels:
        x0, y0, x1, y1 = [int(round(v)) for v in label.box]
        cv2.rectangle(mask, (max(0, x0 - pad), max(0, y0 - pad)), (min(shape[1] - 1, x1 + pad), min(shape[0] - 1, y1 + pad)), 255, -1)
    return mask


def lsd_segments(gray: np.ndarray, min_length: float) -> list[dict[str, float]]:
    lsd = cv2.createLineSegmentDetector(cv2.LSD_REFINE_STD)
    lines, _, _, _ = lsd.detect(gray)
    out: list[dict[str, float]] = []
    if lines is None:
        return out
    for x1, y1, x2, y2 in lines.reshape(-1, 4):
        x1, y1, x2, y2 = float(x1), float(y1), float(x2), float(y2)
        length = math.hypot(x2 - x1, y2 - y1)
        if length < min_length:
            continue
        angle = math.degrees(math.atan2(y2 - y1, x2 - x1))
        if angle >= 90:
            angle -= 180
        if angle < -90:
            angle += 180
        out.append({"x1": x1, "y1": y1, "x2": x2, "y2": y2, "length": length, "angle": angle})
    return out


def group_room_labels(labels: list[OcrLabel]) -> list[dict[str, Any]]:
    """Group multi-line room names without joining side-by-side rooms."""
    n = len(labels)
    parent = list(range(n))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(i: int, j: int) -> None:
        a, b = find(i), find(j)
        if a != b:
            parent[b] = a

    for i, a in enumerate(labels):
        ax0, ay0, ax1, ay1 = a.box
        for j, b in enumerate(labels[i + 1:], i + 1):
            bx0, by0, bx1, by1 = b.box
            ha, hb = ay1 - ay0, by1 - by0
            h = (ha + hb) / 2
            overlap_x = max(0.0, min(ax1, bx1) - max(ax0, bx0))
            overlap_y = max(0.0, min(ay1, by1) - max(ay0, by0))
            gap_y = max(ay0, by0) - min(ay1, by1)
            gap_x = max(ax0, bx0) - min(ax1, bx1)
            if overlap_x >= 0.35 * min(ax1 - ax0, bx1 - bx0) and gap_y <= 0.85 * h:
                union(i, j)
            elif overlap_y >= 0.5 * min(ha, hb) and gap_x <= 0.45 * h:
                union(i, j)
    grouped: dict[int, list[OcrLabel]] = {}
    for i, item in enumerate(labels):
        grouped.setdefault(find(i), []).append(item)
    out: list[dict[str, Any]] = []
    for items in grouped.values():
        text = " ".join(item.text for item in items)
        score = sum(item.score for item in items) / len(items)
        x0 = min(item.box[0] for item in items)
        y0 = min(item.box[1] for item in items)
        x1 = max(item.box[2] for item in items)
        y1 = max(item.box[3] for item in items)
        cx = sum(item.center[0] for item in items) / len(items)
        cy = sum(item.center[1] for item in items) / len(items)
        out.append({"text": text, "score": score, "box": (x0, y0, x1, y1), "center": (int(cx), int(cy))})
    return out


def build_hull(gray: np.ndarray, text_mask: np.ndarray, min_dim: int) -> tuple[list[dict[str, float]], np.ndarray]:
    segments = lsd_segments(gray, max(15.0, 0.015 * min_dim))
    inside: list[dict[str, float]] = []
    points: list[list[float]] = []
    for seg in segments:
        mx, my = (seg["x1"] + seg["x2"]) / 2, (seg["y1"] + seg["y2"]) / 2
        h, w = gray.shape
        if 0 <= int(my) < h and 0 <= int(mx) < w and text_mask[int(my), int(mx)]:
            continue
        if seg["length"] < 0.02 * min_dim:
            continue
        inside.append(seg)
        points.append([seg["x1"], seg["y1"]])
        points.append([seg["x2"], seg["y2"]])
    hull_mask = np.zeros(gray.shape, np.uint8)
    if len(points) >= 3:
        hull = cv2.convexHull(np.asarray(points, dtype=np.float32)).astype(np.int32)
        cv2.fillPoly(hull_mask, [hull.reshape(-1, 2)], 255)
    return inside, hull_mask


def point_in_mask(mask: np.ndarray, x: float, y: float) -> bool:
    h, w = mask.shape
    return 0 <= int(y) < h and 0 <= int(x) < w and mask[int(y), int(x)] > 0


def detect_x_candidates(gray: np.ndarray) -> list[dict[str, Any]]:
    """Find rectangles with crossing diagonal X lines, a common elevator/shaft symbol."""
    min_dim = min(gray.shape[:2])
    segments = lsd_segments(gray, max(12.0, 0.014 * min_dim))
    diag: list[dict[str, Any]] = []
    for seg in segments:
        if not (10 < abs(seg["angle"]) < 75):
            continue
        theta = math.radians(seg["angle"] + 90)
        rho = ((seg["x1"] + seg["x2"]) / 2) * math.cos(theta) + ((seg["y1"] + seg["y2"]) / 2) * math.sin(theta)
        diag.append({**seg, "theta": theta, "rho": rho})
    groups: list[dict[str, Any]] = []
    for seg in diag:
        for group in groups:
            if abs(seg["angle"] - group["angle"]) < 2.5 and abs(seg["rho"] - group["rho"]) < 5:
                group["segs"].append(seg)
                break
        else:
            groups.append({"angle": seg["angle"], "rho": seg["rho"], "theta": seg["theta"], "segs": [seg]})
    for group in groups:
        pts = []
        for seg in group["segs"]:
            pts.extend([(seg["x1"], seg["y1"]), (seg["x2"], seg["y2"])])
        group["pts"] = pts
        group["xmin"] = min(p[0] for p in pts)
        group["xmax"] = max(p[0] for p in pts)
        group["ymin"] = min(p[1] for p in pts)
        group["ymax"] = max(p[1] for p in pts)
        group["length"] = math.hypot(group["xmax"] - group["xmin"], group["ymax"] - group["ymin"])
    groups = [g for g in groups if g["length"] > 25]
    candidates: list[dict[str, Any]] = []
    for i, a in enumerate(groups):
        for b in groups[i + 1:]:
            if a["angle"] * b["angle"] >= 0 or abs(abs(a["angle"]) - abs(b["angle"])) > 20:
                continue
            determinant = math.cos(a["theta"]) * math.sin(b["theta"]) - math.sin(a["theta"]) * math.cos(b["theta"])
            if abs(determinant) < 1e-4:
                continue
            x = (a["rho"] * math.sin(b["theta"]) - b["rho"] * math.sin(a["theta"])) / determinant
            y = (math.cos(a["theta"]) * b["rho"] - math.cos(b["theta"]) * a["rho"]) / determinant
            if not (a["xmin"] - 25 <= x <= a["xmax"] + 25 and b["xmin"] - 25 <= x <= b["xmax"] + 25):
                continue
            if not point_in_mask(np.full(gray.shape[:2], 255, np.uint8), x, y):
                continue
            x0, x1 = min(a["xmin"], b["xmin"]), max(a["xmax"], b["xmax"])
            y0, y1 = min(a["ymin"], b["ymin"]), max(a["ymax"], b["ymax"])
            w, h = x1 - x0, y1 - y0
            if w < 30 or h < 15 or w > 250 or h > 200:
                continue
            aspect = w / max(1.0, h)
            if aspect < 1.2 or aspect > 4.0:
                continue
            if abs(x - (x0 + x1) / 2) > w * 0.4 or abs(y - (y0 + y1) / 2) > h * 0.4:
                continue
            candidates.append({"type": "x_symbol", "box": (x0, y0, w, h), "center": (x, y), "segments": len(a["segs"]) + len(b["segs"])})
    candidates.sort(key=lambda c: -(c["box"][2] * c["box"][3]))
    deduped: list[dict[str, Any]] = []
    for cand in candidates:
        x0, y0, w, h = cand["box"]
        if any(not (x0 + w < d["box"][0] or x0 > d["box"][0] + d["box"][2] or y0 + h < d["box"][1] or y0 > d["box"][1] + d["box"][3]) for d in deduped):
            continue
        deduped.append(cand)
    return deduped


def detect_dark_door_candidates(gray: np.ndarray) -> list[dict[str, Any]]:
    """Find large dark filled rectangles (common rendered lift-door symbol)."""
    h, w = gray.shape[:2]
    mask = (gray < 92).astype(np.uint8) * 255
    n, comp, stats, cent = cv2.connectedComponentsWithStats(mask, 8)
    out: list[dict[str, Any]] = []
    for i in range(1, n):
        x, y, cw, ch, area = [int(v) for v in stats[i]]
        if area < h * w * 0.002 or area > h * w * 0.08:
            continue
        if cw < 0.03 * w or ch < 0.03 * h or cw > 0.25 * w or ch > 0.25 * h:
            continue
        aspect = cw / max(1, ch)
        if not (0.65 <= aspect <= 1.55):
            continue
        # avoid big solid walls/stair fills; these are near-square glyphs
        if area > cw * ch * 0.95 and area > h * w * 0.015:
            continue
        out.append({"type": "dark_symbol", "box": (x, y, cw, ch), "center": (float(cent[i][0]), float(cent[i][1]))})
    return out


def ocr_crop(engine: RapidOCR, image: np.ndarray, box: tuple[float, float, float, float], scale: int = 2) -> tuple[str, float]:
    x, y, w, h = box
    margin = max(3, int(0.08 * max(w, h)))
    x0 = max(0, int(x - margin))
    y0 = max(0, int(y - margin))
    x1 = min(image.shape[1], int(x + w + margin))
    y1 = min(image.shape[0], int(y + h + margin))
    if x1 <= x0 or y1 <= y0:
        return "", 0.0
    crop = image[y0:y1, x0:x1]
    if crop.size == 0:
        return "", 0.0
    crop = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    with _OCR_LOCK:
        result, _ = engine(crop)
    if not result:
        return "", 0.0
    best = max(result, key=lambda item: float(item[2]))
    return str(best[1]), float(best[2])


def detect_color_spaces(img: np.ndarray, groups: list[dict[str, Any]], hull_mask: np.ndarray) -> list[dict[str, Any]] | None:
    """Colored room fills produce cleaner polygons than watershed on many modern drawings."""
    if not groups:
        return None
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    h, w = img.shape[:2]
    colored = ((hsv[:, :, 1] >= 8) & (hsv[:, :, 2] > 130) & (hsv[:, :, 2] < 252)).astype(np.uint8) * 255
    colored = cv2.morphologyEx(colored, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, comp, stats, cent = cv2.connectedComponentsWithStats(colored, 8)
    if n <= 1:
        return None
    eligible: set[int] = set()
    for i in range(1, n):
        x, y, cw, ch, area = [int(v) for v in stats[i]]
        if area < 0.005 * h * w or area > 0.25 * h * w:
            continue
        if x <= 2 or y <= 2 or x + cw >= w - 2 or y + ch >= h - 2:
            continue
        if np.count_nonzero((comp == i) & (hull_mask == 0)) > area * 0.2:
            continue
        eligible.add(i)
    # Associate OCR room name groups with the color region under their bbox.
    assignments: dict[int, list[dict[str, Any]]] = {}
    for group in groups:
        if not group.get("insideHull"):
            continue
        x0, y0, x1, y1 = [int(round(v)) for v in group["box"]]
        x0, y0 = max(0, x0 - 6), max(0, y0 - 6)
        x1, y1 = min(w, x1 + 6), min(h, y1 + 6)
        vals, counts = np.unique(comp[y0:y1, x0:x1][(comp[y0:y1, x0:x1] > 0) & np.isin(comp[y0:y1, x0:x1], list(eligible))], return_counts=True) if eligible else ([], [])
        if len(vals) == 0:
            continue
        cid = int(vals[int(np.argmax(counts))])
        assignments.setdefault(cid, []).append(group)
    if len(assignments) < 3:
        return None
    spaces: list[dict[str, Any]] = []
    for cid, groups_for_component in assignments.items():
        region = (comp == cid).astype(np.uint8) * 255
        contours, _ = cv2.findContours(region, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not contours:
            continue
        contour = max(contours, key=cv2.contourArea)
        if cv2.contourArea(contour) < 0.004 * h * w:
            continue
        poly = contour_to_polygon(contour, eps=2.0)
        if len(poly) < 3:
            continue
        text = " / ".join(g["text"] for g in groups_for_component)
        kind = "room"
        if re.search(r"(CORRIDOR|HALL|LANDING|连廊|候梯厅|走廊|门厅|前厅)", text, re.I):
            kind = "corridor" if re.search(r"(CORRIDOR|连廊|走廊)", text, re.I) else "hall"
        elif re.search(r"(LOBBY|大堂)", text, re.I):
            kind = "lobby"
        elif re.search(r"(STAIR|STEPS|楼梯)", text, re.I):
            kind = "stairwell"
        x, y, cw, ch = [int(v) for v in stats[cid][:4]]
        spaces.append({
            "id": f"space-{len(spaces) + 1}",
            "kind": kind,
            "label": text,
            "polygon": normalize_points(poly, w, h),
            "confidence": 0.72,
            "sourceBounds": {
                "u0": round(x / w, 4), "v0": round(y / h, 4),
                "u1": round((x + cw) / w, 4), "v1": round((y + ch) / h, 4),
            },
        })
    return spaces if len(spaces) >= 3 else None


def detect_elevators(gray: np.ndarray, img: np.ndarray, labels: list[OcrLabel]) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Return shafts, doors, elevators, text warnings, and candidate diagnostics."""
    entity_labels: list[OcrLabel] = []
    for label in labels:
        if is_elevator_text(label.text):
            entity_labels.append(label)
    x_candidates = detect_x_candidates(gray)
    dark_candidates = detect_dark_door_candidates(gray)
    ocr_engine = get_ocr()
    for candidate in x_candidates:
        text, score = ocr_crop(ocr_engine, img, candidate["box"])
        candidate["ocr_text"] = text
        candidate["ocr_score"] = score
        if is_elevator_text(text, crop=True):
            entity_labels.append(OcrLabel(text=text, score=score, box=(candidate["box"][0], candidate["box"][1], candidate["box"][0] + candidate["box"][2], candidate["box"][1] + candidate["box"][3]), center=candidate["center"]))
    # Match labels to candidates one-to-one by center distance.
    candidates = x_candidates + dark_candidates
    pairs: list[tuple[float, int, int]] = []
    for li, label in enumerate(entity_labels):
        for ci, cand in enumerate(candidates):
            dist = math.hypot(label.center[0] - cand["center"][0], label.center[1] - cand["center"][1])
            pairs.append((dist, li, ci))
    pairs.sort()
    label_to_cand: dict[int, int] = {}
    cand_to_label: dict[int, OcrLabel] = {}
    for dist, li, ci in pairs:
        if li in label_to_cand or ci in cand_to_label:
            continue
        if dist > 0.22 * max(gray.shape):
            continue
        label_to_cand[li] = ci
        cand_to_label[ci] = entity_labels[li]
    # A label with no matching rectangle is still a useful door candidate.
    synthetic: list[dict[str, Any]] = []
    for li, label in enumerate(entity_labels):
        if li in label_to_cand:
            continue
        w = max(12.0, 0.04 * gray.shape[1])
        h = max(10.0, 0.035 * gray.shape[0])
        synthetic.append({
            "type": "label_only",
            "box": (label.center[0] - w / 2, label.center[1] - h / 2, w, h),
            "center": label.center,
            "ocr_text": label.text,
            "ocr_score": label.score,
            "label": label.text,
            "labelScore": label.score,
            "synthetic": True,
        })
    # Accept X candidates even without a label; dark rectangles without an
    # elevator label are usually other dark symbols and are not promoted.
    final_candidates = [c for c in x_candidates]
    for ci, cand in enumerate(dark_candidates):
        if ci + len(x_candidates) in cand_to_label:
            final_candidates.append(cand)
    # Add synthetic label candidates.
    final_candidates.extend(synthetic)
    original_index = {id(cand): ci for ci, cand in enumerate(candidates)}
    shafts: list[dict[str, Any]] = []
    doors: list[dict[str, Any]] = []
    elevators: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []
    diagnostics: list[dict[str, Any]] = []
    seen_boxes: set[tuple[int, int, int, int]] = set()
    for index, candidate in enumerate(final_candidates):
        x, y, w, h = candidate["box"]
        key = (round(x), round(y), round(w), round(h))
        if key in seen_boxes:
            continue
        seen_boxes.add(key)
        idx = original_index.get(id(candidate))
        label = cand_to_label.get(idx) if idx is not None else None
        if label is None and candidate.get("label"):
            label = OcrLabel(
                text=str(candidate["label"]),
                score=float(candidate.get("labelScore") or candidate.get("ocr_score") or 0.3),
                box=(x, y, x + w, y + h),
                center=(x + w / 2, y + h / 2),
            )
        if not label:
            text = candidate.get("ocr_text") or ""
            if is_elevator_text(text, crop=True):
                label = OcrLabel(text=text, score=float(candidate.get("ocr_score") or 0.3), box=(x, y, x + w, y + h), center=(x + w / 2, y + h / 2))
        text = label.text if label else "电梯候选"
        strong = bool(label and not candidate.get("synthetic"))
        if candidate.get("type") == "label_only":
            confidence = 0.44
        elif strong:
            confidence = 0.82
        elif candidate.get("type") == "x_symbol":
            confidence = 0.52 if candidate.get("ocr_text") else 0.36
        else:
            confidence = 0.48
        if candidate["type"] == "x_symbol" and not label:
            warnings.append({
                "code": "ELEVATOR_CANDIDATE_UNCONFIRMED",
                "message": "发现带交叉斜线的井道符号，但未能可靠读取电梯标签；需要人工确认。",
                "severity": "warn",
                "confidence": confidence,
            })
        if candidate.get("type") == "label_only":
            warnings.append({
                "code": "ELEVATOR_LABEL_UNREADABLE",
                "message": "读取到电梯/梯门标签，但没有匹配到可靠的门或井道几何；已按标签位置生成低置信度候选。",
                "severity": "warn",
                "confidence": confidence,
            })
        # Expand the symbol box slightly for a shaft footprint.
        if candidate.get("type") == "x_symbol":
            pad_x, pad_y = w * 0.16, h * 0.20
            sx, sy, sw, sh = x - pad_x, y - pad_y, w + pad_x * 2, h + pad_y * 2
        else:
            sx, sy, sw, sh = x, y, w, h
        sx, sy = max(0, sx), max(0, sy)
        sw, sh = min(gray.shape[1] - sx, sw), min(gray.shape[0] - sy, sh)
        if sw <= 2 or sh <= 2:
            continue
        kind = "unknown"
        if re.search(r"货|FREIGHT|SERVICE", text, re.I):
            kind = "freight"
        elif re.search(r"消防|FIRE", text, re.I):
            kind = "fire"
        elif re.search(r"无障碍|ACCESS", text, re.I):
            kind = "accessible"
        elif re.search(r"客|PASSENGER|梯门|ELEVATOR|LIFT", text, re.I):
            kind = "passenger" if "梯门" not in text else "unknown"
        shaft_id = f"shaft-{index + 1}"
        door_id = f"door-{index + 1}"
        elevator_id = f"elev-{index + 1}"
        shafts.append({
            "id": shaft_id,
            "label": text,
            "kind": kind,
            "points": [(sx, sy), (sx + sw, sy), (sx + sw, sy + sh), (sx, sy + sh)],
            "confidence": confidence,
        })
        door = {
            "id": door_id,
            "kind": "elevator",
            "label": text,
            "center": (sx + sw / 2, sy + sh / 2),
            "shaftId": shaft_id,
            "confidence": confidence,
        }
        doors.append(door)
        elevators.append({
            "id": elevator_id,
            "label": text,
            "shaftId": shaft_id,
            "kind": kind,
            "doorIds": [door_id],
            "confidence": confidence,
        })
        diagnostics.append({
            "id": elevator_id,
            "type": candidate.get("type"),
            "centerPx": [round((sx + sw / 2), 1), round((sy + sh / 2), 1)],
            "boxPx": [round(sx, 1), round(sy, 1), round(sw, 1), round(sh, 1)],
            "label": text,
            "labelScore": round(label.score, 3) if label else None,
            "confidence": confidence,
        })
    return shafts, doors, elevators, warnings, diagnostics


def normalize_points(points: list[tuple[float, float]], width: int, height: int) -> list[list[float]]:
    return [[round(float(x) / width, 6), round(float(y) / height, 6)] for x, y in points]


def polygon_area(points: list[list[float]]) -> float:
    if len(points) < 3:
        return 0.0
    return abs(sum(points[i][0] * points[(i + 1) % len(points)][1] - points[(i + 1) % len(points)][0] * points[i][1] for i in range(len(points))) / 2)


def contour_to_polygon(contour: np.ndarray, eps: float = 2.0) -> list[tuple[float, float]]:
    approx = cv2.approxPolyDP(contour, eps, True)
    return [(float(p[0][0]), float(p[0][1])) for p in approx]


_STAIR_TEXT_RE = re.compile(r"(STAIR|STAIRS|STAIRCASE|STAIRWELL|STEP|STEPS|楼梯|樓梯|扶梯|台阶|臺階)", re.I)


def is_stair_text(text: str) -> bool:
    return bool(_STAIR_TEXT_RE.search(text or ""))


def _to_point2(pair: list[float] | tuple[float, float]) -> dict[str, float]:
    return {"u": round(float(pair[0]), 6), "v": round(float(pair[1]), 6)}


def _points_to_point2(points: list[list[float]]) -> list[dict[str, float]]:
    return [_to_point2(point) for point in points]


def _source_box_from_points(points: list[dict[str, float]]) -> dict[str, float]:
    us = [p["u"] for p in points]
    vs = [p["v"] for p in points]
    return {"u0": round(min(us), 6), "v0": round(min(vs), 6), "u1": round(max(us), 6), "v1": round(max(vs), 6)}


def _remap_point2(mapper: CoordinateMapper, point: dict[str, float]) -> dict[str, float]:
    u, v = mapper.map_norm(point["u"], point["v"])
    return {"u": round(u, 6), "v": round(v, 6)}


def _remap_floor_geometry(floor: dict[str, Any], mapper: CoordinateMapper) -> dict[str, Any]:
    """Map work-normalized Point2 geometry back to source-normalized space."""
    for wall in floor.get("walls", []):
        wall["points"] = [_remap_point2(mapper, point) for point in wall["points"]]
        wall["sourceBounds"] = _source_box_from_points(wall["points"])
    for space in floor.get("spaces", []):
        space["polygon"] = [_remap_point2(mapper, point) for point in space["polygon"]]
        if space.get("sourceBounds"):
            box = space["sourceBounds"]
            space["sourceBounds"] = mapper.map_box_norm(box["u0"], box["v0"], box["u1"], box["v1"])
    for door in floor.get("doors", []):
        door["center"] = _remap_point2(mapper, door["center"])
    for elevator in floor.get("elevators", []):
        if elevator.get("center"):
            elevator["center"] = _remap_point2(mapper, elevator["center"])
    for shaft in floor.get("shafts", []):
        shaft["polygon"] = [_remap_point2(mapper, point) for point in shaft["polygon"]]
        shaft["sourceBounds"] = _source_box_from_points(shaft["polygon"])
    for stair in floor.get("staircases", []):
        stair["polygon"] = [_remap_point2(mapper, point) for point in stair["polygon"]]
    if floor.get("footprint"):
        floor["footprint"]["polygon"] = [_remap_point2(mapper, point) for point in floor["footprint"]["polygon"]]
    for label in floor.get("labels", []):
        label["center"] = _remap_point2(mapper, label["center"])
        box = label["bbox"]
        label["bbox"] = mapper.map_box_norm(box["u0"], box["v0"], box["u1"], box["v1"])
    return floor


def detect_stairs(
    gray: np.ndarray,
    labels: list[OcrLabel],
    spaces: list[dict[str, Any]],
    width: int,
    height: int,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Conservative staircase candidates: stair OCR words plus geometry.

    Never reports a confident staircase from text alone.  A polygon is only
    emitted when there is a matching stair-labelled space or a clear group of
    parallel step-like line segments near the label.
    """
    stair_labels = [label for label in labels if is_stair_text(label.text)]
    staircases: list[dict[str, Any]] = []
    diagnostics: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []
    if not stair_labels:
        return staircases, diagnostics, warnings

    used_spaces: set[str] = set()
    used_geometries: set[tuple[int, int, int, int]] = set()

    def add_candidate(label: OcrLabel, polygon_norm: list[list[float]], confidence: float, method: str, detail: dict[str, Any]) -> None:
        key = tuple(
            int(round(v * 1000))
            for v in (
                min(p[0] for p in polygon_norm),
                min(p[1] for p in polygon_norm),
                max(p[0] for p in polygon_norm),
                max(p[1] for p in polygon_norm),
            )
        )
        if key in used_geometries:
            return
        used_geometries.add(key)
        staircases.append(
            {
                "id": f"stair-{len(staircases) + 1}",
                "label": label.text,
                "polygon": _points_to_point2(polygon_norm),
                "direction": "unknown",
                "confidence": round(float(confidence), 3),
            }
        )
        warnings.append(
            make_warning(
                "STAIR_CANDIDATE_UNCONFIRMED",
                "A staircase candidate was inferred from OCR stair text and geometry, but step direction/completeness is unverified; confirm it manually.",
                "warn",
                confidence,
                source="stair_candidate",
            )
        )
        diagnostics.append(
            {
                "id": f"stair-{len(staircases)}",
                "label": label.text,
                "labelScore": round(float(label.score), 3),
                "method": method,
                "confidence": round(float(confidence), 3),
                **detail,
            }
        )

    for label in stair_labels:
        # 1) A stair-labelled space polygon is the strongest conservative signal.
        matched_space = None
        for space in spaces:
            if space["id"] in used_spaces:
                continue
            space_label = str(space.get("label") or "")
            if not (is_stair_text(space_label) or space.get("kind") == "stairwell"):
                continue
            polygon_px = np.asarray([[p[0] * width, p[1] * height] for p in space["polygon"]], dtype=np.float32)
            if cv2.pointPolygonTest(polygon_px, (float(label.center[0]), float(label.center[1])), False) < 0:
                continue
            matched_space = space
            break
        if matched_space is not None:
            used_spaces.add(matched_space["id"])
            confidence = min(0.72, 0.42 + 0.20 * float(label.score) + 0.16 * float(matched_space.get("confidence", 0.4)))
            add_candidate(
                label,
                matched_space["polygon"],
                confidence,
                "ocr_stair_text+space_polygon",
                {"spaceId": matched_space["id"], "spaceLabel": matched_space.get("label")},
            )
            continue

        # 2) Look for a compact group of parallel, regularly spaced lines near the label.
        x0, y0, x1, y1 = label.box
        label_h = max(6.0, y1 - y0)
        margin_x = max(2.5 * label_h, 1.6 * (x1 - x0))
        margin_y = max(2.5 * label_h, 2.5 * (y1 - y0))
        rx0 = max(0, int(round(x0 - margin_x)))
        ry0 = max(0, int(round(y0 - margin_y)))
        rx1 = min(width, int(round(x1 + margin_x)))
        ry1 = min(height, int(round(y1 + margin_y)))
        if rx1 - rx0 < 12 or ry1 - ry0 < 12:
            continue
        roi = gray[ry0:ry1, rx0:rx1]
        segments = lsd_segments(roi, max(6.0, 0.30 * label_h))
        if len(segments) >= 5:
            by_angle: dict[int, list[dict[str, float]]] = {}
            for segment in segments:
                bucket = int(round(segment["angle"] / 5.0)) * 5
                by_angle.setdefault(bucket, []).append(segment)
            for bucket, group in sorted(by_angle.items(), key=lambda item: -len(item[1])):
                if len(group) < 5:
                    continue
                lengths = [item["length"] for item in group]
                if max(lengths) / max(1e-6, min(lengths)) > 3.0:
                    continue
                theta = math.radians(bucket)
                direction = (math.cos(theta), math.sin(theta))
                normal = (-direction[1], direction[0])
                projections = []
                for item in group:
                    mx = (item["x1"] + item["x2"]) / 2.0
                    my = (item["y1"] + item["y2"]) / 2.0
                    projections.append(mx * normal[0] + my * normal[1])
                projections.sort()
                gaps = [projections[i + 1] - projections[i] for i in range(len(projections) - 1)]
                positive_gaps = [gap for gap in gaps if gap > 0.15 * min(lengths)]
                if len(positive_gaps) < 3:
                    continue
                mean_gap = sum(positive_gaps) / len(positive_gaps)
                if mean_gap < 0.15 * min(lengths):
                    continue
                deviation = (sum((gap - mean_gap) ** 2 for gap in positive_gaps) / len(positive_gaps)) ** 0.5
                if mean_gap <= 0 or deviation / mean_gap > 0.55:
                    continue
                xs = [rx0 + min(item["x1"], item["x2"]) for item in group] + [rx0 + max(item["x1"], item["x2"]) for item in group]
                ys = [ry0 + min(item["y1"], item["y2"]) for item in group] + [ry0 + max(item["y1"], item["y2"]) for item in group]
                bx0, bx1, by0, by1 = max(0.0, min(xs)), min(float(width), max(xs)), max(0.0, min(ys)), min(float(height), max(ys))
                bw, bh = bx1 - bx0, by1 - by0
                if bw < 0.02 * width or bh < 0.02 * height:
                    continue
                if bw * bh > 0.15 * width * height:
                    continue
                aspect = bw / max(1.0, bh)
                if aspect < 0.2 or aspect > 5.0:
                    continue
                polygon = [[bx0 / width, by0 / height], [bx1 / width, by0 / height], [bx1 / width, by1 / height], [bx0 / width, by1 / height]]
                confidence = min(0.55, 0.24 + 0.025 * len(group) + 0.12 * float(label.score))
                add_candidate(
                    label,
                    polygon,
                    confidence,
                    "ocr_stair_text+parallel_step_lines",
                    {"parallelSegments": len(group), "angleBucketDeg": bucket, "lineCount": len(segments)},
                )
                break

    if not staircases:
        for label in stair_labels:
            diagnostics.append(
                {
                    "label": label.text,
                    "labelScore": round(float(label.score), 3),
                    "method": "none",
                    "confidence": 0.0,
                    "note": "stair text found but no conservative geometry was confirmed",
                }
            )
            warnings.append(
                make_warning(
                    "STAIR_CANDIDATE_UNCONFIRMED",
                    "Stair text was recognized but no conservative staircase geometry was confirmed; no staircase candidate was created.",
                    "warn",
                    0.2,
                    source="stair_candidate",
                )
            )
    return staircases, diagnostics, warnings


def analyze_raster(
    image: np.ndarray,
    preprocess: PreprocessResult,
    *,
    building_id: str,
    floor_id: str,
    floor_name: str,
    level: int,
    file_name: str,
    page: int | None = None,
) -> Any:
    """Run the content-only raster pipeline on an already preprocessed image."""
    from .model import FloorOutcome

    work = image
    work_h, work_w = work.shape[:2]
    source_w, source_h = preprocess.source_width, preprocess.source_height
    mapper = preprocess.mapper
    gray = cv2.cvtColor(work, cv2.COLOR_BGR2GRAY)
    min_dim = min(work_h, work_w)
    labels = detect_ocr(work)
    text_mask = text_mask_for(labels, gray.shape, pad=3)
    walls_raw, hull_mask = build_hull(gray, text_mask, min_dim)

    room_labels = [label for label in labels if is_room_label(label)]
    groups = group_room_labels(room_labels)
    for group in groups:
        group["insideHull"] = point_in_mask(hull_mask, group["center"][0], group["center"][1])

    elevation = sobel(gray.astype(np.float32) / 255.0).astype(np.float32)
    dark = (gray < 165).astype(np.uint8) * 255
    dark[text_mask > 0] = 0
    dark = cv2.dilate(dark, np.ones((3, 3), np.uint8))
    elevation[dark > 0] = max(10.0, float(elevation.max()) * 2.0)
    elevation[text_mask > 0] = 0.0
    markers = np.zeros(gray.shape, np.int32)
    group_markers: list[tuple[int, dict[str, Any]]] = []
    marker_id = 1
    for group in groups:
        if not group["insideHull"]:
            continue
        cx, cy = group["center"]
        if not (0 <= cx < work_w and 0 <= cy < work_h) or markers[cy, cx] != 0:
            continue
        markers[cy, cx] = marker_id
        group_markers.append((marker_id, group))
        marker_id += 1
    outside_id = 999
    for x in range(4, work_w, max(50, work_w // 12)):
        cv2.circle(markers, (x, 3), 3, outside_id, -1)
        cv2.circle(markers, (x, work_h - 4), 3, outside_id, -1)
    for y in range(4, work_h, max(50, work_h // 10)):
        cv2.circle(markers, (3, y), 3, outside_id, -1)
        cv2.circle(markers, (work_w - 4, y), 3, outside_id, -1)
    segments = watershed(elevation, markers, compactness=0.02, watershed_line=False)

    watershed_spaces: list[dict[str, Any]] = []
    for mid, group in group_markers:
        region = ((segments == mid) & (hull_mask > 0)).astype(np.uint8) * 255
        if region.sum() == 0:
            continue
        contours, _ = cv2.findContours(region, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not contours:
            continue
        contour = max(contours, key=cv2.contourArea)
        if cv2.contourArea(contour) < 0.002 * work_h * work_w:
            continue
        poly = contour_to_polygon(contour)
        if len(poly) < 3:
            continue
        confidence = min(0.78, 0.45 + 0.25 * min(1.0, group["score"])) if group["insideHull"] else 0.35
        text = group["text"]
        watershed_spaces.append(
            {
                "id": f"space-{len(watershed_spaces) + 1}",
                "kind": space_kind_from_text(text),
                "label": text,
                "polygon": normalize_points(poly, work_w, work_h),
                "confidence": confidence,
                "sourceBounds": {
                    "u0": round(group["box"][0] / work_w, 4),
                    "v0": round(group["box"][1] / work_h, 4),
                    "u1": round(group["box"][2] / work_w, 4),
                    "v1": round(group["box"][3] / work_h, 4),
                },
            }
        )

    color_spaces = detect_color_spaces(work, groups, hull_mask)
    if color_spaces:
        spaces = color_spaces
        space_method = "color_fill"
    else:
        spaces = watershed_spaces
        space_method = "marker_watershed"

    wall_segments: list[dict[str, Any]] = []
    for seg in sorted(walls_raw, key=lambda s: -s["length"])[:500]:
        mx, my = (seg["x1"] + seg["x2"]) / 2, (seg["y1"] + seg["y2"]) / 2
        if not point_in_mask(hull_mask, mx, my):
            continue
        if not (0 <= int(my) < work_h and 0 <= int(mx) < work_w) or text_mask[int(my), int(mx)]:
            continue
        x1, y1, x2, y2 = seg["x1"], seg["y1"], seg["x2"], seg["y2"]
        if not point_in_mask(cv2.erode(hull_mask, np.ones((9, 9), np.uint8)), mx, my):
            kind = "exterior"
        else:
            kind = "interior"
        wall_segments.append(
            {
                "id": f"wall-{len(wall_segments) + 1}",
                "kind": kind,
                "points": normalize_points([(x1, y1), (x2, y2)], work_w, work_h),
                "thicknessMeters": DEFAULT_WALL_THICKNESS_METERS,
                "heightMeters": DEFAULT_WALL_HEIGHT_METERS,
                "source": "raster",
                "confidence": round(min(0.82, 0.48 + min(0.3, seg["length"] / (0.25 * max(work_w, work_h)))), 3),
                "sourceBounds": {
                    "u0": round(min(x1, x2) / work_w, 4),
                    "v0": round(min(y1, y2) / work_h, 4),
                    "u1": round(max(x1, x2) / work_w, 4),
                    "v1": round(max(y1, y2) / work_h, 4),
                },
            }
        )

    shafts_px, doors_px, elevators, elevator_warnings, elevator_diagnostics = detect_elevators(gray, work, labels)

    stairs, stair_diagnostics, stair_warnings = detect_stairs(gray, labels, spaces, work_w, work_h)

    footprint_work: dict[str, Any] | None = None
    if hull_mask.sum() > 0:
        contours, _ = cv2.findContours(hull_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if contours:
            fp = contour_to_polygon(max(contours, key=cv2.contourArea), eps=3.0)
            if len(fp) >= 3:
                footprint_work = {"polygon": normalize_points(fp, work_w, work_h), "confidence": 0.4, "source": "raster"}

    warnings: list[dict[str, Any]] = []
    warnings.append(
        make_warning(
            "NO_SCALE",
            "No reliable scale/dimension chain was detected; metric values are display defaults and scaleKnown=false.",
            "warn",
            0.3,
        )
    )
    if min(source_w, source_h) < 600:
        warnings.append(
            make_warning("LOW_RESOLUTION", "Image short side is below 600px; text and small symbols may be unreliable.", "warn", 0.25)
        )
    skew_applied = any(step.get("name") == "skew_deskew" and step.get("applied") for step in preprocess.steps)
    skew_step = next((step for step in preprocess.steps if step.get("name") == "skew_deskew"), None)
    if skew_applied and skew_step:
        warnings.append(
            make_warning(
                "SKEW_DETECTED",
                f"About {float(skew_step.get('estimatedAngleDeg') or 0.0):.1f} deg of skew was detected and corrected; coordinates mapped back to the source image.",
                "info",
                skew_step.get("confidence"),
            )
        )
    if not spaces:
        warnings.append(
            make_warning("ROOM_UNRESOLVED", "No reliable room regions could be resolved; walls, labels and candidates only.", "warn", 0.3)
        )
    if not elevator_diagnostics:
        warnings.append(
            make_warning(
                "PARSER_FALLBACK_MANUAL",
                "No elevator/lift-door candidates were found; mark points manually or upload a drawing with a legend.",
                "warn",
                0.3,
            )
        )
    if not labels:
        warnings.append(
            make_warning("TEXT_UNREADABLE", "No text labels were recognized; room semantics and elevator naming are unavailable.", "warn", 0.2)
        )
    warnings.extend(elevator_warnings)
    warnings.extend(stair_warnings)
    warnings.append(
        make_warning(
            "PARSER_FALLBACK_MANUAL",
            "This is an automatic recognition draft; walls, rooms and elevator candidates all require review and cannot be published directly.",
            "info",
            0.5,
        )
    )

    label_items: list[dict[str, Any]] = []
    for idx, label in enumerate(labels):
        label_items.append(
            {
                "id": f"label-{idx + 1}",
                "text": label.text,
                "kind": label_kind(label.text),
                "center": _to_point2((label.center[0] / work_w, label.center[1] / work_h)),
                "bbox": {
                    "u0": round(label.box[0] / work_w, 6),
                    "v0": round(label.box[1] / work_h, 6),
                    "u1": round(label.box[2] / work_w, 6),
                    "v1": round(label.box[3] / work_h, 6),
                },
                "confidence": round(label.score, 4),
            }
        )

    score = 0.35
    if len(wall_segments) >= 20:
        score += 0.12
    if len(spaces) >= 2:
        score += 0.15
    if elevator_diagnostics:
        score += 0.10
    if any(item["kind"] == "elevator" for item in label_items):
        score += 0.08
    if labels:
        score += 0.05
    if any(warning["code"] == "ROOM_UNRESOLVED" for warning in warnings):
        score -= 0.15
    if any(warning["code"] == "LOW_RESOLUTION" for warning in warnings):
        score -= 0.08
    score = round(max(0.05, min(0.92, score)), 3)

    status = "ok"
    low_structure = (not spaces) and (not labels) and (not elevator_diagnostics)
    if (not wall_segments and not spaces) or low_structure:
        status = "recognition_failed"
    elif not elevator_diagnostics:
        status = "points_missing"
    elif any(
        warning["code"] in {"ELEVATOR_CANDIDATE_UNCONFIRMED", "ROOM_UNRESOLVED", "LOW_RESOLUTION", "STAIR_CANDIDATE_UNCONFIRMED"}
        for warning in warnings
    ):
        status = "needs_review"
    elif score < 0.62:
        status = "needs_review"

    work_walls = [{**wall, "points": _points_to_point2(wall["points"])} for wall in wall_segments]
    work_spaces = [{**space, "polygon": _points_to_point2(space["polygon"])} for space in spaces]
    work_doors = [
        {**door, "center": _to_point2((door["center"][0] / work_w, door["center"][1] / work_h))}
        for door in doors_px
    ]
    work_shafts = [
        {
            "id": shaft["id"],
            "label": shaft.get("label"),
            "kind": shaft.get("kind", "unknown"),
            "polygon": _points_to_point2(normalize_points(shaft["points"], work_w, work_h)),
            "confidence": shaft["confidence"],
        }
        for shaft in shafts_px
    ]
    # Additive convenience geometry: TwinElevator has no centre in the frozen
    # contract, but downstream views can use the lift-door centre when present.
    door_center_by_shaft = {door["shaftId"]: door["center"] for door in work_doors if door.get("shaftId")}
    for elevator in elevators:
        center = door_center_by_shaft.get(elevator.get("shaftId"))
        if center is not None:
            elevator["center"] = dict(center)
    work_stairs = [
        {
            "id": stair["id"],
            "label": stair.get("label"),
            "polygon": stair["polygon"],
            "direction": stair.get("direction", "unknown"),
            "confidence": stair["confidence"],
        }
        for stair in stairs
    ]
    work_footprint = None
    if footprint_work is not None:
        work_footprint = {
            "polygon": _points_to_point2(footprint_work["polygon"]),
            "confidence": footprint_work["confidence"],
            "source": "raster",
        }

    failure_types: list[str] = []
    if status == "recognition_failed":
        failure_types = ["recognition_failed", "structure_missing"]
    else:
        if not wall_segments or work_footprint is None:
            failure_types.append("structure_missing")
        if not elevator_diagnostics:
            failure_types.extend(["points_missing", "elevator_candidate_missing"])
    failure_types.append("scale_unconfirmed")

    floor: dict[str, Any] = {
        "id": floor_id,
        "name": floor_name,
        "level": level,
        "coordinateSystem": coordinate_system(source_w, source_h, file_name, page=page),
        "provenance": provenance(
            "raster",
            "approximate",
            "Raster auto-recognition (approximate geometry)",
            "RapidOCR + OpenCV automatic draft; geometry is approximate and scale is unconfirmed; no reliable grid/registration reference was used, so floor alignment requires confirmation.",
        ),
        "alignment": registration_unconfirmed(
            "No reliable grid, control points or shared reference were detected; no floor registration/alignment transform was inferred."
        ),
        "footprint": work_footprint,
        "walls": work_walls,
        "spaces": work_spaces,
        "doors": work_doors,
        "shafts": work_shafts,
        "elevators": elevators,
        "staircases": work_stairs,
        "labels": label_items,
    }
    floor = _remap_floor_geometry(floor, mapper)
    finalize_floor(floor, warnings=warnings, overall_confidence=score, status=status, failure_types=failure_types)

    source_kind = "scan" if is_scan_like(preprocess.source_image) else "raster"
    diagnostics = {
        "format": "raster",
        "dimensions": [source_w, source_h],
        "workingDimensions": [work_w, work_h],
        "sourceKind": source_kind,
        "ocrCount": len(labels),
        "wallCount": len(wall_segments),
        "spaceCount": len(spaces),
        "spaceMethod": space_method,
        "stairCount": len(work_stairs),
        "labelsKeptAsRoomSeeds": [group["text"] for _, group in group_markers],
        "elevatorCandidates": elevator_diagnostics,
        "elevatorDiagnosticsCoordinateSpace": "working-image pixels; map via preprocessing.mapping",
        "stairCandidates": stair_diagnostics,
        "stairLabels": [label.text for label in labels if is_stair_text(label.text)],
        "status": status,
        "overallConfidence": score,
        "scaleKnown": False,
        "preprocessing": {
            "steps": preprocess.steps,
            "metrics": preprocess.metrics,
            "mapping": mapper.describe(),
            "exif": preprocess.exif,
        },
    }
    return FloorOutcome(
        floor=floor,
        status=status,
        failure_types=failure_types,
        warnings=warnings,
        diagnostics=diagnostics,
        source_kind=source_kind,
        width=source_w,
        height=source_h,
        page=page,
    )
