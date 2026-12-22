"""HTTP contract tests against the real FastAPI worker app."""

from __future__ import annotations

import json
from pathlib import Path

from conftest import FIXTURES, SAMPLES

SCHEMA = "0.1.0"


def post(client, data: bytes, name: str, *, floor_id: str = "3F", level: str = "3", building_id: str = "12", filename: str | None = None):
    return client.post(
        "/recognize",
        files={"file": (filename or name, data, "application/octet-stream")},
        data={
            "building_id": building_id,
            "floor_id": floor_id,
            "floor_name": floor_id,
            "level": level,
        },
    )


def test_health_reports_parser_features_and_dependencies(client):
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["parser"] == {"id": "rl-floorplan-worker", "version": "0.2.0"}
    assert body["features"]["raster"] is True
    assert body["features"]["svg"] is True
    assert body["features"]["staircases"] is True
    assert "pdf" in body["features"] and "dxf" in body["features"] and "ifc" in body["features"]
    deps = body["optionalDependencies"]
    for name in ("pymupdf", "svgpathtools", "ezdxf", "ifcopenshell", "rapidocr_onnxruntime"):
        assert name in deps
        assert "available" in deps[name]


def test_recognize_normal_fixture_and_renamed_bytes_have_same_geometry(client):
    data = (SAMPLES / "12-3F-normal.png").read_bytes()
    normal = post(client, data, "12-3F-normal.png")
    renamed = post(client, (FIXTURES / "renamed-3f.bin").read_bytes(), "renamed-3f.bin")
    assert normal.status_code == 200 and renamed.status_code == 200
    for response in (normal, renamed):
        body = response.json()
        assert body["schemaVersion"] == SCHEMA
        assert body["status"] == "ok"
        assert body["failureType"] is None
        assert body["failureTypes"] == ["scale_unconfirmed"]
        assert body["source"]["sha256"] == "6782c8eae03874d0641711b900c47194c86b2ef02aa7e9bd31ab4f6a7c4e02bb"
        floor = body["floorDrafts"][0]
        assert len(floor["walls"]) == 162
        assert len(floor["spaces"]) == 6
        assert len(floor["doors"]) == 2
        assert len(floor["elevators"]) == 2
        assert floor["staircases"] == []
        assert floor["provenance"]["source"] == "raster"
        assert floor["provenance"]["precision"] == "approximate"
        assert floor["alignment"]["status"] == "needs_confirmation"
        # Point2 everywhere the contract requires geometry.
        assert isinstance(floor["walls"][0]["points"][0], dict)
        assert set(floor["walls"][0]["points"][0]) >= {"u", "v"}
        assert isinstance(floor["spaces"][0]["polygon"][0], dict)
        assert isinstance(floor["doors"][0]["center"], dict)
        assert isinstance(floor["elevators"][0]["center"], dict)
        assert isinstance(floor["footprint"]["polygon"][0], dict)
        codes = [warning["code"] for warning in body["warnings"]]
        assert "NO_SCALE" in codes
        assert "LOW_RESOLUTION" not in codes
    assert normal.json()["source"]["fileName"] == "12-3F-normal.png"
    assert renamed.json()["source"]["fileName"] == "renamed-3f.bin"
    assert normal.json()["diagnostics"]["geometryHash"] == renamed.json()["diagnostics"]["geometryHash"]


def test_missing_points_and_noise_failure_classification(client):
    missing = post(client, (SAMPLES / "12-3F-missing-points.png").read_bytes(), "12-3F-missing-points.png")
    assert missing.status_code == 200
    body = missing.json()
    assert body["status"] == "points_missing"
    assert body["failureType"] == "points_missing"
    assert body["failureTypes"] == ["points_missing", "elevator_candidate_missing", "scale_unconfirmed"]
    floor = body["floorDrafts"][0]
    assert len(floor["spaces"]) == 6
    assert floor["elevators"] == [] and floor["doors"] == [] and floor["shafts"] == []

    noise = post(client, (SAMPLES / "invalid-noise.png").read_bytes(), "invalid-noise.png", floor_id="1F", level="1")
    assert noise.status_code == 200
    noise_body = noise.json()
    assert noise_body["status"] == "recognition_failed"
    assert noise_body["failureType"] == "recognition_failed"
    assert "structure_missing" in noise_body["failureTypes"]
    assert noise_body["floorDrafts"][0]["walls"] == []
    assert noise_body["floorDrafts"][0]["spaces"] == []
    codes = [warning["code"] for warning in noise_body["warnings"]]
    assert "TEXT_UNREADABLE" in codes and "ROOM_UNRESOLVED" in codes


