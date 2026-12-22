"""Build the Phase 0 repeatable floor-plan sample set.

The two public-domain plans (Liwan House, Jewelers Building) and two CC BY-SA plans
(White House 2F, library Level 5) are used only as validation inputs. See SOURCES.md.
"""
from __future__ import annotations

import json
import math
import random
import shutil
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent
SAMPLES = ROOT / "samples"


def rgb(name: str) -> Image.Image:
    return Image.open(SAMPLES / name).convert("RGB")


def save_png(image: Image.Image, name: str, dpi: tuple[int, int] = (144, 144)) -> None:
    image.save(SAMPLES / name, format="PNG", dpi=dpi)


def add_noise(image: Image.Image, strength: float) -> Image.Image:
    arr = np.asarray(image).astype(np.int16)
    rng = np.random.default_rng(20261222)
    noise = rng.normal(0, strength, arr.shape[:2])[..., None]
    arr = np.clip(arr + noise, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGB")


def skew(image: Image.Image, degrees: float, scale: float) -> Image.Image:
    arr = np.asarray(image)
    h, w = arr.shape[:2]
    matrix = cv2.getRotationMatrix2D((w / 2, h / 2), degrees, 1.0)
    rotated = cv2.warpAffine(arr, matrix, (w, h), flags=cv2.INTER_CUBIC, borderValue=(255, 255, 255))
    out = Image.fromarray(rotated, "RGB")
    return out.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)


def create_vector_svg() -> None:
    # Structural vector fixture used to prove the vector path; not a real building.
    svg = """<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="760" viewBox="0 0 1200 760">
  <rect width="1200" height="760" fill="#fffefc"/>
  <g fill="#f4f7fc" stroke="#1d2438" stroke-width="6" stroke-linejoin="round">
    <rect x="80" y="80" width="1040" height="600"/>
    <rect x="80" y="80" width="250" height="180"/>
    <rect x="330" y="80" width="300" height="180"/>
    <rect x="630" y="80" width="490" height="180"/>
    <rect x="80" y="430" width="340" height="250"/>
    <rect x="780" y="430" width="340" height="250"/>
  </g>
  <g fill="#e9eefb" stroke="#4b55bf" stroke-width="4">
    <rect x="80" y="260" width="1040" height="170"/>
  </g>
  <g fill="#2d3a66">
    <rect x="430" y="280" width="100" height="135"/>
    <rect x="670" y="280" width="100" height="135"/>
  </g>
  <g fill="#fffefc">
    <rect x="478" y="288" width="4" height="119"/>
    <rect x="718" y="288" width="4" height="119"/>
  </g>
  <g fill="#1d2438" font-family="sans-serif" font-size="24">
    <text x="170" y="170">Office A</text>
    <text x="400" y="170">Service</text>
    <text x="800" y="170">Waiting Hall</text>
    <text x="150" y="560">Office B</text>
    <text x="850" y="560">Meeting</text>
    <text x="470" y="240" font-size="18">Lift A</text>
    <text x="710" y="240" font-size="18">Lift B</text>
    <text x="500" y="380" font-size="18">Public Corridor</text>
  </g>
</svg>
"""
    (SAMPLES / "vector-3f-demo.svg").write_text(svg, encoding="utf-8")


