"""PDF parsing: direct PyMuPDF vector drawings when meaningful, otherwise
rasterize each page and run the generic raster pipeline.  Pages are never
silently dropped."""

from __future__ import annotations

import math
from typing import Any

import cv2
import numpy as np

from .errors import ParseInputError, UnsupportedInputError
from .model import FloorOutcome
from .preprocess import preprocess_image
from .raster import analyze_raster
from .vector_common import VectorScene, VectorShape, VectorText, build_vector_outcome


def _load_fitz():
    try:
        import pymupdf as fitz  # type: ignore[import-not-found]
    except Exception:  # noqa: BLE001
        try:
            import fitz  # type: ignore[import-not-found]
        except Exception as error:  # noqa: BLE001
            raise UnsupportedInputError(
                "OPTIONAL_DEPENDENCY_MISSING",
                "PDF support requires PyMuPDF (pymupdf), which is not installed in this worker environment.",
                details={"dependency": "pymupdf", "feature": "pdf"},
            ) from error
    return fitz


def _color255(value: Any) -> tuple[int, int, int] | None:
    if value is None:
        return None
    try:
        channels = list(value)
    except TypeError:
        return None
    if len(channels) < 3:
        return None
    return tuple(int(round(max(0.0, min(1.0, float(channel))) * 255)) for channel in channels[:3])  # type: ignore[return-value]


def _pt(point: Any) -> tuple[float, float]:
    if hasattr(point, "x") and hasattr(point, "y"):
        return (float(point.x), float(point.y))
    return (float(point[0]), float(point[1]))


def _rect_points(rect: Any) -> list[tuple[float, float]]:
    return [(float(rect.x0), float(rect.y0)), (float(rect.x1), float(rect.y0)), (float(rect.x1), float(rect.y1)), (float(rect.x0), float(rect.y1))]


def _quad_points(quad: Any) -> list[tuple[float, float]]:
    if all(hasattr(quad, name) for name in ("ul", "ur", "lr", "ll")):
        return [_pt(quad.ul), _pt(quad.ur), _pt(quad.lr), _pt(quad.ll)]
    values = [_pt(value) for value in quad]
    return values[:4]


def _bezier_points(p0: tuple[float, float], p1: tuple[float, float], p2: tuple[float, float], p3: tuple[float, float], steps: int = 10) -> list[tuple[float, float]]:
    points: list[tuple[float, float]] = []
    for index in range(1, steps + 1):
        t = index / steps
        mt = 1.0 - t
        x = mt ** 3 * p0[0] + 3 * mt ** 2 * t * p1[0] + 3 * mt * t ** 2 * p2[0] + t ** 3 * p3[0]
        y = mt ** 3 * p0[1] + 3 * mt ** 2 * t * p1[1] + 3 * mt * t ** 2 * p2[1] + t ** 3 * p3[1]
        points.append((x, y))
    return points


def _drawing_significance(drawings: list[dict[str, Any]], page_area: float, has_images: bool) -> int:
    significant = 0
    for drawing in drawings:
        rect = drawing.get("rect")
        area_ratio = 0.0
        if rect is not None:
            area_ratio = float(rect.width * rect.height) / max(1.0, page_area)
        fill = drawing.get("fill")
        color = drawing.get("color")
        width = float(drawing.get("width") or 0.0)
        if fill is not None and area_ratio > 0.9 and color is None:
            continue
        if color is not None and width > 0:
            significant += 1
        elif fill is not None and area_ratio > 0.002:
            significant += 1
        elif not has_images and drawing.get("items"):
            significant += 1
    return significant


