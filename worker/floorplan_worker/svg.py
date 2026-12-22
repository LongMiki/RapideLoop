"""Direct SVG parsing (ElementTree + optional svgpathtools for `path`)."""

from __future__ import annotations

import math
import re
import xml.etree.ElementTree as ET
from typing import Any

import numpy as np
from PIL import ImageColor

from .errors import ParseInputError
from .vector_common import VectorScene, VectorShape, VectorText

SHAPE_TAGS = {"rect", "circle", "ellipse", "line", "polyline", "polygon", "path"}
TEXT_TAGS = {"text"}
SKIP_TAGS = {"defs", "symbol", "clipPath", "mask", "pattern", "marker", "metadata", "title", "desc", "style", "script", "linearGradient", "radialGradient", "filter"}
UNSUPPORTED_TAGS = {"image", "use", "foreignObject"}

_NUMBER_RE = re.compile(r"[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?")


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1] if "}" in tag else tag


def _numbers(text: str | None) -> list[float]:
    if not text:
        return []
    return [float(value) for value in _NUMBER_RE.findall(text)]


def _parse_length(text: str | None, default: float = 0.0) -> float:
    if not text:
        return default
    match = _NUMBER_RE.search(str(text))
    return float(match.group(0)) if match else default


def _parse_color(value: str | None) -> tuple[int, int, int] | None:
    if value is None:
        return None
    text = value.strip().lower()
    if text in ("", "none", "transparent", "currentcolor", "inherit"):
        return None
    if text.startswith("#"):
        if len(text) == 4:
            text = "#" + "".join(ch * 2 for ch in text[1:])
        if len(text) == 7:
            try:
                return (int(text[1:3], 16), int(text[3:5], 16), int(text[5:7], 16))
            except ValueError:
                return None
        return None
    if text.startswith("rgb"):
        nums = _numbers(text)
        if len(nums) >= 3:
            return (int(max(0, min(255, nums[0]))), int(max(0, min(255, nums[1]))), int(max(0, min(255, nums[2]))))
        return None
    try:
        rgb = ImageColor.getrgb(text)
        return tuple(int(c) for c in rgb[:3])  # type: ignore[return-value]
    except Exception:  # noqa: BLE001
        return None


def _parse_style(element: ET.Element, parent: dict[str, Any]) -> dict[str, Any]:
    style = dict(parent)
    style.setdefault("fill", (0, 0, 0))
    style.setdefault("stroke", None)
    style.setdefault("stroke-width", 1.0)
    style.setdefault("font-size", 12.0)
    style.setdefault("text-anchor", "start")
    style.setdefault("display", "inline")
    style.setdefault("visibility", "visible")
    style.setdefault("opacity", 1.0)

    declarations: dict[str, str] = {}
    raw_style = element.attrib.get("style")
    if raw_style:
        for part in raw_style.split(";"):
            if ":" in part:
                key, value = part.split(":", 1)
                declarations[key.strip().lower()] = value.strip()
    for key in ("fill", "stroke", "stroke-width", "font-size", "text-anchor", "display", "visibility", "opacity"):
        if key in element.attrib:
            declarations[key] = element.attrib[key]
    for key, value in declarations.items():
        if key == "fill":
            style["fill"] = _parse_color(value)
        elif key == "stroke":
            style["stroke"] = _parse_color(value)
        elif key == "stroke-width":
            style["stroke-width"] = _parse_length(value, 1.0)
        elif key == "font-size":
            style["font-size"] = _parse_length(value, 12.0)
        elif key == "text-anchor":
            style["text-anchor"] = value.strip().lower()
        elif key in ("display", "visibility"):
            style[key] = value.strip().lower()
        elif key == "opacity":
            try:
                style["opacity"] = max(0.0, min(1.0, float(value)))
            except ValueError:
                pass
    if style.get("display") == "none" or style.get("visibility") == "hidden":
        style["hidden"] = True
    return style


