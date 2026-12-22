#!/usr/bin/env python3
"""Run the Phase 0 raster parsing spike over the repeatable sample set."""
from __future__ import annotations

import datetime as dt
import html
import json
import time
from pathlib import Path

import cv2

from parse_floorplan import parse_image

ROOT = Path(__file__).resolve().parent
SAMPLES = ROOT / "samples"
EVIDENCE = ROOT / "evidence"

# Building/floor scope is provided by the upload UI in the product; for the
# benchmark it is supplied here explicitly rather than guessed from file names.
SCOPE = {
    "liwan-house.png": ("1F", 1),
    "liwan-house-skew-lowres.png": ("1F", 1),
    "wh2-floor-plan.png": ("2F", 2),
    "wh2-floor-plan-lowres.png": ("2F", 2),
    "jewelers-building.png": ("1F", 1),
    "jewelers-building-lowcontrast.png": ("1F", 1),
    "floor-plan-5.png": ("3F", 3),
    "floor-plan-5-no-legend.png": ("3F", 3),
    "12-3F-normal.png": ("3F", 3),
    "12-3F-missing-points.png": ("3F", 3),
    "12-3F-recognition-failed.png": ("3F", 3),
    "not-a-floorplan-ui.png": ("1F", 1),
    "invalid-noise.png": ("1F", 1),
}

RUN_IMAGES = list(SCOPE.keys())


def save_png(path: Path, image) -> None:
    """Encode in memory, then write with Python.

    OpenCV's Windows file writer intermittently returned False for freshly
    created long evidence paths in this environment; encoding to bytes and using
    the normal Python file path avoids that failure mode.
    """
    ok, buffer = cv2.imencode(".png", image)
    if not ok:
        raise RuntimeError(f"failed to encode {path}")
    path.parent.mkdir(parents=True, exist_ok=True)
    data = buffer.tobytes()
    last_error = None
    for _ in range(5):
        try:
            path.write_bytes(data)
            return
        except OSError as error:  # transient Windows file locks
            last_error = error
            time.sleep(0.12)
    raise RuntimeError(f"failed to write {path}: {last_error}")