def _scene_from_vector_page(page: Any) -> VectorScene:
    rect = page.rect
    width, height = float(rect.width), float(rect.height)
    scene = VectorScene(width=width, height=height)
    scene.stats = {"drawingCount": 0, "imageCount": len(page.get_images(full=True))}
    drawings = page.get_drawings()
    scene.stats["drawingCount"] = len(drawings)
    tolerance = 0.25

    for drawing in drawings:
        fill = _color255(drawing.get("fill"))
        stroke = _color255(drawing.get("color"))
        stroke_width = float(drawing.get("width") or 0.0)
        items = drawing.get("items") or []
        chains: list[dict[str, Any]] = []
        current_points: list[tuple[float, float]] = []
        current_curved = False

        def flush() -> None:
            nonlocal current_points, current_curved
            if len(current_points) >= 2:
                closed = (
                    math.hypot(current_points[0][0] - current_points[-1][0], current_points[0][1] - current_points[-1][1]) <= 0.5
                    or (fill is not None)
                )
                points = current_points[:-1] if closed and len(current_points) > 2 else list(current_points)
                scene.shapes.append(
                    VectorShape(
                        points=points,
                        closed=bool(closed),
                        fill=fill,
                        stroke=stroke,
                        stroke_width=stroke_width,
                        curved=current_curved,
                        element="pdf-path",
                    )
                )
            current_points = []
            current_curved = False

        for item in items:
            if not item:
                continue
            kind = item[0]
            if kind == "re":
                flush()
                scene.shapes.append(
                    VectorShape(
                        points=_rect_points(item[1]),
                        closed=True,
                        fill=fill,
                        stroke=stroke,
                        stroke_width=stroke_width,
                        element="pdf-rect",
                    )
                )
                continue
            if kind == "qu":
                flush()
                scene.shapes.append(
                    VectorShape(
                        points=_quad_points(item[1]),
                        closed=True,
                        fill=fill,
                        stroke=stroke,
                        stroke_width=stroke_width,
                        element="pdf-quad",
                    )
                )
                continue
            if kind in ("l", "c"):
                if kind == "l":
                    p0, p1 = _pt(item[1]), _pt(item[2])
                    segment_points = [p0, p1]
                else:
                    p0, p1, p2, p3 = _pt(item[1]), _pt(item[2]), _pt(item[3]), _pt(item[4])
                    segment_points = [p0] + _bezier_points(p0, p1, p2, p3)
                    current_curved = True
                    scene.curve_approximated = True
                if current_points and math.hypot(current_points[-1][0] - segment_points[0][0], current_points[-1][1] - segment_points[0][1]) <= tolerance:
                    current_points.extend(segment_points[1:])
                else:
                    flush()
                    current_points = list(segment_points)
        flush()

    # Text: group spans per line, keep the line bbox (PDF coordinates).
    try:
        text_dict = page.get_text("dict")
    except Exception:  # noqa: BLE001
        text_dict = {"blocks": []}
    for block in text_dict.get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            spans = line.get("spans", [])
            text = " ".join("".join(span.get("text", "") for span in spans).split())
            if not text:
                continue
            bbox = line.get("bbox") or [0, 0, 0, 0]
            x0, y0, x1, y1 = [float(value) for value in bbox]
            size = max([float(span.get("size") or 12.0) for span in spans] or [12.0])
            scene.texts.append(
                VectorText(
                    text=text,
                    center=((x0 + x1) / 2.0, (y0 + y1) / 2.0),
                    bbox=(x0, y0, x1, y1),
                    size=size,
                    score=0.95,
                )
            )
    return scene


def _raster_zoom(doc: Any, page: Any) -> float:
    page_rect = page.rect
    page_w = max(1.0, float(page_rect.width))
    page_h = max(1.0, float(page_rect.height))
    zoom = 2.0
    best = 0.0
    for image in page.get_images(full=True):
        try:
            info = doc.extract_image(image[0])
            w = float(info.get("width") or 0)
            h = float(info.get("height") or 0)
            best = max(best, w / page_w, h / page_h)
        except Exception:  # noqa: BLE001
            continue
    if best > 0:
        zoom = best
    else:
        zoom = max(1.5, min(3.0, 1600.0 / max(page_w, page_h)))
    return float(max(1.0, min(3.0, zoom)))


def _page_identity(base_floor_id: str, base_floor_name: str, base_level: int, page_number: int, total_pages: int) -> tuple[str, str, int]:
    if total_pages <= 1 or page_number == 1:
        return base_floor_id, base_floor_name, base_level
    return f"{base_floor_id}-p{page_number}", f"{base_floor_name} (page {page_number})", base_level + (page_number - 1)


