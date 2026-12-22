"""Explicit raster preprocessing with an invertible working->source mapping.

Every step is recorded with `applied` and a `reason`.  Recognition always runs
on the final working image; all geometry is mapped back to the EXIF-oriented
source image before it is normalized to u,v.
"""

from __future__ import annotations

import io
import math
from dataclasses import dataclass, field
from typing import Any, Iterable

import cv2
import numpy as np
from PIL import Image, ImageOps

from .constants import (
    CLAHE_CONTRAST_P1_MIN,
    CLAHE_CONTRAST_P99_MAX,
    CLAHE_CONTRAST_RANGE_MAX,
    DENOISE_NOISE_THRESHOLD,
    LOW_RES_MAX_UPSCALE,
    LOW_RES_MIN_SIDE_THRESHOLD,
    LOW_RES_TARGET_MAX_SIDE,
    SKEW_MAX_ABS_DEGREES,
    SKEW_MIN_ABS_DEGREES,
    SKEW_MIN_RATIO,
    SKEW_MIN_SEGMENTS,
)


def _clamp01(value: float) -> float:
    return max(0.0, min(1.0, float(value)))


@dataclass
class CoordinateMapper:
    """Maps working-image pixels to EXIF-oriented source pixels."""

    source_width: int
    source_height: int
    work_width: int
    work_height: int
    matrix: np.ndarray = field(default_factory=lambda: np.eye(3, dtype=np.float64))

    @classmethod
    def identity(cls, width: int, height: int) -> "CoordinateMapper":
        return cls(width, height, width, height, np.eye(3, dtype=np.float64))

    def _compose(self, old_to_new: np.ndarray, new_w: int, new_h: int) -> None:
        inverse = np.linalg.inv(np.asarray(old_to_new, dtype=np.float64))
        self.matrix = np.asarray(self.matrix, dtype=np.float64) @ inverse
        self.work_width, self.work_height = int(new_w), int(new_h)

    def apply_scale(self, factor: float, new_w: int, new_h: int) -> None:
        self._compose(np.array([[factor, 0.0, 0.0], [0.0, factor, 0.0], [0.0, 0.0, 1.0]]), new_w, new_h)

    def apply_affine(self, affine_2x3: np.ndarray, new_w: int, new_h: int) -> None:
        matrix = np.eye(3, dtype=np.float64)
        matrix[:2, :] = affine_2x3
        self._compose(matrix, new_w, new_h)

    def apply_perspective(self, old_to_new: np.ndarray, new_w: int, new_h: int) -> None:
        self._compose(old_to_new, new_w, new_h)

    def map_px(self, x: float, y: float) -> tuple[float, float]:
        vector = self.matrix @ np.array([float(x), float(y), 1.0], dtype=np.float64)
        if abs(vector[2]) < 1e-12:
            return 0.0, 0.0
        return float(vector[0] / vector[2]), float(vector[1] / vector[2])

    def map_norm(self, u: float, v: float) -> tuple[float, float]:
        """working-normalized (u,v) -> source-normalized (u,v), clamped."""
        x, y = self.map_px(u * self.work_width, v * self.work_height)
        return _clamp01(x / self.source_width), _clamp01(y / self.source_height)

    def map_box_norm(self, u0: float, v0: float, u1: float, v1: float) -> dict[str, float]:
        corners = [self.map_norm(u0, v0), self.map_norm(u1, v0), self.map_norm(u1, v1), self.map_norm(u0, v1)]
        us = [point[0] for point in corners]
        vs = [point[1] for point in corners]
        return {
            "u0": round(min(us), 6),
            "v0": round(min(vs), 6),
            "u1": round(max(us), 6),
            "v1": round(max(vs), 6),
        }

    def describe(self) -> dict[str, Any]:
        return {
            "sourcePx": [self.source_width, self.source_height],
            "workingPx": [self.work_width, self.work_height],
            "workToSourceMatrix": [[round(float(v), 8) for v in row] for row in self.matrix],
        }


@dataclass
class PreprocessResult:
    image: np.ndarray
    source_image: np.ndarray
    mapper: CoordinateMapper
    steps: list[dict[str, Any]]
    metrics: dict[str, Any]
    exif: dict[str, Any]
    source_width: int
    source_height: int


