"""Pipeline-level invariants: content sniffing, determinism, stairs, failures."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from conftest import FIXTURES, SAMPLES

from floorplan_worker.errors import ParseInputError, UnsupportedInputError
from floorplan_worker.pipeline import recognize_bytes


def _run(data: bytes, name: str, *, floor_id: str = "3F", level: int = 3) -> dict:
    return recognize_bytes(data, building_id="12", floor_id=floor_id, floor_name=floor_id, level=level, source_name=name)


def test_geometry_hash_ignores_file_name_and_recognizes_duplicate_bytes():
    data = (SAMPLES / "12-3F-normal.png").read_bytes()
    a = _run(data, "12-3F-normal.png")
    b = _run(data, "totally-different-name.txt")
    failed_name = _run((SAMPLES / "12-3F-recognition-failed.png").read_bytes(), "12-3F-recognition-failed.png")
    assert a["diagnostics"]["geometryHash"] == b["diagnostics"]["geometryHash"] == failed_name["diagnostics"]["geometryHash"]
    assert a["status"] == failed_name["status"] == "ok"
    assert a["source"]["fileName"] != b["source"]["fileName"]
    assert a["source"]["sha256"] == b["source"]["sha256"] == failed_name["source"]["sha256"]
    assert [w["code"] for w in a["warnings"]] == [w["code"] for w in failed_name["warnings"]]


def test_renamed_noise_fixture_is_content_sniffed():
    noise = (SAMPLES / "invalid-noise.png").read_bytes()
    renamed = (FIXTURES / "renamed-noise.dat").read_bytes()
    assert noise == renamed
    a = _run(noise, "invalid-noise.png", floor_id="1F", level=1)
    b = _run(renamed, "renamed-noise.dat", floor_id="1F", level=1)
    assert a["status"] == b["status"] == "recognition_failed"
    assert a["diagnostics"]["geometryHash"] == b["diagnostics"]["geometryHash"]


def test_unsupported_content_and_optional_dependencies_raise_typed_errors():
    with pytest.raises(UnsupportedInputError) as unknown:
        _run(b"just some text", "looks-like.png")
    assert unknown.value.code == "UNSUPPORTED_CONTENT"
    assert unknown.value.http_status == 415

    with pytest.raises(UnsupportedInputError) as dxf:
        _run(b"0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n", "drawing.dxf")
    assert dxf.value.code in {"OPTIONAL_DEPENDENCY_MISSING", "CAD_PARSER_NOT_IMPLEMENTED"}
    assert dxf.value.details["dependency"] == "ezdxf"

    with pytest.raises(ParseInputError) as corrupt:
        _run(b"%PDF-1.4\nbroken", "corrupt.pdf")
    assert corrupt.value.http_status == 422
    assert corrupt.value.failure_type == "recognition_failed"


def test_skew_fixture_records_preprocessing_and_keeps_geometry_in_range(recognize):
    result = recognize("liwan-house-skew-lowres.png", floor_id="1F", level=1)
    assert result["status"] == "points_missing"
    floor = result["floorDrafts"][0]
    assert len(floor["spaces"]) == 8
    diag = result["diagnostics"]["floors"][0]
    applied = diag["preprocessing"]["metrics"]["preprocessingApplied"]
    assert "resolution_scaling" in applied and "skew_deskew" in applied
    skew_step = next(step for step in diag["preprocessing"]["steps"] if step["name"] == "skew_deskew")
    assert skew_step["applied"] is True
    assert 2.0 <= abs(float(skew_step["estimatedAngleDeg"])) <= 6.0
    assert "SKEW_DETECTED" in [warning["code"] for warning in result["warnings"]]
    # All mapped points remain finite normalized Point2 values.
    for wall in floor["walls"]:
        for point in wall["points"]:
            assert 0.0 <= point["u"] <= 1.0 and 0.0 <= point["v"] <= 1.0
    for space in floor["spaces"]:
        for point in space["polygon"]:
            assert 0.0 <= point["u"] <= 1.0 and 0.0 <= point["v"] <= 1.0


def test_staircase_candidate_is_conservative_and_warned(recognize):
    result = recognize("wh2-floor-plan.png", floor_id="2F", level=2)
    assert result["status"] == "points_missing"
    floor = result["floorDrafts"][0]
    assert len(floor["staircases"]) == 1
    stair = floor["staircases"][0]
    assert stair["label"].upper() == "STAIR"
    assert 0.0 < stair["confidence"] < 0.75
    assert stair["direction"] == "unknown"
    diag = result["diagnostics"]["floors"][0]
    candidate = diag["stairCandidates"][0]
    assert candidate["method"] == "ocr_stair_text+parallel_step_lines"
    assert candidate["parallelSegments"] >= 5
    codes = [warning["code"] for warning in result["warnings"]]
    assert "STAIR_CANDIDATE_UNCONFIRMED" in codes
    # No stair symbol in the authored 3F plan: no candidate is fabricated there.
    clean = recognize("12-3F-normal.png")
    assert clean["floorDrafts"][0]["staircases"] == []


def test_pipeline_repeatability_on_vector_input():
    data = (SAMPLES / "vector-3f-demo.svg").read_bytes()
    first = _run(data, "vector-3f-demo.svg")
    second = _run(data, "vector-3f-demo.svg")
    assert first["diagnostics"]["geometryHash"] == second["diagnostics"]["geometryHash"]
    assert json.dumps(first["floorDrafts"], sort_keys=True) == json.dumps(second["floorDrafts"], sort_keys=True)
    assert first["status"] == second["status"] == "ok"
    assert first["failureType"] is None
