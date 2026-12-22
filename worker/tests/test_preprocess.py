"""Preprocessing tests: EXIF, skew/deskew, CLAHE, denoise, mapping."""

from __future__ import annotations

import io
import sys
from pathlib import Path

import cv2
import numpy as np
import pytest
from PIL import Image

WORKER_DIR = Path(__file__).resolve().parents[1]

sys.path.insert(0, str(WORKER_DIR))

from floorplan_worker.preprocess import (  # noqa: E402
    CoordinateMapper,
    decode_raster,
    preprocess_image,
)


def _info(width: int, height: int) -> dict:
    return {
        "rawPixelSize": [width, height],
        "pixelSize": [width, height],
        "exifOrientation": 1,
        "orientationApplied": False,
    }


def _grid_image(width: int = 600, height: int = 400) -> np.ndarray:
    image = np.full((height, width, 3), 255, np.uint8)
    for x in range(50, width - 49, 50):
        cv2.line(image, (x, 40), (x, height - 40), (0, 0, 0), 2)
    for y in range(40, height - 39, 40):
        cv2.line(image, (50, y), (width - 50, y), (0, 0, 0), 2)
    return image


def _step(result, name: str) -> dict:
    return next(step for step in result.steps if step["name"] == name)


def test_exif_orientation_is_applied_and_recorded():
    image = Image.new("RGB", (40, 20), (255, 0, 0))
    exif = Image.Exif()
    exif[274] = 6  # rotate 90 degrees clockwise on display
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", exif=exif.tobytes())
    data = buffer.getvalue()
    bgr, info = decode_raster(data)
    assert info["exifOrientation"] == 6
    assert info["orientationApplied"] is True
    assert info["rawPixelSize"] == [40, 20]
    assert info["pixelSize"] == [20, 40]
    assert bgr.shape[:2] == (40, 20)
    result = preprocess_image(bgr, info)
    step = _step(result, "exif_orientation")
    assert step["applied"] is True
    assert step["exifOrientation"] == 6


def test_skew_is_detected_and_deskewed_back_to_axis_alignment():
    upright = _grid_image()
    height, width = upright.shape[:2]
    rotated = cv2.warpAffine(
        upright,
        cv2.getRotationMatrix2D((width / 2, height / 2), -4.0, 1.0),
        (width, height),
        borderValue=(255, 255, 255),
    )
    result = preprocess_image(rotated, _info(width, height))
    skew_step = _step(result, "skew_deskew")
    assert skew_step["applied"] is True
    assert 3.0 <= abs(float(skew_step["estimatedAngleDeg"])) <= 5.0
    assert skew_step["confidence"] >= 0.55
    # The corrected image should be nearly axis-aligned again.
    residual = preprocess_image(result.image, _info(result.image.shape[1], result.image.shape[0]))
    assert _step(residual, "skew_deskew")["applied"] is False
    assert result.metrics["preprocessingApplied"][-1] == "skew_deskew"


def test_low_contrast_triggers_clahe_and_is_recorded():
    low = np.full((200, 300, 3), 170, np.uint8)
    for x in range(20, 281, 20):
        cv2.line(low, (x, 20), (x, 180), (80, 80, 80), 2)
    result = preprocess_image(low, _info(300, 200))
    step = _step(result, "contrast_clahe")
    assert step["applied"] is True
    assert step["method"] == "CLAHE on LAB-L"
    assert "contrast_clahe" in result.metrics["preprocessingApplied"]


def test_noisy_input_triggers_denoise():
    rng = np.random.default_rng(0)
    noisy = np.clip(rng.normal(180, 30, size=(160, 220, 3)), 0, 255).astype(np.uint8)
    result = preprocess_image(noisy, _info(220, 160))
    assert _step(result, "denoise")["applied"] is True
    assert result.metrics["noiseEstimate"] > 18.0
    assert "denoise" in result.metrics["preprocessingApplied"]


def test_clean_authored_input_skips_optional_steps_with_reasons():
    result = preprocess_image(_grid_image(1600, 900), _info(1600, 900))
    for name in ("perspective_correction", "denoise", "contrast_clahe", "resolution_scaling", "skew_deskew"):
        step = _step(result, name)
        assert step["applied"] is False
        assert step["reason"]
    binarization = _step(result, "binarization")
    assert binarization["available"] is True
    assert binarization["applied"] is False
    assert "threshold" in binarization


def test_perspective_correction_when_confident():
    page = np.full((400, 600, 3), 255, np.uint8)
    cv2.rectangle(page, (40, 40), (560, 360), (0, 0, 0), 6)
    for x in range(120, 520, 80):
        cv2.line(page, (x, 40), (x, 360), (0, 0, 0), 2)
    source = np.float32([[0, 0], [599, 0], [599, 399], [0, 399]])
    destination = np.float32([[80, 20], [540, 60], [580, 380], [30, 360]])
    transform = cv2.getPerspectiveTransform(source, destination)
    warped = cv2.warpPerspective(page, transform, (620, 420), borderValue=(255, 255, 255))
    result = preprocess_image(warped, _info(620, 420))
    step = _step(result, "perspective_correction")
    assert step["applied"] is True
    assert step["angleDeviationDeg"] >= 6.0
    assert result.metrics["workingSize"] != result.metrics["sourceSize"]
    assert result.mapper.source_width == 620 and result.mapper.source_height == 420


def test_coordinate_mapper_inverse_mapping_and_scale_composition():
    mapper = CoordinateMapper.identity(1000, 800)
    mapper.apply_scale(2.0, 2000, 1600)
    u, v = mapper.map_norm(0.25, 0.5)  # working 500,800 px -> source 250,400 px
    assert u == pytest.approx(0.25)
    assert v == pytest.approx(0.5)
    # Working-normalized coordinates are invariant under a uniform scale.
    assert mapper.map_box_norm(0.1, 0.2, 0.3, 0.4) == {"u0": 0.1, "v0": 0.2, "u1": 0.3, "v1": 0.4}


def test_binarization_threshold_is_available():
    image = _grid_image(300, 200)
    result = preprocess_image(image, _info(300, 200))
    step = _step(result, "binarization")
    assert step["available"] is True
    assert step["method"] == "Otsu"
    assert isinstance(step["threshold"], int)