def test_svg_is_parsed_as_vector(client):
    response = post(client, (SAMPLES / "vector-3f-demo.svg").read_bytes(), "vector-3f-demo.svg")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["source"]["kind"] == "vector"
    floor = body["floorDrafts"][0]
    assert floor["provenance"] == {**floor["provenance"], "source": "vector", "precision": "vector"}
    assert sorted(space.get("label") for space in floor["spaces"]) == ["Meeting", "Office A", "Office B", "Public Corridor", "Service", "Waiting Hall"]
    assert sorted(elevator.get("label") for elevator in floor["elevators"]) == ["Lift A", "Lift B"]
    assert len(floor["elevators"]) == 2
    assert len(floor["walls"]) == 10
    assert floor["footprint"] is not None
    assert all(isinstance(point, dict) for wall in floor["walls"] for point in wall["points"])


def test_multi_page_pdf_keeps_every_page(client):
    response = post(client, (SAMPLES / "multi-floor-two-page.pdf").read_bytes(), "multi-floor-two-page.pdf", floor_id="2F", level="2")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "points_missing"
    assert body["source"]["kind"] == "raster"
    drafts = body["floorDrafts"]
    assert len(drafts) == 2
    assert [draft["id"] for draft in drafts] == ["2F", "2F-p2"]
    assert [draft["coordinateSystem"]["source"]["page"] for draft in drafts] == [1, 2]
    assert drafts[0]["level"] == 2 and drafts[1]["level"] == 3
    assert len(drafts[0]["spaces"]) == 8 and len(drafts[1]["spaces"]) == 19
    assert all(draft["provenance"]["source"] == "raster" for draft in drafts)
    assert [page["page"] for page in body["diagnostics"]["pages"]] == [1, 2]
    assert all(page["usedVector"] is False for page in body["diagnostics"]["pages"])


def test_clean_error_contracts(client):
    unsupported = post(client, b"definitely not a supported file", "fake.png", floor_id="1F", level="1")
    assert unsupported.status_code == 415
    body = unsupported.json()
    assert body["status"] == "unsupported" and body["failureType"] == "unsupported"
    assert body["error"]["code"] == "UNSUPPORTED_CONTENT"
    assert body["floorDrafts"] == []
    assert body["diagnostics"]["cleanErrorEnvelope"] is True

    corrupt_png = post(client, b"\x89PNG\r\n\x1a\nnot really a png", "fake.png", floor_id="1F", level="1")
    assert corrupt_png.status_code == 422
    assert corrupt_png.json()["status"] == "recognition_failed"
    assert corrupt_png.json()["error"]["code"] in {"RASTER_DECODE_FAILED", "RASTER_RECOGNITION_FAILED"}

    corrupt_pdf = post(client, b"%PDF-1.4\nnot a real pdf", "fake.pdf", floor_id="1F", level="1")
    assert corrupt_pdf.status_code == 422
    assert corrupt_pdf.json()["status"] == "recognition_failed"

    dxf = post(client, b"0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n", "drawing.dxf", floor_id="1F", level="1")
    assert dxf.status_code == 415
    dxf_body = dxf.json()
    assert dxf_body["status"] == "unsupported"
    assert dxf_body["error"]["code"] in {"OPTIONAL_DEPENDENCY_MISSING", "CAD_PARSER_NOT_IMPLEMENTED"}
    assert dxf_body["error"]["details"]["dependency"] == "ezdxf"

    ifc = post(client, b"ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n", "model.ifc", floor_id="1F", level="1")
    assert ifc.status_code == 415
    assert ifc.json()["error"]["details"]["dependency"] == "ifcopenshell"


def test_missing_form_field_uses_fastapi_validation_error(client):
    response = client.post(
        "/recognize",
        files={"file": ("x.png", b"x", "image/png")},
        data={"building_id": "12"},
    )
    assert response.status_code == 422
    body = response.json()
    assert "detail" in body
    assert any(item.get("loc", [])[-1] == "floor_id" for item in body["detail"])
