"""Vector parsing tests: SVG primitives/paths and PyMuPDF vector pages."""

from __future__ import annotations

import io

import pytest

from conftest import SAMPLES

from floorplan_worker.pipeline import recognize_bytes
from floorplan_worker.svg import parse_svg


def _run(data: bytes, name: str, *, floor_id: str = "1F", level: int = 1) -> dict:
    return recognize_bytes(data, building_id="12", floor_id=floor_id, floor_name=floor_id, level=level, source_name=name)


def test_svg_fixture_scene_has_shapes_text_and_vector_result():
    data = (SAMPLES / "vector-3f-demo.svg").read_bytes()
    scene = parse_svg(data)
    assert scene.width == 1200 and scene.height == 760
    assert len(scene.shapes) >= 10
    assert len(scene.texts) == 8
    assert any("Office A" == text.text for text in scene.texts)
    result = _run(data, "vector-3f-demo.svg", floor_id="3F", level=3)
    assert result["status"] == "ok"
    floor = result["floorDrafts"][0]
    assert floor["provenance"]["source"] == "vector"
    assert floor["provenance"]["precision"] == "vector"
    assert floor["alignment"]["status"] == "needs_confirmation"
    assert len(floor["spaces"]) == 6
    assert len(floor["elevators"]) == 2
    assert len(floor["walls"]) == 10
    assert len(floor["labels"]) == 8


def test_svg_path_with_curve_marks_curve_approximation():
    pytest.importorskip("svgpathtools")
    svg = b"""<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
      <path d="M 30 30 C 80 10 160 10 200 30 L 200 120 L 30 120 Z" fill="#f4f7fc" stroke="#1d2438" stroke-width="2"/>
      <text x="60" y="80" font-size="16">Curved Room</text>
    </svg>"""
    scene = parse_svg(svg)
    assert scene.curve_approximated is True
    result = _run(svg, "curved.svg", floor_id="1F", level=1)
    assert "CURVE_APPROXIMATED" in [warning["code"] for warning in result["warnings"]]
    floor = result["floorDrafts"][0]
    assert len(floor["walls"]) >= 4
    assert all(isinstance(point, dict) for wall in floor["walls"] for point in wall["points"])


def test_vector_pdf_uses_drawings_when_meaningful():
    pymupdf = pytest.importorskip("pymupdf")
    document = pymupdf.open()
    page = document.new_page(width=400, height=300)
    # Footprint, two rooms, a dark lift-door symbol and labels.
    page.draw_rect(pymupdf.Rect(20, 20, 380, 280), color=(0, 0, 0), width=2, fill=(0.98, 0.98, 0.99))
    page.draw_rect(pymupdf.Rect(20, 20, 180, 120), color=(0, 0, 0), width=1, fill=(0.95, 0.95, 1))
    page.draw_rect(pymupdf.Rect(200, 20, 380, 120), color=(0, 0, 0), width=1, fill=(0.95, 0.95, 1))
    page.draw_rect(pymupdf.Rect(100, 180, 140, 240), color=None, width=0, fill=(0.2, 0.2, 0.4))
    page.insert_text((50, 70), "Room A", fontsize=10)
    page.insert_text((220, 70), "Room B", fontsize=10)
    page.insert_text((90, 170), "LIFT", fontsize=8)
    data = document.tobytes()
    document.close()

    result = _run(data, "synthetic-vector.pdf", floor_id="1F", level=1)
    assert result["diagnostics"]["pages"][0]["usedVector"] is True
    floor = result["floorDrafts"][0]
    assert floor["provenance"]["source"] == "vector"
    assert len(floor["spaces"]) == 2
    assert sorted(space.get("label") for space in floor["spaces"]) == ["Room A", "Room B"]
    assert len(floor["elevators"]) == 1
    assert floor["elevators"][0]["label"] == "LIFT"


def test_svg_unsupported_elements_are_reported_not_silently_dropped():
    svg = b"""<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200" viewBox="0 0 300 200">
      <image href="missing.png" x="0" y="0" width="300" height="200"/>
      <rect x="20" y="20" width="100" height="60" fill="#f4f7fc" stroke="#1d2438" stroke-width="2"/>
      <text x="30" y="50" font-size="14">Room</text>
    </svg>"""
    scene = parse_svg(svg)
    assert "image" in scene.unsupported
    result = _run(svg, "image.svg", floor_id="1F", level=1)
    assert "UNSUPPORTED_OBJECT" in [warning["code"] for warning in result["warnings"]]
    assert floor_has_point2(result)


def floor_has_point2(result: dict) -> bool:
    floor = result["floorDrafts"][0]
    points = [point for wall in floor["walls"] for point in wall["points"]] + [point for space in floor["spaces"] for point in space["polygon"]]
    return bool(points) and all(isinstance(point, dict) and "u" in point and "v" in point for point in points)