def decode_raster(data: bytes) -> tuple[np.ndarray, dict[str, Any]]:
    """Decode raster bytes to EXIF-oriented BGR.  No filename is used."""
    with Image.open(io.BytesIO(data)) as image:
        image.load()
        if getattr(image, "is_animated", False) and getattr(image, "n_frames", 1) > 1:
            image.seek(0)
        raw_size = (image.width, image.height)
        exif = image.getexif()
        orientation = int(exif.get(274, 1) or 1)
        raw_format = image.format
        oriented = ImageOps.exif_transpose(image).convert("RGB")
        width, height = oriented.size
        rgb = np.asarray(oriented)
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    info = {
        "rawPixelSize": [raw_size[0], raw_size[1]],
        "pixelSize": [width, height],
        "exifOrientation": orientation,
        "orientationApplied": orientation not in (1, 0),
        "decodedFormat": raw_format,
    }
    return bgr, info


def _border_color(image: np.ndarray) -> tuple[float, float, float]:
    top = image[0, :, :]
    bottom = image[-1, :, :]
    left = image[:, 0, :]
    right = image[:, -1, :]
    samples = np.concatenate([top, bottom, left, right], axis=0)
    med = np.median(samples, axis=0)
    return float(med[0]), float(med[1]), float(med[2])


def _gray_metrics(image: np.ndarray) -> dict[str, Any]:
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    p1, p99 = np.percentile(gray, [1, 99])
    lap = cv2.Laplacian(gray, cv2.CV_32F)
    noise = float(np.median(np.abs(lap)) / 0.6745)
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    colored = float(((hsv[:, :, 1] > 15) & (hsv[:, :, 2] > 110) & (hsv[:, :, 2] < 252)).mean())
    return {
        "grayMean": round(float(gray.mean()), 3),
        "grayStd": round(float(gray.std()), 3),
        "grayP1": round(float(p1), 2),
        "grayP99": round(float(p99), 2),
        "grayRange": round(float(p99 - p1), 2),
        "noiseEstimate": round(noise, 3),
        "coloredFraction": round(colored, 4),
    }


def _estimate_skew(image: np.ndarray) -> dict[str, Any]:
    """Estimate dominant off-axis line orientation.  Conservative by design."""
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    scale = min(1.0, 1200.0 / max(gray.shape))
    if scale < 0.999:
        gray = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    lsd = cv2.createLineSegmentDetector(cv2.LSD_REFINE_STD)
    lines, _, _, _ = lsd.detect(gray)
    hist: dict[float, float] = {}
    total = 0.0
    count = 0
    min_length = max(12.0, 0.015 * min(gray.shape))
    if lines is not None:
        for x1, y1, x2, y2 in lines.reshape(-1, 4):
            length = math.hypot(x2 - x1, y2 - y1)
            if length < min_length:
                continue
            angle = math.degrees(math.atan2(y2 - y1, x2 - x1))
            if -45.0 <= angle <= 45.0:
                residual = angle
            elif 45.0 < angle <= 135.0:
                residual = angle - 90.0
            elif -135.0 <= angle < -45.0:
                residual = angle + 90.0
            else:
                continue
            if abs(residual) > 20.0:
                continue
            bucket = round(residual / 0.25) * 0.25
            hist[bucket] = hist.get(bucket, 0.0) + length
            total += length
            count += 1
    if not hist or total <= 0:
        return {
            "angleDeg": None,
            "confidence": 0.0,
            "support": 0.0,
            "segments": count,
            "applied": False,
            "reason": "no long near-axis line segments",
        }
    keys = sorted(hist)
    smoothed = {key: sum(hist.get(round(key + offset, 2), 0.0) for offset in (-0.5, -0.25, 0.0, 0.25, 0.5)) for key in keys}
    peak = max(smoothed, key=lambda key: (smoothed[key], -abs(key)))
    peak_weight = smoothed[peak]
    support = peak_weight / total
    near = [(key, hist[key]) for key in keys if abs(key - peak) <= 0.5]
    refined = sum(key * weight for key, weight in near) / max(1e-9, sum(weight for _, weight in near))
    confident = (
        count >= SKEW_MIN_SEGMENTS
        and support >= SKEW_MIN_RATIO
        and SKEW_MIN_ABS_DEGREES <= abs(refined) <= SKEW_MAX_ABS_DEGREES
    )
    if confident:
        reason = ""
    elif abs(refined) < SKEW_MIN_ABS_DEGREES:
        reason = "dominant orientation is axis-aligned; no correction needed"
    elif support < SKEW_MIN_RATIO:
        reason = f"no dominant off-axis orientation (support {support:.2f} < {SKEW_MIN_RATIO:.2f})"
    elif count < SKEW_MIN_SEGMENTS:
        reason = f"too few supporting segments ({count} < {SKEW_MIN_SEGMENTS})"
    else:
        reason = "estimated skew outside the conservative correction range"
    return {
        "angleDeg": round(float(refined), 3),
        "confidence": round(float(support), 4),
        "support": round(float(support), 4),
        "segments": count,
        "applied": bool(confident),
        "reason": reason,
    }