def main() -> None:
    SAMPLES.mkdir(parents=True, exist_ok=True)
    (SAMPLES / "archive").mkdir(exist_ok=True)
    for name in ["liwan-house.png", "wh2-floor-plan.png", "floor-plan-5.png", "jewelers-building.png"]:
        img = rgb(name)
        save_png(img, name)

    liwan = rgb("liwan-house.png")
    liwan_skew = add_noise(skew(liwan, 3.8, 0.62).filter(ImageFilter.GaussianBlur(0.45)), 2.6)
    save_png(liwan_skew, "liwan-house-skew-lowres.png")

    wh2 = rgb("wh2-floor-plan.png")
    wh2_low = add_noise(wh2.resize((int(wh2.width * 0.55), int(wh2.height * 0.55)), Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(0.5)), 2.0)
    save_png(wh2_low, "wh2-floor-plan-lowres.png")

    library = rgb("floor-plan-5.png")
    # The right-hand legend is intentionally removed for the "missing legend" stress case.
    library_no_legend = library.crop((0, 0, 1450, library.height))
    library_no_legend = add_noise(library_no_legend.resize((int(library_no_legend.width * 0.58), int(library_no_legend.height * 0.58)), Image.Resampling.LANCZOS), 1.8)
    save_png(library_no_legend, "floor-plan-5-no-legend.png")

    jewelers = rgb("jewelers-building.png")
    arr = np.asarray(jewelers).astype(np.float32)
    arr = np.clip((arr - 128) * 0.72 + 145, 0, 255).astype(np.uint8)
    jewelers_lowcontrast = Image.fromarray(arr, "RGB").filter(ImageFilter.GaussianBlur(0.35))
    save_png(jewelers_lowcontrast, "jewelers-building-lowcontrast.png")

    # Current authored fixture for known elevator geometry.
    shutil.copyfile(ROOT.parent.parent / "output/S3/product/samples/12-3F-normal.png", SAMPLES / "12-3F-normal.png")
    shutil.copyfile(ROOT.parent.parent / "output/S3/product/samples/12-3F-missing-points.png", SAMPLES / "12-3F-missing-points.png")
    # The old fixed parser used this filename to fake recognition failure; the file is byte-identical to 12-3F-normal.png.
    shutil.copyfile(ROOT.parent.parent / "output/S3/product/samples/12-3F-recognition-failed.png", SAMPLES / "12-3F-recognition-failed.png")
    create_vector_svg()

    rng = np.random.default_rng(20261222)
    noise = rng.integers(0, 256, (420, 620, 3), dtype=np.uint8)
    save_png(Image.fromarray(noise, "RGB"), "invalid-noise.png")

    # A non-plan screenshot is a repeatable "not a drawing" failure input.
    screenshot = Image.open(ROOT.parent.parent / "高保真/正常状态.png").convert("RGB")
    save_png(screenshot.resize((960, 540), Image.Resampling.LANCZOS), "not-a-floorplan-ui.png")

    # A two-page multi-floor PDF from two real plans (image pages, one floor per page).
    page1 = rgb("liwan-house.png")
    page2 = rgb("wh2-floor-plan.png")
    page1.save(SAMPLES / "multi-floor-two-page.pdf", "PDF", save_all=True, append_images=[page2], resolution=144.0)

    manifest = {
        "schemaVersion": "0.1.0",
        "dataset": "Phase 0 real/irregular floor-plan validation set",
        "generatedAt": "2026-12-22",
        "items": [
            {"id": "liwan-house", "file": "liwan-house.png", "kind": "real_scan_clean", "source": "Wikimedia Commons", "license": "Public domain", "expected": "irregular historical house, black-line structure, room labels"},
            {"id": "wh2-floor-plan", "file": "wh2-floor-plan.png", "kind": "real_color_plan", "source": "Wikimedia Commons", "license": "CC BY-SA 3.0", "expected": "colored rooms, thick walls, labels, oval room"},
            {"id": "jewelers-building", "file": "jewelers-building.png", "kind": "real_scanned_plan", "source": "Wikimedia Commons", "license": "Public domain", "expected": "low-resolution scan with elevator bank and hatching"},
            {"id": "floor-plan-5", "file": "floor-plan-5.png", "kind": "real_color_plan", "source": "Wikimedia Commons", "license": "CC BY-SA 4.0", "expected": "irregular modern library plan, furniture, legend, dense symbols"},
            {"id": "12-3f-normal", "file": "12-3F-normal.png", "kind": "authored_fixture", "source": "RapideLoop", "license": "Project fixture", "expected": "clean demo plan with two lift doors"},
            {"id": "12-3f-missing-points", "file": "12-3F-missing-points.png", "kind": "authored_fixture", "source": "RapideLoop", "license": "Project fixture", "expected": "same plan without lift door points"},
            {"id": "12-3f-recognition-failed", "file": "12-3F-recognition-failed.png", "kind": "duplicate_identity", "source": "RapideLoop", "license": "Project fixture", "expected": "byte-identical to 12-3F-normal.png; generic parser must not use the filename to fake failure"},
            {"id": "vector-3f-demo", "file": "vector-3f-demo.svg", "kind": "authored_vector", "source": "RapideLoop", "license": "Project fixture", "expected": "vector rooms, corridor, two lift doors"},
            {"id": "liwan-house-skew-lowres", "file": "liwan-house-skew-lowres.png", "kind": "stress_variant", "source": "derived from Liwan House", "license": "Public domain", "expected": "skewed, low-resolution, noisy"},
            {"id": "wh2-lowres", "file": "wh2-floor-plan-lowres.png", "kind": "stress_variant", "source": "derived from WH2FloorPlan", "license": "CC BY-SA 3.0", "expected": "low-resolution, blurred"},
            {"id": "floor-plan-5-no-legend", "file": "floor-plan-5-no-legend.png", "kind": "stress_variant", "source": "derived from Floor plan 5", "license": "CC BY-SA 4.0", "expected": "missing legend, cropped, low-resolution"},
            {"id": "jewelers-lowcontrast", "file": "jewelers-building-lowcontrast.png", "kind": "stress_variant", "source": "derived from Jewelers Building plan", "license": "Public domain", "expected": "low contrast scan"},
            {"id": "not-a-floorplan-ui", "file": "not-a-floorplan-ui.png", "kind": "negative", "source": "RapideLoop UI screenshot", "license": "Project screenshot", "expected": "should fail as not a floor plan"},
            {"id": "invalid-noise", "file": "invalid-noise.png", "kind": "negative", "source": "generated noise", "license": "Project fixture", "expected": "should fail as not a floor plan"},
            {"id": "multi-floor-two-page", "file": "multi-floor-two-page.pdf", "kind": "multi_floor", "source": "Liwan House + WH2FloorPlan", "license": "Public domain + CC BY-SA 3.0", "expected": "two pages, one floor per page"}
        ],
        "notes": [
            "The first four files are real published floor plans; all labels are from the source images.",
            "Stress variants are derived and are intentionally distorted.",
            "The real plans' licenses and source links are recorded in SOURCES.md."
        ]
    }
    (ROOT / "sample-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