def recognize_pdf(
    data: bytes,
    *,
    building_id: str,
    floor_id: str,
    floor_name: str,
    level: int,
    file_name: str,
) -> tuple[list[FloorOutcome], dict[str, Any]]:
    fitz = _load_fitz()
    try:
        doc = fitz.open(stream=data, filetype="pdf")
    except Exception as error:  # noqa: BLE001
        raise ParseInputError("PDF_PARSE_FAILED", f"PDF could not be opened: {error}") from error
    try:
        if getattr(doc, "needs_pass", False):
            raise ParseInputError("PDF_ENCRYPTED", "The PDF is encrypted and cannot be read by this worker.")
        page_count = int(doc.page_count)
        if page_count <= 0:
            raise ParseInputError("PDF_EMPTY", "The PDF contains no pages.")
        outcomes: list[FloorOutcome] = []
        pages_diagnostics: list[dict[str, Any]] = []
        for page_index in range(page_count):
            page_number = page_index + 1
            try:
                page = doc.load_page(page_index)
                page_rect = page.rect
                drawings = page.get_drawings()
                has_images = bool(page.get_images(full=True))
                page_area = max(1.0, float(page_rect.width) * float(page_rect.height))
                significant = _drawing_significance(drawings, page_area, has_images)
                use_vector = (int(getattr(page, "rotation", 0)) % 360 == 0) and (
                    significant >= 2 or (significant >= 1 and not has_images)
                )
                page_floor_id, page_floor_name, page_level = _page_identity(floor_id, floor_name, level, page_number, page_count)
                if use_vector:
                    scene = _scene_from_vector_page(page)
                    outcome = build_vector_outcome(
                        scene,
                        building_id=building_id,
                        floor_id=page_floor_id,
                        floor_name=page_floor_name,
                        level=page_level,
                        file_name=file_name,
                        page=page_number,
                        format_label="pdf",
                        extra_warnings=[],
                    )
                    page_diag = {
                        "page": page_number,
                        "usedVector": True,
                        "width": round(float(scene.width), 4),
                        "height": round(float(scene.height), 4),
                        "drawingCount": len(drawings),
                        "imageCount": len(page.get_images(full=True)),
                        "significantDrawings": significant,
                        "status": outcome.status,
                    }
                else:
                    zoom = _raster_zoom(doc, page)
                    pixmap = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
                    samples = np.frombuffer(pixmap.samples, dtype=np.uint8).reshape(pixmap.height, pixmap.width, pixmap.n)
                    if pixmap.n == 1:
                        bgr = cv2.cvtColor(samples, cv2.COLOR_GRAY2BGR)
                    elif pixmap.n == 4:
                        bgr = cv2.cvtColor(samples, cv2.COLOR_RGBA2BGR)
                    else:
                        bgr = cv2.cvtColor(samples, cv2.COLOR_RGB2BGR)
                    exif_info = {
                        "rawPixelSize": [int(pixmap.width), int(pixmap.height)],
                        "pixelSize": [int(pixmap.width), int(pixmap.height)],
                        "exifOrientation": 1,
                        "orientationApplied": False,
                        "decodedFormat": "pdf-page-render",
                    }
                    preprocessed = preprocess_image(bgr, exif_info)
                    outcome = analyze_raster(
                        preprocessed.image,
                        preprocessed,
                        building_id=building_id,
                        floor_id=page_floor_id,
                        floor_name=page_floor_name,
                        level=page_level,
                        file_name=file_name,
                        page=page_number,
                    )
                    page_diag = {
                        "page": page_number,
                        "usedVector": False,
                        "width": outcome.width,
                        "height": outcome.height,
                        "renderZoom": round(zoom, 4),
                        "drawingCount": len(drawings),
                        "imageCount": len(page.get_images(full=True)),
                        "significantDrawings": significant,
                        "status": outcome.status,
                    }
                outcomes.append(outcome)
                pages_diagnostics.append(page_diag)
            except (ParseInputError, UnsupportedInputError):
                raise
            except Exception as error:  # noqa: BLE001
                raise ParseInputError(
                    "PDF_PAGE_PARSE_FAILED",
                    f"PDF page {page_number} could not be parsed: {error}",
                    details={"page": page_number, "pageCount": page_count},
                ) from error
        diagnostics = {
            "pageCount": page_count,
            "pages": pages_diagnostics,
        }
        return outcomes, diagnostics
    finally:
        try:
            doc.close()
        except Exception:  # noqa: BLE001
            pass


def has_pdf_dependency() -> bool:
    try:
        _load_fitz()
        return True
    except UnsupportedInputError:
        return False