def _order_quad(points: np.ndarray) -> np.ndarray:
    points = np.asarray(points, dtype=np.float32).reshape(-1, 2)
    ordered = np.zeros((4, 2), dtype=np.float32)
    sums = points.sum(axis=1)
    diffs = points[:, 0] - points[:, 1]
    ordered[0] = points[np.argmin(sums)]  # top-left
    ordered[2] = points[np.argmax(sums)]  # bottom-right
    ordered[1] = points[np.argmax(diffs)]  # top-right
    ordered[3] = points[np.argmin(diffs)]  # bottom-left
    return ordered


def _corner_angle_deviation(quad: np.ndarray) -> float:
    pts = quad.reshape(-1, 2).astype(np.float64)
    deviations: list[float] = []
    for index in range(4):
        previous = pts[(index - 1) % 4]
        current = pts[index]
        following = pts[(index + 1) % 4]
        a = previous - current
        b = following - current
        norm = np.linalg.norm(a) * np.linalg.norm(b)
        if norm < 1e-9:
            continue
        cosine = float(np.clip(np.dot(a, b) / norm, -1.0, 1.0))
        angle = math.degrees(math.acos(cosine))
        deviations.append(abs(angle - 90.0))
    return max(deviations) if deviations else 0.0


def _detect_page_quad(image: np.ndarray) -> dict[str, Any] | None:
    """Detect a confidently distorted page quadrilateral (photos only)."""
    h, w = image.shape[:2]
    scale = min(1.0, 1000.0 / max(h, w))
    small = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 0.999 else image
    gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(gray, 50, 150)
    edges = cv2.dilate(edges, np.ones((3, 3), np.uint8), iterations=1)
    contours, _ = cv2.findContours(edges, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    canvas_area = float(small.shape[0] * small.shape[1])
    height_small, width_small = small.shape[:2]
    best: dict[str, Any] | None = None
    for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:12]:
        area = float(cv2.contourArea(contour))
        if area < 0.4 * canvas_area:
            continue
        perimeter = cv2.arcLength(contour, True)
        approx = cv2.approxPolyDP(contour, 0.02 * perimeter, True)
        if len(approx) != 4 or not cv2.isContourConvex(approx):
            continue
        quad = _order_quad(approx.reshape(-1, 2))
        xs, ys = quad[:, 0], quad[:, 1]
        bbox_cov = ((xs.max() - xs.min()) / width_small) * ((ys.max() - ys.min()) / height_small)
        if bbox_cov < 0.5:
            continue
        deviation = _corner_angle_deviation(quad)
        if deviation < 6.0:
            continue
        candidate = {
            "quadSmall": quad.tolist(),
            "scale": scale,
            "areaRatio": round(area / canvas_area, 4),
            "bboxCoverage": round(float(bbox_cov), 4),
            "angleDeviationDeg": round(float(deviation), 3),
            "confidence": round(min(0.95, 0.45 + deviation / 25.0), 3),
        }
        if best is None or candidate["confidence"] > best["confidence"]:
            best = candidate
    if best is None:
        return None
    quad = np.asarray(best.pop("quadSmall"), dtype=np.float32) / scale
    best["quad"] = quad.tolist()
    return best