def _transform_matrix(text: str | None) -> np.ndarray:
    matrix = np.eye(3, dtype=np.float64)
    if not text:
        return matrix
    for name, args_text in re.findall(r"([A-Za-z]+)\s*\(([^)]*)\)", text):
        args = _numbers(args_text)
        local = np.eye(3, dtype=np.float64)
        if name == "matrix" and len(args) >= 6:
            a, b, c, d, e, f = args[:6]
            local = np.array([[a, c, e], [b, d, f], [0, 0, 1]], dtype=np.float64)
        elif name == "translate" and args:
            tx = args[0]
            ty = args[1] if len(args) > 1 else 0.0
            local = np.array([[1, 0, tx], [0, 1, ty], [0, 0, 1]], dtype=np.float64)
        elif name == "scale" and args:
            sx = args[0]
            sy = args[1] if len(args) > 1 else sx
            local = np.array([[sx, 0, 0], [0, sy, 0], [0, 0, 1]], dtype=np.float64)
        elif name == "rotate" and args:
            angle = math.radians(args[0])
            cos_a, sin_a = math.cos(angle), math.sin(angle)
            if len(args) >= 3:
                cx, cy = args[1], args[2]
                local = (
                    np.array([[1, 0, cx], [0, 1, cy], [0, 0, 1]], dtype=np.float64)
                    @ np.array([[cos_a, -sin_a, 0], [sin_a, cos_a, 0], [0, 0, 1]], dtype=np.float64)
                    @ np.array([[1, 0, -cx], [0, 1, -cy], [0, 0, 1]], dtype=np.float64)
                )
            else:
                local = np.array([[cos_a, -sin_a, 0], [sin_a, cos_a, 0], [0, 0, 1]], dtype=np.float64)
        elif name == "skewX" and args:
            local = np.array([[1, math.tan(math.radians(args[0])), 0], [0, 1, 0], [0, 0, 1]], dtype=np.float64)
        elif name == "skewY" and args:
            local = np.array([[1, 0, 0], [math.tan(math.radians(args[0])), 1, 0], [0, 0, 1]], dtype=np.float64)
        matrix = matrix @ local
    return matrix


def _apply(matrix: np.ndarray, point: tuple[float, float]) -> tuple[float, float]:
    vector = matrix @ np.array([point[0], point[1], 1.0], dtype=np.float64)
    return (float(vector[0]), float(vector[1]))


def _apply_points(matrix: np.ndarray, points: list[tuple[float, float]]) -> list[tuple[float, float]]:
    return [_apply(matrix, point) for point in points]


def _matrix_scale(matrix: np.ndarray) -> float:
    return max(1e-6, math.sqrt(abs(float(np.linalg.det(matrix[:2, :2])))))


def _parse_path_with_svgpathtools(d: str) -> tuple[list[tuple[list[tuple[float, float]], bool]], bool] | None:
    try:
        from svgpathtools import Line as SvgLine
        from svgpathtools import parse_path
    except Exception:  # noqa: BLE001
        return None
    try:
        path = parse_path(d)
    except Exception:  # noqa: BLE001
        return None
    result: list[tuple[list[tuple[float, float]], bool]] = []
    curved = False
    for subpath in path.continuous_subpaths():
        if len(subpath) == 0:
            continue
        points: list[tuple[float, float]] = [(float(subpath[0].start.real), float(subpath[0].start.imag))]
        for segment in subpath:
            if isinstance(segment, SvgLine):
                points.append((float(segment.end.real), float(segment.end.imag)))
            else:
                curved = True
                steps = 12
                for step in range(1, steps + 1):
                    point = segment.point(step / steps)
                    points.append((float(point.real), float(point.imag)))
        if len(points) >= 2 and math.hypot(points[0][0] - points[-1][0], points[0][1] - points[-1][1]) < 1e-6:
            points = points[:-1]
            closed = True
        else:
            closed = bool(subpath.isclosed())
        result.append((points, closed))
    return result, curved


def _parse_path_fallback(d: str) -> tuple[list[tuple[list[tuple[float, float]], bool]], bool] | None:
    """Small M/L/H/V/Z fallback when svgpathtools is unavailable."""
    tokens = re.findall(r"[MmLlHhVvZz]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?", d)
    subpaths: list[tuple[list[tuple[float, float]], bool]] = []
    current: list[tuple[float, float]] = []
    x = y = 0.0
    command = ""
    index = 0
    closed_last = False
    while index < len(tokens):
        token = tokens[index]
        if token.isalpha():
            command = token
            index += 1
            if command in "Zz":
                if current:
                    if math.hypot(current[0][0] - current[-1][0], current[0][1] - current[-1][1]) < 1e-6:
                        current = current[:-1]
                    subpaths.append((current, True))
                    current = []
                closed_last = True
            continue
        if command in ("M", "m"):
            if current:
                subpaths.append((current, False))
            if index + 1 >= len(tokens):
                break
            nx, ny = float(tokens[index]), float(tokens[index + 1])
            index += 2
            x, y = (nx, ny) if command == "M" else (x + nx, y + ny)
            current = [(x, y)]
            command = "L" if command == "M" else "l"
        elif command in ("L", "l"):
            if index + 1 >= len(tokens):
                break
            nx, ny = float(tokens[index]), float(tokens[index + 1])
            index += 2
            x, y = (nx, ny) if command == "L" else (x + nx, y + ny)
            current.append((x, y))
        elif command in ("H", "h"):
            nx = float(tokens[index])
            index += 1
            x = nx if command == "H" else x + nx
            current.append((x, y))
        elif command in ("V", "v"):
            ny = float(tokens[index])
            index += 1
            y = ny if command == "V" else y + ny
            current.append((x, y))
        else:
            # Unsupported command: stop this path rather than inventing geometry.
            return None
    if current:
        subpaths.append((current, closed_last))
    return subpaths, False