def main() -> None:
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H-%M-%SZ")
    outdir = EVIDENCE / ("validation-" + stamp)
    (outdir / "json").mkdir(parents=True, exist_ok=True)
    (outdir / "overlay").mkdir(parents=True, exist_ok=True)
    (outdir / "plan").mkdir(parents=True, exist_ok=True)
    started = time.time()
    results = []
    by_file = {}
    for name in RUN_IMAGES:
        path = SAMPLES / name
        if not path.exists():
            results.append({"file": name, "skipped": "missing"})
            continue
        floor_id, level = SCOPE[name]
        try:
            output, diagnostics, overlay, reconstruction = parse_image(path, "12", floor_id, floor_id, level)
        except Exception as error:  # noqa: BLE001
            results.append({"file": name, "error": str(error)})
            continue
        stem = path.stem
        (outdir / "json" / (stem + ".json")).write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
        (outdir / "json" / (stem + ".diagnostics.json")).write_text(json.dumps(diagnostics, ensure_ascii=False, indent=2), encoding="utf-8")
        overlay_path = outdir / "overlay" / (stem + "-overlay.png")
        plan_path = outdir / "plan" / (stem + "-plan.png")
        save_png(overlay_path, overlay)
        save_png(plan_path, reconstruction)
        entry = {
            "file": name,
            "license": {
                "liwan-house.png": "Public domain", "liwan-house-skew-lowres.png": "Public domain",
                "jewelers-building.png": "Public domain", "jewelers-building-lowcontrast.png": "Public domain",
                "wh2-floor-plan.png": "CC BY-SA 3.0", "wh2-floor-plan-lowres.png": "CC BY-SA 3.0",
                "floor-plan-5.png": "CC BY-SA 4.0", "floor-plan-5-no-legend.png": "CC BY-SA 4.0",
            }.get(name, "Project fixture / screenshot"),
            "status": output["status"],
            "note": "not in this raster-only spike" if name in {"vector-3f-demo.svg", "multi-floor-two-page.pdf"} else "",
            "diagnostics": diagnostics,
            "licenseFromManifest": next((i.get("license") for i in json.loads((ROOT / "sample-manifest.json").read_text(encoding="utf-8"))["items"] if i["file"] == name), None),
            "parserOutput": "json/" + stem + ".json",
            "overlay": "overlay/" + stem + "-overlay.png",
            "plan": "plan/" + stem + "-plan.png",
            "sourceSha256": output["source"]["sha256"],
            "sourceKind": output["source"]["kind"],
        }
        results.append(entry)
        by_file[name] = entry

    # The old fixed parser returned "recognition failed" from the filename.
    # These two inputs are byte-identical; a content-only parser must produce
    # equivalent results.
    duplicate_check = None
    if "12-3F-normal.png" in by_file and "12-3F-recognition-failed.png" in by_file:
        a, b = by_file["12-3F-normal.png"], by_file["12-3F-recognition-failed.png"]
        duplicate_check = {
            "normalSha": a["sourceSha256"],
            "failedSha": b["sourceSha256"],
            "sameContent": a["sourceSha256"] == b["sourceSha256"],
            "sameStatus": a["status"] == b["status"],
            "sameSpaceCount": a["diagnostics"]["spaceCount"] == b["diagnostics"]["spaceCount"],
            "sameElevatorCount": len(a["diagnostics"]["elevatorCandidates"]) == len(b["diagnostics"]["elevatorCandidates"]),
            "note": "The old fixed-sample parser used the filename to return RECOGNITION_FAILED; that is not a content-based recognition result."
        }

    real_checks = []
    def check(name: str, predicate: bool, description: str) -> None:
        real_checks.append({"file": name, "pass": bool(predicate), "description": description})

    if "liwan-house.png" in by_file:
        e = by_file["liwan-house.png"]
        check("liwan-house.png", e["status"] == "points_missing", "real irregular historical B/W plan has structure and no lift candidates")
        check("liwan-house.png", e["diagnostics"]["spaceCount"] >= 5, "marker-seeded rooms/porticos were found")
    if "wh2-floor-plan.png" in by_file:
        e = by_file["wh2-floor-plan.png"]
        check("wh2-floor-plan.png", e["diagnostics"]["spaceCount"] >= 8, "real colored plan produces room candidates")
    if "jewelers-building.png" in by_file:
        e = by_file["jewelers-building.png"]
        check("jewelers-building.png", len(e["diagnostics"]["elevatorCandidates"]) >= 3, "real scanned plan finds the elevator bank")
        check("jewelers-building.png", any(c["type"] == "x_symbol" for c in e["diagnostics"]["elevatorCandidates"]), "elevator candidates came from crossing-line symbols, not filename")
    if "12-3F-normal.png" in by_file:
        e = by_file["12-3F-normal.png"]
        check("12-3F-normal.png", len(e["diagnostics"]["elevatorCandidates"]) == 2, "demo has two lift-door candidates")
    if "12-3F-missing-points.png" in by_file:
        e = by_file["12-3F-missing-points.png"]
        check("12-3F-missing-points.png", len(e["diagnostics"]["elevatorCandidates"]) == 0, "demo without lift doors yields no elevator candidates")
    if "invalid-noise.png" in by_file:
        e = by_file["invalid-noise.png"]
        check("invalid-noise.png", e["status"] in {"recognition_failed", "points_missing"}, "non-plan noise is not accepted as a publishable map")
    if "not-a-floorplan-ui.png" in by_file:
        e = by_file["not-a-floorplan-ui.png"]
        check("not-a-floorplan-ui.png", e["status"] != "ok", "UI screenshot is not accepted as a clean recognition result")

    report = {
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "scope": "RapideLoop Phase 0 raster PNG/scan parser spike",
        "parser": "rl-floorplan-cv 0.1.0",
        "elapsedSeconds": round(time.time() - started, 2),
        "results": results,
        "duplicateIdentityCheck": duplicate_check,
        "checks": real_checks,
        "limitations": [
            "This is a deterministic CV/OCR baseline, not a production semantic parser.",
            "No filename or fixed-sample answer is used; identical bytes must yield equivalent results.",
            "Scale is not detected in this baseline; metric fields remain marked scaleKnown=false.",
            "Room regions are candidate polygons from color fills or marker-based watershed and require review.",
            "Elevator X-symbols and dark door rectangles are heuristic candidates; labels and device binding need review.",
            "Arbitrary low-quality photos can fail; failure must be explainable, not silently accepted.",
            "Vector PDF/SVG/DXF/IFC and multi-page PDF are in the target stack but are outside this specific raster spike."
        ]
    }
    (outdir / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    # Small human-readable gallery for review.
    cards = []
    for entry in results:
        if "error" in entry:
            cards.append(f"<article><h2>{html.escape(entry['file'])}</h2><pre>{html.escape(entry['error'])}</pre></article>")
            continue
        d = entry["diagnostics"]
        cards.append(
            "<article><h2>" + html.escape(entry["file"]) + "</h2>"
            + "<p><b>" + html.escape(entry["status"]) + "</b> · " + str(d["dimensions"][0]) + "×" + str(d["dimensions"][1])
            + " · spaces " + str(d["spaceCount"]) + " (" + html.escape(d["spaceMethod"]) + ") · walls " + str(d["wallCount"])
            + " · elevator candidates " + str(len(d["elevatorCandidates"])) + " · " + str(d["durationSeconds"]) + "s</p>"
            + "<div class='pair'><a href='" + entry["overlay"] + "'><img src='" + entry["overlay"] + "' alt='overlay'></a>"
            + "<a href='" + entry["plan"] + "'><img src='" + entry["plan"] + "' alt='reconstructed plan'></a></div>"
            + "<p class='meta'>OCR " + str(d["ocrCount"]) + " · " + html.escape(entry.get("licenseFromManifest") or entry["license"]) + "</p></article>"
        )
    gallery = """<!doctype html><html lang="zh"><meta charset="utf-8"><title>RapideLoop Phase 0 parser spike</title>
<style>body{margin:24px;background:#f3f0ea;color:#1d2438;font:14px/1.5 system-ui,'Microsoft YaHei',sans-serif}h1{font-size:28px}h2{font-size:15px;margin:18px 0 4px}article{background:#fffefc;border:1px solid #dce1e7;border-radius:14px;padding:14px;margin:16px 0}.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}.pair img{width:100%;height:auto;background:#fff;border:1px solid #dce1e7;border-radius:8px}.meta{color:#59657b;font-size:12px}pre{white-space:pre-wrap}</style>
<h1>RapideLoop Phase 0 · 任意 PNG 识别管线技术验证</h1><p>识别只依赖图像内容，不使用文件名。房间/电梯候选均需在校对页确认。</p>""" + "".join(cards) + "</html>"
    (outdir / "index.html").write_text(gallery, encoding="utf-8")
    print(json.dumps({"outdir": str(outdir), "elapsedSeconds": report["elapsedSeconds"], "checks": real_checks, "duplicateIdentityCheck": duplicate_check, "statuses": {e["file"]: e.get("status") for e in results if "error" not in e}}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