def preprocess_image(
    source_bgr: np.ndarray,
    exif_info: dict[str, Any] | None = None,
    *,
    allow_preprocessing: bool = True,
) -> PreprocessResult:
    """Run the explicit preprocessing stage and build the inverse mapper."""
    exif = dict(exif_info or {})
    height, width = source_bgr.shape[:2]
    mapper = CoordinateMapper.identity(width, height)
    image = source_bgr
    steps: list[dict[str, Any]] = []
    source_image = source_bgr

    orientation_applied = bool(exif.get("orientationApplied"))
    steps.append(
        {
            "name": "exif_orientation",
            "applied": orientation_applied,
            "reason": ""
            if orientation_applied
            else (
                "no EXIF orientation tag"
                if "exifOrientation" in exif
                else "raster was already oriented (PDF page render / decoded raster)"
            ),
            "rawPixelSize": exif.get("rawPixelSize"),
            "pixelSize": exif.get("pixelSize", [width, height]),
            "exifOrientation": exif.get("exifOrientation"),
        }
    )

    metrics = _gray_metrics(image)
    contrast_trigger = (
        metrics["grayP99"] < CLAHE_CONTRAST_P99_MAX
        and metrics["grayRange"] < CLAHE_CONTRAST_RANGE_MAX
        and metrics["grayP1"] > CLAHE_CONTRAST_P1_MIN
    )
    noise_trigger = metrics["noiseEstimate"] > DENOISE_NOISE_THRESHOLD

    # 1) Optional perspective correction (conservative page-quad detection).
    quad = _detect_page_quad(image) if allow_preprocessing else None
    if quad is not None:
        src = np.asarray(quad["quad"], dtype=np.float32)
        top = float(np.linalg.norm(src[1] - src[0]))
        bottom = float(np.linalg.norm(src[2] - src[3]))
        left = float(np.linalg.norm(src[3] - src[0]))
        right = float(np.linalg.norm(src[2] - src[1]))
        new_w = max(2, int(round(max(top, bottom))))
        new_h = max(2, int(round(max(left, right))))
        dst = np.array([[0, 0], [new_w - 1, 0], [new_w - 1, new_h - 1], [0, new_h - 1]], dtype=np.float32)
        transform = cv2.getPerspectiveTransform(src, dst)
        background = _border_color(image)
        warped = cv2.warpPerspective(image, transform, (new_w, new_h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=background)
        mapper.apply_perspective(transform, new_w, new_h)
        image = warped
        steps.append(
            {
                "name": "perspective_correction",
                "applied": True,
                "reason": "",
                "confidence": quad["confidence"],
                "quad": [[round(float(p[0]), 3), round(float(p[1]), 3)] for p in quad["quad"]],
                "angleDeviationDeg": quad["angleDeviationDeg"],
                "outputSize": [new_w, new_h],
                "note": "Page quadrilateral detected and warped; geometry is mapped back to the source image.",
            }
        )
    else:
        steps.append(
            {
                "name": "perspective_correction",
                "applied": False,
                "reason": "no confident page-quadrilateral perspective detected (requires >=6 deg corner deviation and a near-page contour)"
                if allow_preprocessing
                else "disabled for this request",
            }
        )

    # 2) Denoise only when a high noise estimate warrants it.
    if noise_trigger and allow_preprocessing:
        h_value = float(min(10.0, max(4.0, 3.0 + metrics["noiseEstimate"] / 20.0)))
        image = cv2.fastNlMeansDenoisingColored(image, None, h_value, h_value, 7, 21)
        steps.append(
            {
                "name": "denoise",
                "applied": True,
                "reason": "",
                "method": "fastNlMeansDenoisingColored",
                "h": round(h_value, 2),
                "noiseEstimate": metrics["noiseEstimate"],
                "threshold": DENOISE_NOISE_THRESHOLD,
            }
        )
    else:
        steps.append(
            {
                "name": "denoise",
                "applied": False,
                "reason": "noise estimate below threshold (clean authored/scan input)"
                if allow_preprocessing
                else "disabled for this request",
                "noiseEstimate": metrics["noiseEstimate"],
                "threshold": DENOISE_NOISE_THRESHOLD,
            }
        )

    # 3) CLAHE contrast enhancement only for genuinely low-contrast images.
    if contrast_trigger and allow_preprocessing:
        lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
        l_channel, a_channel, b_channel = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        l_channel = clahe.apply(l_channel)
        image = cv2.cvtColor(cv2.merge((l_channel, a_channel, b_channel)), cv2.COLOR_LAB2BGR)
        steps.append(
            {
                "name": "contrast_clahe",
                "applied": True,
                "reason": "",
                "method": "CLAHE on LAB-L",
                "clipLimit": 2.0,
                "tileGridSize": [8, 8],
                "metricsBefore": {
                    "grayP1": metrics["grayP1"],
                    "grayP99": metrics["grayP99"],
                    "grayRange": metrics["grayRange"],
                },
            }
        )
    else:
        steps.append(
            {
                "name": "contrast_clahe",
                "applied": False,
                "reason": "contrast is within the normal range"
                if allow_preprocessing
                else "disabled for this request",
                "clipLimit": 2.0,
                "tileGridSize": [8, 8],
                "metrics": {
                    "grayP1": metrics["grayP1"],
                    "grayP99": metrics["grayP99"],
                    "grayRange": metrics["grayRange"],
                },
            }
        )

    # 4) Low-resolution OCR working-copy scaling.  Geometry is deliberately
    #    kept at the (deskewed) source resolution: upscaling the whole drawing
    #    changed the Phase 0 wall/room counts on the low-res stress fixtures and
    #    produced false lift candidates.  `detect_ocr` applies this same factor
    #    internally and maps its boxes back, so only text benefits from it.
    working_h, working_w = image.shape[:2]
    min_side = min(working_w, working_h)
    max_side = max(working_w, working_h)
    if allow_preprocessing and max_side < 1300:
        factor = min(2.0, 1600.0 / float(max_side))
        if factor > 1.05:
            steps.append(
                {
                    "name": "resolution_scaling",
                    "applied": True,
                    "reason": "",
                    "scope": "ocr_working_copy",
                    "factor": round(factor, 5),
                    "fromSize": [working_w, working_h],
                    "toSize": [int(round(working_w * factor)), int(round(working_h * factor))],
                    "note": "Only the OCR working copy is upscaled; geometry stays at source resolution and OCR boxes are mapped back.",
                }
            )
        else:
            steps.append(
                {
                    "name": "resolution_scaling",
                    "applied": False,
                    "reason": "computed OCR upscale factor <= 1.05",
                    "fromSize": [working_w, working_h],
                    "minSideThreshold": LOW_RES_MIN_SIDE_THRESHOLD,
                }
            )
    else:
        steps.append(
            {
                "name": "resolution_scaling",
                "applied": False,
                "reason": "long edge already >= 1300px"
                if allow_preprocessing
                else "disabled for this request",
                "scope": "ocr_working_copy",
                "fromSize": [working_w, working_h],
                "minSideThreshold": LOW_RES_MIN_SIDE_THRESHOLD,
            }
        )

    # 5) Skew estimation and deskew when confident.
    skew = _estimate_skew(image)
    if skew.get("applied") and allow_preprocessing:
        angle = float(skew["angleDeg"])
        current_h, current_w = image.shape[:2]
        affine = cv2.getRotationMatrix2D((current_w / 2.0, current_h / 2.0), angle, 1.0)
        background = _border_color(image)
        rotated = cv2.warpAffine(image, affine, (current_w, current_h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=background)
        mapper.apply_affine(affine, current_w, current_h)
        image = rotated
        steps.append(
            {
                "name": "skew_deskew",
                "applied": True,
                "reason": "",
                "method": "LSD dominant near-axis orientation + weighted histogram",
                "estimatedAngleDeg": round(angle, 3),
                "confidence": skew["confidence"],
                "support": skew["support"],
                "segments": skew["segments"],
                "note": "Rotated about the image center with the same canvas; geometry mapped back to the source.",
            }
        )
        skew["warning"] = True
    else:
        steps.append(
            {
                "name": "skew_deskew",
                "applied": False,
                "reason": skew.get("reason") or "skew correction is disabled",
                "estimatedAngleDeg": skew.get("angleDeg"),
                "confidence": skew.get("confidence"),
                "support": skew.get("support"),
                "segments": skew.get("segments"),
            }
        )

    # 6) Binarization / threshold availability.  Thresholding is kept as an
    #    analysis artifact; the main pipeline keeps grayscale/colour so that
    #    coloured room fills and anti-aliased strokes remain usable.
    gray_final = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    threshold_value, _ = cv2.threshold(gray_final, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    steps.append(
        {
            "name": "binarization",
            "applied": False,
            "available": True,
            "method": "Otsu",
            "threshold": int(round(float(threshold_value))),
            "reason": "available as an analysis artifact; the primary pipeline keeps grayscale/colour to preserve room fills",
        }
    )

    final_h, final_w = image.shape[:2]
    metrics.update(
        {
            "sourceSize": [width, height],
            "workingSize": [final_w, final_h],
            "skew": skew,
            "binarization": {"method": "Otsu", "threshold": int(round(float(threshold_value)))},
            "preprocessingApplied": [step["name"] for step in steps if step.get("applied")],
        }
    )
    return PreprocessResult(
        image=image,
        source_image=source_image,
        mapper=mapper,
        steps=steps,
        metrics=metrics,
        exif=exif,
        source_width=width,
        source_height=height,
    )
