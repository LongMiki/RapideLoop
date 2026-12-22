#!/usr/bin/env python3
"""RapideLoop Phase 0 raster floor-plan recognition spike.

This is intentionally a generic, deterministic baseline, not a production
floor-plan recognizer:
  * content-only processing (no filename dispatch, no fixed sample answers)
  * OCR labels drive room seeds and elevator candidate naming
  * LSD wall geometry + marker-based room segmentation
  * laser/fuzzy symbol heuristics for elevator banks (X-in-rectangle, dark doors)
  * confidence + warnings + optional manual review
  * output follows TwinFloor/ParserOutput contract (schemaVersion 0.1.0)

Run:
  python spikes/parser/parse_floorplan.py --input <file.png> --floor-id 3F
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import time
from dataclasses import dataclass
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image
from rapidocr_onnxruntime import RapidOCR
from skimage.filters import sobel
from skimage.segmentation import watershed

PARSER_ID = "rl-floorplan-cv"
PARSER_VERSION = "0.1.0"
SUPPORTED_EXT = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}
_OCR_ENGINE: RapidOCR | None = None


def get_ocr() -> RapidOCR:
    global _OCR_ENGINE
    if _OCR_ENGINE is None:
        _OCR_ENGINE = RapidOCR()
    return _OCR_ENGINE

# Room-label stopwords/substrings. This is deliberately a fuzzy, conservative
# filter; unrecognized room names are acceptable, false room markers hurt more.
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


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def load_image(path: Path) -> tuple[np.ndarray, str]:
    with Image.open(path) as im:
        im.load()
        if getattr(im, "is_animated", False):
            im.seek(0)
        image = im.convert("RGB")
    return cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR), str(path.suffix.lower())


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


def parse_image(path: Path, building_id: str, floor_id: str, floor_name: str, level: int) -> tuple[dict[str, Any], dict[str, Any], np.ndarray, np.ndarray]:
    started = time.time()
    img, ext = load_image(path)
    h, w = img.shape[:2]
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    min_dim = min(h, w)
    labels = detect_ocr(img)
    text_mask = text_mask_for(labels, gray.shape, pad=3)
    walls_raw, hull_mask = build_hull(gray, text_mask, min_dim)

    # OCR groups used as room seeds.
    room_labels = [label for label in labels if is_room_label(label)]
    groups = group_room_labels(room_labels)
    for group in groups:
        group["insideHull"] = point_in_mask(hull_mask, group["center"][0], group["center"][1])

    # Water-surface elevation: gradients plus dark structural lines; text is neutralized.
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
        # Do not place two seeds on top of each other.
        cx, cy = group["center"]
        if not (0 <= cx < w and 0 <= cy < h) or markers[cy, cx] != 0:
            continue
        markers[cy, cx] = marker_id
        group_markers.append((marker_id, group))
        marker_id += 1
    # Increase outside markers along the image boundary so room markers cannot
    # silently win the whole page through a wall gap.
    h, w = gray.shape
    outside_id = 999
    for x in range(4, w, max(50, w // 12)):
        cv2.circle(markers, (x, 3), 3, outside_id, -1)
        cv2.circle(markers, (x, h - 4), 3, outside_id, -1)
    for y in range(4, h, max(50, h // 10)):
        cv2.circle(markers, (3, y), 3, outside_id, -1)
        cv2.circle(markers, (w - 4, y), 3, outside_id, -1)
    segments = watershed(elevation, markers, compactness=0.02, watershed_line=False)

    watershed_spaces: list[dict[str, Any]] = []
    space_confidence: list[float] = []
    for mid, group in group_markers:
        region = ((segments == mid) & (hull_mask > 0)).astype(np.uint8) * 255
        if region.sum() == 0:
            continue
        contours, _ = cv2.findContours(region, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not contours:
            continue
        contour = max(contours, key=cv2.contourArea)
        if cv2.contourArea(contour) < 0.002 * h * w:
            continue
        poly = contour_to_polygon(contour)
        if len(poly) < 3:
            continue
        confidence = min(0.78, 0.45 + 0.25 * min(1.0, group["score"])) if group["insideHull"] else 0.35
        space_confidence.append(confidence)
        text = group["text"]
        kind = "room"
        if re.search(r"(CORRIDOR|HALL|LANDING|连廊|候梯厅|走廊|门厅|前厅)", text, re.I):
            kind = "corridor" if re.search(r"(CORRIDOR|连廊|走廊)", text, re.I) else "hall"
        elif re.search(r"(LOBBY|大堂)", text, re.I):
            kind = "lobby"
        elif re.search(r"(STAIR|STEPS|楼梯)", text, re.I):
            kind = "stairwell"
        watershed_spaces.append({
            "id": f"space-{len(watershed_spaces) + 1}",
            "kind": kind,
            "label": text,
            "polygon": normalize_points(poly, w, h),
            "confidence": confidence,
            "sourceBounds": {
                "u0": round(group["box"][0] / w, 4),
                "v0": round(group["box"][1] / h, 4),
                "u1": round(group["box"][2] / w, 4),
                "v1": round(group["box"][3] / h, 4),
            },
        })

    color_spaces = detect_color_spaces(img, groups, hull_mask)
    if color_spaces:
        spaces = color_spaces
        space_method = "color_fill"
    else:
        spaces = watershed_spaces
        space_method = "marker_watershed"

    # Walls: long LSD segments inside the hull, with text neutralized.
    wall_segments: list[dict[str, Any]] = []
    for seg in sorted(walls_raw, key=lambda s: -s["length"])[:500]:
        mx, my = (seg["x1"] + seg["x2"]) / 2, (seg["y1"] + seg["y2"]) / 2
        if not point_in_mask(hull_mask, mx, my):
            continue
        if not (0 <= int(my) < h and 0 <= int(mx) < w) or text_mask[int(my), int(mx)]:
            continue
        x1, y1, x2, y2 = seg["x1"], seg["y1"], seg["x2"], seg["y2"]
        kind = "unknown"
        # A segment on the convex hull edge is a reasonable exterior-wall candidate.
        if not point_in_mask(cv2.erode(hull_mask, np.ones((9, 9), np.uint8)), mx, my):
            kind = "exterior"
        else:
            kind = "interior"
        wall_segments.append({
            "id": f"wall-{len(wall_segments) + 1}",
            "kind": kind,
            "points": normalize_points([(x1, y1), (x2, y2)], w, h),
            "thicknessMeters": 0.18,
            "heightMeters": 3.0,
            "source": "raster",
            "confidence": round(min(0.82, 0.48 + min(0.3, seg["length"] / (0.25 * max(w, h)))), 3),
            "sourceBounds": {"u0": round(min(x1, x2) / w, 4), "v0": round(min(y1, y2) / h, 4), "u1": round(max(x1, x2) / w, 4), "v1": round(max(y1, y2) / h, 4)},
        })

    shafts, doors, elevators, elevator_warnings, elevator_diagnostics = detect_elevators(gray, img, labels)

    # Floor footprint: current baseline is the convex hull of wall lines; this is
    # an approximation and always carries low confidence unless a vector source
    # provides a footprint.
    footprint: dict[str, Any] | None = None
    if hull_mask.sum() > 0:
        contours, _ = cv2.findContours(hull_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if contours:
            fp = contour_to_polygon(max(contours, key=cv2.contourArea), eps=3.0)
            if len(fp) >= 3:
                footprint = {"polygon": normalize_points(fp, w, h), "confidence": 0.4, "source": "raster"}

    warnings: list[dict[str, Any]] = []
    warnings.append({
        "code": "NO_SCALE",
        "message": "未检测到可靠比例/尺寸链，导出的米制尺寸为演示默认值，已在坐标系统中标记 scaleKnown=false。",
        "severity": "warn",
        "confidence": 0.3,
    })
    if min_dim < 600:
        warnings.append({"code": "LOW_RESOLUTION", "message": "图像短边低于 600px，文字和小符号可能不可靠。", "severity": "warn", "confidence": 0.25})
    if not spaces:
        warnings.append({"code": "ROOM_UNRESOLVED", "message": "无法建立可靠房间区域；仅保留墙线、标签和候选点位。", "severity": "warn", "confidence": 0.3})
    if not elevator_diagnostics:
        warnings.append({"code": "PARSER_FALLBACK_MANUAL", "message": "未找到电梯/梯门候选；请人工标记或上传带图例的图纸。", "severity": "warn", "confidence": 0.3})
    if not labels:
        warnings.append({"code": "TEXT_UNREADABLE", "message": "未识别到文字标签，房间语义和电梯命名不可用。", "severity": "warn", "confidence": 0.2})
    warnings.extend(elevator_warnings)
    warnings.append({
        "code": "PARSER_FALLBACK_MANUAL",
        "message": "本轮为自动识别草稿；墙体、房间和电梯候选均需在校对界面确认，不能直接发布。",
        "severity": "info",
        "confidence": 0.5,
    })

    label_items = []
    for idx, label in enumerate(labels):
        label_items.append({
            "id": f"label-{idx + 1}",
            "text": label.text,
            "kind": label_kind(label.text),
            "center": [round(label.center[0] / w, 6), round(label.center[1] / h, 6)],
            "bbox": {
                "u0": round(label.box[0] / w, 6),
                "v0": round(label.box[1] / h, 6),
                "u1": round(label.box[2] / w, 6),
                "v1": round(label.box[3] / h, 6),
            },
            "confidence": round(label.score, 4),
        })

    # Confidence and status.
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
    if any(w["code"] == "ROOM_UNRESOLVED" for w in warnings):
        score -= 0.15
    if any(w["code"] == "LOW_RESOLUTION" for w in warnings):
        score -= 0.08
    score = round(max(0.05, min(0.92, score)), 3)
    status = "ok"
    if not wall_segments and not spaces:
        status = "recognition_failed"
    elif not elevator_diagnostics:
        status = "points_missing"
    elif any(w["code"] in {"ELEVATOR_CANDIDATE_UNCONFIRMED", "ROOM_UNRESOLVED", "LOW_RESOLUTION"} for w in warnings):
        status = "needs_review"
    elif score < 0.62:
        status = "needs_review"

    floor = {
        "id": floor_id,
        "name": floor_name,
        "level": level,
        "coordinateSystem": {
            "normalized": {"origin": "top-left", "uAxis": "right", "vAxis": "down", "uRange": [0, 1], "vRange": [0, 1]},
            "source": {"widthPx": w, "heightPx": h, "fileName": path.name},
            "metric": {
                "scaleKnown": False,
                "floorElevationMeters": 0.0,
                "floorToFloorMeters": 3.2,
                "wallHeightMeters": 3.0,
                "slabThicknessMeters": 0.18,
                "doorHeightMeters": 2.2,
                "shaftHeightMeters": 3.2,
            },
        },
        "footprint": footprint,
        "walls": wall_segments,
        "spaces": spaces,
        "doors": [
            {**door, "center": {"u": round(door["center"][0] / w, 6), "v": round(door["center"][1] / h, 6)}} for door in doors
        ],
        "shafts": [
            {**shaft, "points": normalize_points([(p[0], p[1]) for p in shaft["points"]], w, h)} for shaft in shafts
        ],
        "elevators": elevators,
        "staircases": [],
        "labels": label_items,
        "recognition": {"overallConfidence": score, "warnings": warnings},
    }
    # The contract's Door.center is Point2; normalize shaft boxes' polygon
    # names to the contract's `polygon` field.
    for shaft in floor["shafts"]:
        shaft["polygon"] = shaft.pop("points")
    output = {
        "schemaVersion": "0.1.0",
        "parser": {"id": PARSER_ID, "version": PARSER_VERSION},
        "source": {
            "fileName": path.name,
            "mimeType": "image/" + ("png" if ext == ".png" else "jpeg" if ext in {".jpg", ".jpeg"} else ext.lstrip(".")),
            "sha256": sha256(path),
            "widthPx": w,
            "heightPx": h,
            "kind": "scan" if is_scan_like(img) else "raster",
            "targetBuildingId": building_id,
            "targetFloorId": floor_id,
        },
        "status": status,
        "floorDrafts": [floor],
        "warnings": warnings,
    }
    diagnostics = {
        "fileName": path.name,
        "durationSeconds": round(time.time() - started, 3),
        "dimensions": [w, h],
        "sourceKind": output["source"]["kind"],
        "ocrCount": len(labels),
        "wallCount": len(wall_segments),
        "spaceCount": len(spaces),
        "spaceMethod": space_method,
        "labelsKeptAsRoomSeeds": [g["text"] for _, g in group_markers],
        "elevatorCandidates": elevator_diagnostics,
        "status": status,
        "overallConfidence": score,
    }
    # Visual debug artifacts.
    overlay = render_overlay(img, floor, h, w)
    reconstruction = render_reconstruction(floor, h, w)
    return output, diagnostics, overlay, reconstruction


def rgb_for_kind(kind: str) -> tuple[int, int, int]:
    return {
        "corridor": (232, 238, 247),
        "hall": (240, 244, 250),
        "lobby": (242, 239, 235),
        "stairwell": (241, 236, 226),
        "room": (238, 243, 250),
    }.get(kind, (243, 243, 243))


def render_overlay(img: np.ndarray, floor: dict[str, Any], h: int, w: int) -> np.ndarray:
    out = img.copy()
    for space in floor["spaces"]:
        pts = np.asarray([[round(p[0] * w), round(p[1] * h)] for p in space["polygon"]], dtype=np.int32)
        if len(pts) >= 3:
            mask = np.zeros(out.shape[:2], np.uint8)
            cv2.fillPoly(mask, [pts], 255)
            color = np.asarray(rgb_for_kind(space["kind"]), dtype=np.float32)
            selected = mask > 0
            out[selected] = np.clip(out[selected].astype(np.float32) * 0.58 + color * 0.42, 0, 255).astype(np.uint8)
    for space in floor["spaces"]:
        pts = np.asarray([[round(p[0] * w), round(p[1] * h)] for p in space["polygon"]], dtype=np.int32)
        if len(pts) >= 3:
            cv2.polylines(out, [pts], True, (110, 120, 170), 2)
    for wall in floor["walls"]:
        pts = np.asarray([[round(p[0] * w), round(p[1] * h)] for p in wall["points"]], dtype=np.int32)
        cv2.line(out, tuple(pts[0]), tuple(pts[-1]), (27, 50, 86), 2)
    for shaft in floor["shafts"]:
        pts = np.asarray([[round(p[0] * w), round(p[1] * h)] for p in shaft["polygon"]], dtype=np.int32)
        cv2.polylines(out, [pts], True, (0, 110, 255), 3)
    for door in floor["doors"]:
        cx, cy = round(door["center"]["u"] * w), round(door["center"]["v"] * h)
        cv2.drawMarker(out, (cx, cy), (0, 0, 0), cv2.MARKER_CROSS, 22, 2)
        cv2.putText(out, "lift", (cx + 8, cy - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 0, 0), 1, cv2.LINE_AA)
    for label in floor["labels"]:
        if label["kind"] in {"room", "elevator", "corridor"}:
            cx, cy = round(label["center"][0] * w), round(label["center"][1] * h)
            cv2.circle(out, (cx, cy), 3, (180, 70, 180), -1)
    return out


def render_reconstruction(floor: dict[str, Any], h: int, w: int) -> np.ndarray:
    out = np.full((h, w, 3), (243, 241, 235), np.uint8)
    for space in floor["spaces"]:
        pts = np.asarray([[round(p[0] * w), round(p[1] * h)] for p in space["polygon"]], dtype=np.int32)
        if len(pts) >= 3:
            cv2.fillPoly(out, [pts], rgb_for_kind(space["kind"]))
            cv2.polylines(out, [pts], True, (185, 193, 208), 2)
    for wall in floor["walls"]:
        pts = np.asarray([[round(p[0] * w), round(p[1] * h)] for p in wall["points"]], dtype=np.int32)
        cv2.line(out, tuple(pts[0]), tuple(pts[-1]), (70, 82, 104), 2)
    for shaft in floor["shafts"]:
        pts = np.asarray([[round(p[0] * w), round(p[1] * h)] for p in shaft["polygon"]], dtype=np.int32)
        cv2.polylines(out, [pts], True, (45, 58, 102), 3)
    for door in floor["doors"]:
        cx, cy = round(door["center"]["u"] * w), round(door["center"]["v"] * h)
        cv2.circle(out, (cx, cy), 5, (45, 58, 102), -1)
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--building-id", default="12")
    parser.add_argument("--floor-id", default="1F")
    parser.add_argument("--floor-name", default="")
    parser.add_argument("--level", type=int, default=1)
    parser.add_argument("--json-out", type=Path, default=None)
    parser.add_argument("--overlay-out", type=Path, default=None)
    parser.add_argument("--reconstruction-out", type=Path, default=None)
    parser.add_argument("--diagnostics-out", type=Path, default=None)
    args = parser.parse_args()
    if args.input.suffix.lower() not in SUPPORTED_EXT:
        raise SystemExit("unsupported input extension; use an image format")
    floor_name = args.floor_name or args.floor_id
    output, diagnostics, overlay, reconstruction = parse_image(args.input, args.building_id, args.floor_id, floor_name, args.level)
    if args.json_out:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    if args.overlay_out:
        args.overlay_out.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(args.overlay_out), overlay)
    if args.reconstruction_out:
        args.reconstruction_out.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(args.reconstruction_out), reconstruction)
    if args.diagnostics_out:
        args.diagnostics_out.parent.mkdir(parents=True, exist_ok=True)
        args.diagnostics_out.write_text(json.dumps(diagnostics, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"status": output["status"], **diagnostics}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