def _parse_points(text: str | None) -> list[tuple[float, float]]:
    nums = _numbers(text)
    return [(nums[i], nums[i + 1]) for i in range(0, len(nums) - 1, 2)]


def _estimate_text_bbox(text: str, x: float, y: float, size: float, anchor: str) -> tuple[float, float, float, float]:
    width = 0.0
    for ch in text:
        width += size * (1.0 if ord(ch) > 0x2E80 else 0.56)
    if anchor == "middle":
        x -= width / 2.0
    elif anchor == "end":
        x -= width
    return (x, y - 0.80 * size, x + width, y + 0.25 * size)


def parse_svg(data: bytes) -> VectorScene:
    try:
        root = ET.fromstring(data)
    except ET.ParseError as error:
        raise ParseInputError("SVG_PARSE_FAILED", f"SVG XML could not be parsed: {error}") from error
    local_root = _local(root.tag)
    if local_root.lower() != "svg":
        raise ParseInputError("SVG_PARSE_FAILED", "The XML root is not an <svg> element.")

    view_box = _numbers(root.attrib.get("viewBox")) if root.attrib.get("viewBox") else []
    if len(view_box) == 4 and view_box[2] > 0 and view_box[3] > 0:
        min_x, min_y, width, height = view_box
    else:
        width = _parse_length(root.attrib.get("width"), 0.0)
        height = _parse_length(root.attrib.get("height"), 0.0)
        min_x = min_y = 0.0
        if width <= 0 or height <= 0:
            width, height = 1000.0, 1000.0
            min_x = min_y = 0.0

    scene = VectorScene(width=float(width), height=float(height))
    scene.stats = {"viewBox": view_box or None, "widthAttr": root.attrib.get("width"), "heightAttr": root.attrib.get("height")}
    root_matrix = np.array([[1, 0, -min_x], [0, 1, -min_y], [0, 0, 1]], dtype=np.float64)
    counts: dict[str, int] = {}
    unsupported_tags: list[str] = []

    def add_shape(tag: str, points: list[tuple[float, float]], closed: bool, style: dict[str, Any], matrix: np.ndarray, curved: bool = False) -> None:
        if len(points) < 2:
            return
        matrix_points = _apply_points(matrix, points)
        scene.shapes.append(
            VectorShape(
                points=matrix_points,
                closed=closed,
                fill=style.get("fill"),
                stroke=style.get("stroke"),
                stroke_width=float(style.get("stroke-width") or 0.0) * _matrix_scale(matrix),
                curved=curved,
                element=tag,
            )
        )
        counts[tag] = counts.get(tag, 0) + 1
        if curved:
            scene.curve_approximated = True

    def add_text(element: ET.Element, style: dict[str, Any], matrix: np.ndarray) -> None:
        text = " ".join("".join(element.itertext()).split())
        if not text:
            return
        x = _parse_length(element.attrib.get("x"), 0.0)
        y = _parse_length(element.attrib.get("y"), 0.0)
        size = float(style.get("font-size") or 12.0)
        anchor = str(style.get("text-anchor") or "start")
        bbox = _estimate_text_bbox(text, x, y, size, anchor)
        cx, cy = (bbox[0] + bbox[2]) / 2.0, (bbox[1] + bbox[3]) / 2.0
        center = _apply(matrix, (cx, cy))
        local_corners = [(bbox[0], bbox[1]), (bbox[2], bbox[1]), (bbox[2], bbox[3]), (bbox[0], bbox[3])]
        transformed = _apply_points(matrix, local_corners)
        xs = [p[0] for p in transformed]
        ys = [p[1] for p in transformed]
        scene.texts.append(
            VectorText(
                text=text,
                center=center,
                bbox=(min(xs), min(ys), max(xs), max(ys)),
                size=size * _matrix_scale(matrix),
                score=0.9,
            )
        )
        counts["text"] = counts.get("text", 0) + 1

    def walk(element: ET.Element, parent_style: dict[str, Any], parent_matrix: np.ndarray) -> None:
        tag = _local(element.tag)
        if tag in SKIP_TAGS:
            return
        if tag in UNSUPPORTED_TAGS:
            scene.unsupported.append(tag)
            unsupported_tags.append(tag)
            return
        style = _parse_style(element, parent_style)
        if style.get("hidden"):
            return
        matrix = parent_matrix @ _transform_matrix(element.attrib.get("transform"))
        if tag == "rect":
            x = _parse_length(element.attrib.get("x"), 0.0)
            y = _parse_length(element.attrib.get("y"), 0.0)
            w = _parse_length(element.attrib.get("width"), 0.0)
            h = _parse_length(element.attrib.get("height"), 0.0)
            if w > 0 and h > 0:
                if _parse_length(element.attrib.get("rx"), 0.0) > 0 or _parse_length(element.attrib.get("ry"), 0.0) > 0:
                    scene.unsupported.append("rect-rounded")
                add_shape("rect", [(x, y), (x + w, y), (x + w, y + h), (x, y + h)], True, style, matrix)
            return
        if tag == "polygon":
            add_shape("polygon", _parse_points(element.attrib.get("points")), True, style, matrix)
            return
        if tag == "polyline":
            add_shape("polyline", _parse_points(element.attrib.get("points")), False, style, matrix)
            return
        if tag == "line":
            x1, y1 = _parse_length(element.attrib.get("x1")), _parse_length(element.attrib.get("y1"))
            x2, y2 = _parse_length(element.attrib.get("x2")), _parse_length(element.attrib.get("y2"))
            add_shape("line", [(x1, y1), (x2, y2)], False, style, matrix)
            return
        if tag == "circle":
            cx, cy = _parse_length(element.attrib.get("cx")), _parse_length(element.attrib.get("cy"))
            r = _parse_length(element.attrib.get("r"))
            if r > 0:
                pts = [(cx + r * math.cos(2 * math.pi * i / 32), cy + r * math.sin(2 * math.pi * i / 32)) for i in range(32)]
                add_shape("circle", pts, True, style, matrix, curved=True)
            return
        if tag == "ellipse":
            cx, cy = _parse_length(element.attrib.get("cx")), _parse_length(element.attrib.get("cy"))
            rx, ry = _parse_length(element.attrib.get("rx")), _parse_length(element.attrib.get("ry"))
            if rx > 0 and ry > 0:
                pts = [(cx + rx * math.cos(2 * math.pi * i / 32), cy + ry * math.sin(2 * math.pi * i / 32)) for i in range(32)]
                add_shape("ellipse", pts, True, style, matrix, curved=True)
            return
        if tag == "path":
            d = element.attrib.get("d") or ""
            parsed = _parse_path_with_svgpathtools(d)
            if parsed is None:
                parsed = _parse_path_fallback(d)
            if parsed is None:
                scene.unsupported.append("path")
                unsupported_tags.append("path")
                return
            subpaths, curved = parsed
            for points, closed in subpaths:
                # A filled subpath must be treated as closed even if 'Z' was omitted.
                add_shape("path", points, bool(closed or style.get("fill") is not None), style, matrix, curved=curved)
            return
        if tag == "text":
            add_text(element, style, matrix)
            return
        if tag in ("svg", "g", "a", "switch"):
            if tag == "svg" and element is not root:
                scene.unsupported.append("nested-svg")
            for child in list(element):
                walk(child, style, matrix)
            return
        if tag in ("tspan", "textPath"):
            # Handled via itertext() of the parent <text>.
            return
        # Unknown/unsupported element.
        scene.unsupported.append(tag)
        unsupported_tags.append(tag)
        for child in list(element):
            walk(child, style, matrix)

    base_style = _parse_style(root, {})
    if root.attrib.get("style"):
        pass
    if root.attrib.get("class"):
        scene.unsupported.append("class-styles")
    for child in list(root):
        walk(child, base_style, root_matrix @ _transform_matrix(root.attrib.get("transform")))

    if not scene.shapes and not scene.texts:
        raise ParseInputError("SVG_EMPTY", "The SVG contained no recognizable shapes or text.")

    # If we had a valid viewBox/unit canvas, keep it.  Otherwise infer bounds.
    if not view_box and (width <= 0 or height <= 0):
        pass
    if not view_box and _parse_length(root.attrib.get("width"), 0.0) <= 0:
        xs = [p[0] for shape in scene.shapes for p in shape.points]
        ys = [p[1] for shape in scene.shapes for p in shape.points]
        if xs and ys:
            min_px, min_py = min(xs), min(ys)
            max_px, max_py = max(xs), max(ys)
            for shape in scene.shapes:
                shape.points = [(x - min_px, y - min_py) for x, y in shape.points]
            for text in scene.texts:
                text.center = (text.center[0] - min_px, text.center[1] - min_py)
                x0, y0, x1, y1 = text.bbox
                text.bbox = (x0 - min_px, y0 - min_py, x1 - min_px, y1 - min_py)
            scene.width = max(1.0, max_px - min_px)
            scene.height = max(1.0, max_py - min_py)
            scene.stats["inferredCanvas"] = True

    counts["unsupported"] = len(unsupported_tags)
    scene.stats["elementCounts"] = counts
    return scene
