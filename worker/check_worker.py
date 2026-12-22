#!/usr/bin/env python3
"""Golden validation for the RapideLoop Phase 4 floor-plan worker.

The checker exercises the real FastAPI app through an in-process HTTP client
(default) or the shared pipeline, matches golden cases by SHA-256 (never by
file name), and adds CLI, error-contract, renamed-byte and determinism checks.

Run:
    python worker/check_worker.py
    python worker/check_worker.py --transport pipeline --report-out worker/evidence/check-report.json
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

WORKER_DIR = Path(__file__).resolve().parent
ROOT = WORKER_DIR.parent
sys.path.insert(0, str(WORKER_DIR))

from floorplan_worker.constants import FAILURE_PRIORITY, PARSER_ID, PARSER_VERSION, SCHEMA_VERSION  # noqa: E402
from floorplan_worker.errors import WorkerError  # noqa: E402
from floorplan_worker.pipeline import error_output, recognize_bytes  # noqa: E402
from floorplan_worker.schema import canonical_json  # noqa: E402

GOLDEN_PATH = WORKER_DIR / "golden_cases.json"
DEFAULT_REPORT = WORKER_DIR / "evidence" / "check-report.json"

REQUIRED_FLOOR_KEYS = ("id", "name", "level", "coordinateSystem", "walls", "spaces", "doors", "shafts", "elevators", "staircases", "labels", "recognition")
OUTER_KEYS = ("schemaVersion", "parser", "source", "status", "failureType", "failureTypes", "warnings", "floorDrafts", "diagnostics")


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _finite_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value))


class CheckWorker:
    def __init__(self, transport: str, full_checks: bool = False) -> None:
        self.transport = transport
        self.full_checks = full_checks
        self.checks: list[dict[str, Any]] = []
        self.case_summaries: list[dict[str, Any]] = []
        self.legacy_comparison: list[dict[str, Any]] = []
        self.client = None
        if transport == "http":
            from fastapi.testclient import TestClient

            import app as app_module

            self.client = TestClient(app_module.app)

    # ------------------------------------------------------------------ utils
    def check(self, name: str, predicate: bool, detail: Any = "") -> bool:
        passed = bool(predicate)
        self.checks.append({"check": name, "pass": passed, "detail": "" if passed else str(detail)})
        return passed

    def run(self, data: bytes, source_name: str, scope: dict[str, Any]) -> tuple[dict[str, Any] | None, str | None]:
        if self.transport == "http":
            assert self.client is not None
            response = self.client.post(
                "/recognize",
                files={"file": (source_name, data, "application/octet-stream")},
                data={
                    "building_id": str(scope["building_id"]),
                    "floor_id": str(scope["floor_id"]),
                    "floor_name": str(scope.get("floor_name", scope["floor_id"])),
                    "level": str(scope["level"]),
                },
            )
            if response.status_code != 200:
                return None, f"HTTP {response.status_code}: {response.text[:500]}"
            return response.json(), None
        try:
            return (
                recognize_bytes(
                    data,
                    building_id=str(scope["building_id"]),
                    floor_id=str(scope["floor_id"]),
                    floor_name=str(scope.get("floor_name", scope["floor_id"])),
                    level=int(scope["level"]),
                    source_name=source_name,
                ),
                None,
            )
        except Exception as error:  # noqa: BLE001
            return None, f"{type(error).__name__}: {error}"

    # ------------------------------------------------------------- invariants
    def validate_point2(self, point: Any, where: str) -> bool:
        ok = isinstance(point, dict) and "u" in point and "v" in point and _finite_number(point.get("u")) and _finite_number(point.get("v"))
        if ok:
            ok = 0.0 <= float(point["u"]) <= 1.0 and 0.0 <= float(point["v"]) <= 1.0
        return self.check(f"point2:{where}", ok, repr(point))

    def validate_box(self, box: Any, where: str) -> bool:
        ok = isinstance(box, dict) and all(key in box for key in ("u0", "v0", "u1", "v1"))
        if ok:
            ok = all(_finite_number(box[key]) for key in ("u0", "v0", "u1", "v1"))
            if ok:
                ok = 0.0 <= float(box["u0"]) <= float(box["u1"]) <= 1.0 and 0.0 <= float(box["v0"]) <= float(box["v1"]) <= 1.0
        return self.check(f"sourcebox:{where}", ok, repr(box))

    def validate_warning(self, warning: Any, where: str) -> None:
        self.check(f"warning-shape:{where}", isinstance(warning, dict) and isinstance(warning.get("code"), str) and isinstance(warning.get("message"), str), repr(warning))
        self.check(f"warning-severity:{where}", isinstance(warning, dict) and warning.get("severity") in {"info", "warn", "error"}, repr(warning))

    def validate_envelope(self, result: dict[str, Any], label: str, expected_sha: str | None = None) -> None:
        self.check(f"{label}:envelope-keys", isinstance(result, dict) and all(key in result for key in OUTER_KEYS), sorted(result.keys()) if isinstance(result, dict) else type(result))
        self.check(f"{label}:schemaVersion", result.get("schemaVersion") == SCHEMA_VERSION, result.get("schemaVersion"))
        self.check(f"{label}:parser", result.get("parser", {}).get("id") == PARSER_ID and result.get("parser", {}).get("version") == PARSER_VERSION, result.get("parser"))
        self.check(f"{label}:status", result.get("status") in {"ok", "needs_review", "points_missing", "recognition_failed", "unsupported"}, result.get("status"))
        self.check(f"{label}:failureTypes-order", result.get("failureTypes") == sorted(set(result.get("failureTypes") or []), key=lambda name: FAILURE_PRIORITY.index(name) if name in FAILURE_PRIORITY else 999), result.get("failureTypes"))
        if result.get("status") == "ok":
            self.check(f"{label}:ok-no-primary-failure", result.get("failureType") is None, result.get("failureType"))
        if result.get("failureType") is not None:
            self.check(f"{label}:failureType-in-list", result.get("failureType") in (result.get("failureTypes") or []), result.get("failureType"))
        source = result.get("source", {})
        if expected_sha is not None:
            self.check(f"{label}:source-sha", source.get("sha256") == expected_sha, source.get("sha256"))
        self.check(f"{label}:source-fields", isinstance(source.get("fileName"), str) and isinstance(source.get("mimeType"), str) and isinstance(source.get("kind"), str), source)
        for index, warning in enumerate(result.get("warnings") or []):
            self.validate_warning(warning, f"{label}:top:{index}")
        diagnostics = result.get("diagnostics") or {}
        self.check(f"{label}:process-time", _finite_number(diagnostics.get("processTimeMs")) and diagnostics.get("processTimeMs", -1) >= 0, diagnostics.get("processTimeMs"))
        self.check(f"{label}:geometryHash", isinstance(diagnostics.get("geometryHash"), str) and len(diagnostics.get("geometryHash", "")) == 64, diagnostics.get("geometryHash"))
        self.check(f"{label}:reproducibility", diagnostics.get("reproducibility", {}).get("geometryHash") == diagnostics.get("geometryHash"), diagnostics.get("reproducibility"))
        floors = result.get("floorDrafts") or []
        self.check(f"{label}:floorDrafts-list", isinstance(floors, list), type(floors))
        for floor_index, floor in enumerate(floors):
            where = f"{label}:floor{floor_index}"
            self.check(f"{where}:keys", all(key in floor for key in REQUIRED_FLOOR_KEYS), sorted(floor.keys()))
            coord = floor.get("coordinateSystem", {})
            normalized = coord.get("normalized", {})
            self.check(
                f"{where}:coordinate-contract",
                normalized.get("origin") == "top-left" and normalized.get("uAxis") == "right" and normalized.get("vAxis") == "down" and normalized.get("uRange") == [0, 1] and normalized.get("vRange") == [0, 1],
                normalized,
            )
            self.check(f"{where}:metric-scaleKnown", coord.get("metric", {}).get("scaleKnown") is False, coord.get("metric"))
            source_meta = coord.get("source", {})
            self.check(f"{where}:source-dims", _finite_number(source_meta.get("widthPx")) and _finite_number(source_meta.get("heightPx")) and source_meta.get("widthPx") > 0 and source_meta.get("heightPx") > 0, source_meta)
            provenance = floor.get("provenance") or {}
            self.check(f"{where}:provenance", provenance.get("source") in {"raster", "vector"} and provenance.get("precision") in {"approximate", "vector"} and isinstance(provenance.get("label"), str) and isinstance(provenance.get("note"), str), provenance)
            alignment = floor.get("alignment") or {}
            self.check(f"{where}:alignment", alignment.get("status") in {"base", "aligned", "needs_confirmation"} and alignment.get("status") == "needs_confirmation", alignment)
            self.check(f"{where}:recognition", _finite_number(floor.get("recognition", {}).get("overallConfidence")) and 0.0 <= float(floor["recognition"]["overallConfidence"]) <= 1.0 and isinstance(floor["recognition"].get("warnings"), list), floor.get("recognition", {}).get("overallConfidence"))
            for warning_index, warning in enumerate(floor.get("recognition", {}).get("warnings") or []):
                self.validate_warning(warning, f"{where}:recognition:{warning_index}")
            for wall_index, wall in enumerate(floor.get("walls", [])):
                self.check(f"{where}:wall{wall_index}:confidence", _finite_number(wall.get("confidence")) and 0 <= wall["confidence"] <= 1, wall.get("confidence"))
                self.check(f"{where}:wall{wall_index}:kind", wall.get("kind") in {"exterior", "interior", "shaft", "unknown"}, wall.get("kind"))
                self.check(f"{where}:wall{wall_index}:source", wall.get("source") in {"raster", "vector", "cad", "manual"}, wall.get("source"))
                self.check(f"{where}:wall{wall_index}:points", isinstance(wall.get("points"), list) and len(wall["points"]) >= 2, wall.get("points"))
                for point_index, point in enumerate(wall.get("points", [])):
                    self.validate_point2(point, f"{where}:wall{wall_index}:p{point_index}")
                if wall.get("sourceBounds") is not None:
                    self.validate_box(wall["sourceBounds"], f"{where}:wall{wall_index}:box")
            for space_index, space in enumerate(floor.get("spaces", [])):
                self.check(f"{where}:space{space_index}:confidence", _finite_number(space.get("confidence")) and 0 <= space["confidence"] <= 1, space.get("confidence"))
                self.check(f"{where}:space{space_index}:kind", space.get("kind") in {"room", "corridor", "hall", "lobby", "stairwell", "shaft", "service", "unknown"}, space.get("kind"))
                self.check(f"{where}:space{space_index}:polygon", isinstance(space.get("polygon"), list) and len(space["polygon"]) >= 3, space.get("polygon"))
                for point_index, point in enumerate(space.get("polygon", [])):
                    self.validate_point2(point, f"{where}:space{space_index}:p{point_index}")
                if space.get("sourceBounds") is not None:
                    self.validate_box(space["sourceBounds"], f"{where}:space{space_index}:box")
            for door_index, door in enumerate(floor.get("doors", [])):
                self.check(f"{where}:door{door_index}:confidence", _finite_number(door.get("confidence")) and 0 <= door["confidence"] <= 1, door.get("confidence"))
                self.check(f"{where}:door{door_index}:kind", door.get("kind") in {"elevator", "room", "fire", "stair", "other", "unknown"}, door.get("kind"))
                self.validate_point2(door.get("center"), f"{where}:door{door_index}:center")
            for shaft_index, shaft in enumerate(floor.get("shafts", [])):
                self.check(f"{where}:shaft{shaft_index}:confidence", _finite_number(shaft.get("confidence")) and 0 <= shaft["confidence"] <= 1, shaft.get("confidence"))
                self.check(f"{where}:shaft{shaft_index}:kind", shaft.get("kind") in {"passenger", "freight", "fire", "accessible", "unknown"}, shaft.get("kind"))
                for point_index, point in enumerate(shaft.get("polygon", [])):
                    self.validate_point2(point, f"{where}:shaft{shaft_index}:p{point_index}")
            for elevator_index, elevator in enumerate(floor.get("elevators", [])):
                self.check(f"{where}:elevator{elevator_index}:confidence", _finite_number(elevator.get("confidence")) and 0 <= elevator["confidence"] <= 1, elevator.get("confidence"))
                self.check(f"{where}:elevator{elevator_index}:kind", elevator.get("kind") in {"passenger", "freight", "fire", "accessible", "unknown"}, elevator.get("kind"))
                self.check(f"{where}:elevator{elevator_index}:doors", isinstance(elevator.get("doorIds"), list), elevator.get("doorIds"))
                if elevator.get("center") is not None:
                    self.validate_point2(elevator["center"], f"{where}:elevator{elevator_index}:center")
            for stair_index, stair in enumerate(floor.get("staircases", [])):
                self.check(f"{where}:stair{stair_index}:confidence", _finite_number(stair.get("confidence")) and 0 <= stair["confidence"] <= 1, stair.get("confidence"))
                self.check(f"{where}:stair{stair_index}:direction", stair.get("direction") in {"up", "down", "both", "unknown"}, stair.get("direction"))
                for point_index, point in enumerate(stair.get("polygon", [])):
                    self.validate_point2(point, f"{where}:stair{stair_index}:p{point_index}")
            footprint = floor.get("footprint")
            if footprint:
                self.check(f"{where}:footprint-source", footprint.get("source") in {"raster", "vector", "cad", "manual"}, footprint.get("source"))
                for point_index, point in enumerate(footprint.get("polygon", [])):
                    self.validate_point2(point, f"{where}:footprint:p{point_index}")
            for label_index, label in enumerate(floor.get("labels", [])):
                self.check(f"{where}:label{label_index}:kind", label.get("kind") in {"room", "elevator", "floor", "dimension", "legend", "other"}, label.get("kind"))
                self.check(f"{where}:label{label_index}:confidence", _finite_number(label.get("confidence")) and 0 <= label["confidence"] <= 1, label.get("confidence"))
                self.validate_point2(label.get("center"), f"{where}:label{label_index}:center")
                self.validate_box(label.get("bbox"), f"{where}:label{label_index}:bbox")

    # --------------------------------------------------------------- compare
    def compare_range(self, name: str, value: Any, expected: Any) -> None:
        if isinstance(expected, dict) and "min" in expected and "max" in expected:
            self.check(name, _finite_number(value) and expected["min"] <= float(value) <= expected["max"], f"got {value!r}, expected {expected['min']}..{expected['max']}")
        else:
            self.check(name, value == expected, f"got {value!r}, expected {expected!r}")

    def floor_snapshot(self, floor: dict[str, Any], diagnostics: dict[str, Any]) -> dict[str, Any]:
        preprocessing = (diagnostics.get("preprocessing") or {})
        applied = (preprocessing.get("metrics") or {}).get("preprocessingApplied")
        return {
            "id": floor.get("id"),
            "name": floor.get("name"),
            "level": floor.get("level"),
            "status": floor.get("status"),
            "failureType": floor.get("failureType"),
            "failureTypes": floor.get("failureTypes"),
            "walls": len(floor.get("walls") or []),
            "spaces": len(floor.get("spaces") or []),
            "doors": len(floor.get("doors") or []),
            "shafts": len(floor.get("shafts") or []),
            "elevators": len(floor.get("elevators") or []),
            "staircases": len(floor.get("staircases") or []),
            "labels": len(floor.get("labels") or []),
            "overallConfidence": floor.get("recognition", {}).get("overallConfidence"),
            "preprocessingApplied": list(applied or []),
            "spaceMethod": diagnostics.get("spaceMethod"),
            "sourcePage": floor.get("coordinateSystem", {}).get("source", {}).get("page"),
        }

    def compare_floor_expectation(self, label: str, floor: dict[str, Any], diagnostics: dict[str, Any], expected_floor: dict[str, Any]) -> None:
        for key in ("walls", "spaces", "doors", "shafts", "elevators", "staircases", "labels"):
            if key in expected_floor:
                actual = len(floor.get(key) or [])
                self.compare_range(f"{label}:count:{key}", actual, expected_floor[key])
        if "overallConfidence" in expected_floor:
            self.compare_range(f"{label}:overallConfidence", floor.get("recognition", {}).get("overallConfidence"), expected_floor["overallConfidence"])
        if "spaceMethod" in expected_floor:
            self.check(f"{label}:spaceMethod", diagnostics.get("spaceMethod") == expected_floor["spaceMethod"], f"got {diagnostics.get('spaceMethod')!r}")
        provenance = floor.get("provenance") or {}
        if "provenanceSource" in expected_floor:
            self.check(f"{label}:provenanceSource", provenance.get("source") == expected_floor["provenanceSource"], provenance)
        if "precision" in expected_floor:
            self.check(f"{label}:precision", provenance.get("precision") == expected_floor["precision"], provenance)
        if "alignmentStatus" in expected_floor:
            self.check(f"{label}:alignmentStatus", (floor.get("alignment") or {}).get("status") == expected_floor["alignmentStatus"], floor.get("alignment"))
        if "id" in expected_floor:
            self.check(f"{label}:floorId", floor.get("id") == expected_floor["id"], floor.get("id"))
        if "name" in expected_floor:
            self.check(f"{label}:floorName", floor.get("name") == expected_floor["name"], floor.get("name"))
        if "level" in expected_floor:
            self.check(f"{label}:floorLevel", floor.get("level") == expected_floor["level"], floor.get("level"))
        if "sourcePage" in expected_floor:
            actual_page = floor.get("coordinateSystem", {}).get("source", {}).get("page")
            self.check(f"{label}:sourcePage", actual_page == expected_floor["sourcePage"], actual_page)
        if "spaceLabels" in expected_floor:
            actual_labels = sorted([str(space.get("label") or "") for space in floor.get("spaces", [])])
            self.check(f"{label}:spaceLabels", actual_labels == sorted(expected_floor["spaceLabels"]), actual_labels)
        if "elevatorLabels" in expected_floor:
            actual_labels = sorted([str(elevator.get("label") or "") for elevator in floor.get("elevators", [])])
            self.check(f"{label}:elevatorLabels", actual_labels == sorted(expected_floor["elevatorLabels"]), actual_labels)

    def case_baseline(self, golden: dict[str, Any], case: dict[str, Any]) -> dict[str, Any] | None:
        baseline_items = golden.get("phase0Baseline", {}).get("items", {})
        for fixture in case.get("fixtures", []):
            name = Path(fixture).name
            if name in baseline_items:
                return baseline_items[name]
        return None

    def run_case(self, golden: dict[str, Any], case: dict[str, Any]) -> None:
        case_id = case["id"]
        scope = case["scope"]
        expected_sha = case["sha256"]
        results: list[tuple[str, dict[str, Any]]] = []
        for fixture in case["fixtures"]:
            path = ROOT / fixture
            self.check(f"{case_id}:fixture-exists:{fixture}", path.is_file(), str(path))
            if not path.is_file():
                continue
            data = path.read_bytes()
            self.check(f"{case_id}:sha-content:{Path(fixture).name}", _sha(data) == expected_sha, f"{_sha(data)} != {expected_sha}")
            result, error = self.run(data, path.name, scope)
            self.check(f"{case_id}:parsed:{Path(fixture).name}", result is not None, error)
            if result is None:
                continue
            self.validate_envelope(result, f"{case_id}:{path.name}", expected_sha)
            expected = case["expected"]
            self.check(f"{case_id}:status:{path.name}", result.get("status") == expected["status"], result.get("status"))
            self.check(f"{case_id}:failureType:{path.name}", result.get("failureType") == expected["failureType"], result.get("failureType"))
            self.check(f"{case_id}:failureTypes:{path.name}", result.get("failureTypes") == expected["failureTypes"], result.get("failureTypes"))
            self.check(f"{case_id}:floorCount:{path.name}", len(result.get("floorDrafts", [])) == expected["floorCount"], len(result.get("floorDrafts", [])))
            self.check(f"{case_id}:sourceKind:{path.name}", result.get("source", {}).get("kind") == expected["sourceKind"], result.get("source", {}).get("kind"))
            codes = [warning.get("code") for warning in result.get("warnings", [])]
            for code in expected.get("warningsMustInclude", []):
                self.check(f"{case_id}:warning-include:{code}", code in codes, codes)
            for code in expected.get("warningsMustNotInclude", []):
                self.check(f"{case_id}:warning-exclude:{code}", code not in codes, codes)
            floors = result.get("floorDrafts", [])
            diags = result.get("diagnostics", {}).get("floors", [])
            if "floor" in expected:
                if floors:
                    self.compare_floor_expectation(f"{case_id}:{path.name}", floors[0], diags[0] if diags else {}, expected["floor"])
                if "preprocessingApplied" in expected:
                    actual = list((((diags[0] if diags else {}).get("preprocessing") or {}).get("metrics") or {}).get("preprocessingApplied") or [])
                    self.check(f"{case_id}:preprocessingApplied", actual == expected["preprocessingApplied"], actual)
            if "floors" in expected:
                self.check(f"{case_id}:multi-floor-count", len(floors) == len(expected["floors"]), len(floors))
                for index, expected_floor in enumerate(expected["floors"]):
                    if index < len(floors):
                        self.compare_floor_expectation(f"{case_id}:page{index + 1}", floors[index], diags[index] if index < len(diags) else {}, expected_floor)
                if "pagePreprocessingApplied" in expected:
                    actual = [list((((diag.get("preprocessing") or {}).get("metrics") or {}).get("preprocessingApplied") or [])) for diag in diags]
                    self.check(f"{case_id}:pagePreprocessingApplied", actual == expected["pagePreprocessingApplied"], actual)
            if "pages" in expected:
                actual_pages = [
                    {"page": page.get("page"), "usedVector": page.get("usedVector"), "status": page.get("status")}
                    for page in result.get("diagnostics", {}).get("pages", [])
                ]
                self.check(f"{case_id}:pages", actual_pages == expected["pages"], actual_pages)
            # Record a compact summary for the report.
            summary = {
                "id": case_id,
                "fixture": fixture,
                "sha256": expected_sha,
                "status": result.get("status"),
                "failureType": result.get("failureType"),
                "failureTypes": result.get("failureTypes"),
                "geometryHash": result.get("diagnostics", {}).get("geometryHash"),
                "sourceKind": result.get("source", {}).get("kind"),
                "floorCount": len(floors),
                "floors": [self.floor_snapshot(floor, diags[i] if i < len(diags) else {}) for i, floor in enumerate(floors)],
            }
            self.case_summaries.append(summary)
            results.append((fixture, result))

        if results:
            # Determinism: rerun one fixture per content case and compare exactly.
            first_fixture, first_result = results[0]
            data = (ROOT / first_fixture).read_bytes()
            repeat, error = self.run(data, Path(first_fixture).name, scope)
            self.check(f"{case_id}:repeat-parsed", repeat is not None, error)
            if repeat is not None:
                self.check(f"{case_id}:repeat-geometryHash", repeat.get("diagnostics", {}).get("geometryHash") == first_result.get("diagnostics", {}).get("geometryHash"), "geometry hash changed")
                self.check(f"{case_id}:repeat-status", repeat.get("status") == first_result.get("status"), "status changed")
                self.check(f"{case_id}:repeat-floorDrafts", canonical_json(repeat.get("floorDrafts")) == canonical_json(first_result.get("floorDrafts")), "floorDrafts changed")
                self.check(f"{case_id}:repeat-warnings", canonical_json(repeat.get("warnings")) == canonical_json(first_result.get("warnings")), "warnings changed")
            # Aliases of the same content (e.g. normal vs recognition-failed) must match geometrically.
            if len(results) > 1:
                reference = results[0][1]
                for fixture, result in results[1:]:
                    self.check(f"{case_id}:alias-geometryHash:{Path(fixture).name}", result.get("diagnostics", {}).get("geometryHash") == reference.get("diagnostics", {}).get("geometryHash"), "geometry differs between name aliases")
                    self.check(f"{case_id}:alias-status:{Path(fixture).name}", result.get("status") == reference.get("status"), "status differs between name aliases")
                    self.check(f"{case_id}:alias-warnings:{Path(fixture).name}", canonical_json(result.get("warnings")) == canonical_json(reference.get("warnings")), "warnings differ between name aliases")

        baseline = self.case_baseline(golden, case)
        if baseline is not None and results:
            floor_diag = results[0][1].get("diagnostics", {}).get("floors", [{}])[0]
            worker = {
                "status": results[0][1].get("status"),
                "walls": floor_diag.get("wallCount"),
                "spaces": floor_diag.get("spaceCount"),
                "elevatorCandidates": len(floor_diag.get("elevatorCandidates") or []),
            }
            deltas = {key: (worker.get(key) if key == "status" else (worker.get(key) - baseline.get(key) if _finite_number(worker.get(key)) and _finite_number(baseline.get(key)) else None)) for key in ("status", "walls", "spaces", "elevatorCandidates")}
            self.legacy_comparison.append(
                {
                    "caseId": case_id,
                    "fixture": case["fixtures"][0],
                    "phase0Baseline": baseline,
                    "worker": worker,
                    "delta": deltas,
                    "note": "Phase 0 raster-only evidence retained for comparison; the legacy fixed-sample Node adapter was not modified by the worker.",
                }
            )

    # --------------------------------------------------------------- special
    def check_health(self) -> None:
        if self.transport != "http":
            from floorplan_worker.deps import health_payload

            health = health_payload()
            self.check("health:payload", health.get("status") == "ok", health)
            self.check("health:parser", health.get("parser", {}).get("id") == PARSER_ID and health.get("parser", {}).get("version") == PARSER_VERSION, health.get("parser"))
            self.check("health:features", health.get("features", {}).get("raster") is True and health.get("features", {}).get("pdf") is True, health.get("features"))
            self.check("health:optional-deps", all(name in health.get("optionalDependencies", {}) for name in ("pymupdf", "svgpathtools", "ezdxf", "ifcopenshell")), health.get("optionalDependencies"))
            return
        assert self.client is not None
        response = self.client.get("/health")
        self.check("health:http-status", response.status_code == 200, response.status_code)
        health = response.json()
        self.check("health:status", health.get("status") == "ok", health)
        self.check("health:parser", health.get("parser", {}).get("id") == PARSER_ID and health.get("parser", {}).get("version") == PARSER_VERSION, health.get("parser"))
        features = health.get("features", {})
        self.check("health:features-raster", features.get("raster") is True and features.get("ocr") is True, features)
        self.check("health:features-vector", features.get("svg") is True and features.get("pdf") is True, features)
        self.check("health:features-optional", "dxf" in features and "ifc" in features, features)
        deps = health.get("optionalDependencies", {})
        self.check("health:optional-deps", all(name in deps for name in ("pymupdf", "svgpathtools", "ezdxf", "ifcopenshell", "rapidocr_onnxruntime")), list(deps))

    def check_error_contracts(self) -> None:
        if self.transport != "http":
            # The pipeline path still exercises the same clean error envelope builder.
            from floorplan_worker.errors import UnsupportedInputError

            try:
                recognize_bytes(b"definitely not an image", building_id="12", floor_id="1F", level=1, source_name="fake.png")
                self.check("error:unsupported-http", False, "no error raised")
            except WorkerError as error:
                body = error_output(error, data=b"definitely not an image", source_name="fake.png", building_id="12", floor_id="1F")
                self.check("error:unsupported-envelope", body.get("status") == "unsupported" and body.get("failureType") == "unsupported" and not body.get("floorDrafts") and body.get("error", {}).get("code") == "UNSUPPORTED_CONTENT", body.get("error"))
            return
        assert self.client is not None
        payloads = [
            ("unknown-content", b"definitely not an image", "fake.png", 415, "unsupported", {"UNSUPPORTED_CONTENT"}),
            ("corrupt-png", b"\x89PNG\r\n\x1a\nnot-a-real-png-body", "fake.png", 422, "recognition_failed", {"RASTER_DECODE_FAILED", "RASTER_RECOGNITION_FAILED"}),
            ("corrupt-pdf", b"%PDF-1.4\nthis is not a real pdf", "fake.pdf", 422, "recognition_failed", {"PDF_PARSE_FAILED", "PDF_PAGE_PARSE_FAILED", "PDF_RECOGNITION_FAILED"}),
            ("dxf-dependency-gate", b"0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n", "drawing.dxf", 415, "unsupported", {"OPTIONAL_DEPENDENCY_MISSING", "CAD_PARSER_NOT_IMPLEMENTED"}),
            ("ifc-dependency-gate", b"ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n", "model.ifc", 415, "unsupported", {"OPTIONAL_DEPENDENCY_MISSING", "CAD_PARSER_NOT_IMPLEMENTED"}),
        ]
        for name, data, filename, expected_status, expected_body_status, allowed_codes in payloads:
            response = self.client.post(
                "/recognize",
                files={"file": (filename, data, "application/octet-stream")},
                data={"building_id": "12", "floor_id": "1F", "floor_name": "1F", "level": "1"},
            )
            self.check(f"error:{name}:http-status", response.status_code == expected_status, f"{response.status_code}: {response.text[:200]}")
            try:
                body = response.json()
            except Exception:  # noqa: BLE001
                body = {}
            self.check(f"error:{name}:status", body.get("status") == expected_body_status, body.get("status"))
            self.check(f"error:{name}:no-drafts", body.get("floorDrafts") == [], body.get("floorDrafts"))
            self.check(f"error:{name}:code", (body.get("error") or {}).get("code") in allowed_codes, body.get("error"))
            self.check(f"error:{name}:envelope", body.get("schemaVersion") == SCHEMA_VERSION and isinstance(body.get("warnings"), list) and body.get("failureType") in {"unsupported", "recognition_failed"}, body.get("failureType"))
            if name.endswith("dependency-gate"):
                self.check(f"error:{name}:dependency", (body.get("error") or {}).get("details", {}).get("dependency") in {"ezdxf", "ifcopenshell"}, body.get("error"))

    def check_renamed_and_cli(self, golden: dict[str, Any]) -> None:
        cases = {case["id"]: case for case in golden["cases"]}
        checks = golden.get("invarianceChecks", [])
        for inv in checks:
            case = cases[inv["caseId"]]
            scope = case["scope"]
            expected_sha = case["sha256"]
            if "fixture" in inv:
                fixture = inv["fixture"]
                path = ROOT / fixture
                if not path.is_file():
                    self.check(f"invariance:{inv['id']}:exists", False, str(path))
                    continue
                data = path.read_bytes()
                self.check(f"invariance:{inv['id']}:sha", _sha(data) == expected_sha, f"{_sha(data)} != {expected_sha}")
                result, error = self.run(data, path.name, scope)
                self.check(f"invariance:{inv['id']}:parsed", result is not None, error)
                if result is not None:
                    self.validate_envelope(result, f"invariance:{inv['id']}", expected_sha)
                    self.check(f"invariance:{inv['id']}:status", result.get("status") == case["expected"]["status"], result.get("status"))
                    # geometryHash equality is checked against the canonical case's stored first result.
                    canon_path = ROOT / case["fixtures"][0]
                    canon_result, canon_error = self.run(canon_path.read_bytes(), canon_path.name, scope)
                    self.check(f"invariance:{inv['id']}:canonical", canon_result is not None, canon_error)
                    if canon_result is not None:
                        self.check(f"invariance:{inv['id']}:geometryHash", result.get("diagnostics", {}).get("geometryHash") == canon_result.get("diagnostics", {}).get("geometryHash"), "geometry hash differs for renamed bytes")
                        self.check(f"invariance:{inv['id']}:fileName-metadata", result.get("source", {}).get("fileName") == path.name, result.get("source", {}).get("fileName"))
            elif "sameBytesFixtures" in inv:
                fixtures = inv["sameBytesFixtures"]
                payloads = [(fixture, (ROOT / fixture).read_bytes()) for fixture in fixtures]
                self.check(f"invariance:{inv['id']}:same-bytes", len({_sha(data) for _, data in payloads}) == 1, [fixture for fixture, _ in payloads])
                outputs = []
                for fixture, data in payloads:
                    result, error = self.run(data, Path(fixture).name, scope)
                    self.check(f"invariance:{inv['id']}:parsed:{Path(fixture).name}", result is not None, error)
                    if result is not None:
                        outputs.append((fixture, result))
                if len(outputs) >= 2:
                    reference = outputs[0][1]
                    for fixture, result in outputs[1:]:
                        self.check(f"invariance:{inv['id']}:geometryHash:{Path(fixture).name}", result.get("diagnostics", {}).get("geometryHash") == reference.get("diagnostics", {}).get("geometryHash"), "geometry hash differs")
                        self.check(f"invariance:{inv['id']}:status:{Path(fixture).name}", result.get("status") == reference.get("status"), "status differs")
                        self.check(f"invariance:{inv['id']}:counts:{Path(fixture).name}", len(result.get("floorDrafts", [])) == len(reference.get("floorDrafts", [])), "floor count differs")
            elif "extensions" in inv:
                fixture = inv["fixture"]
                source_path = ROOT / fixture
                data = source_path.read_bytes()
                canonical_result, canonical_error = self.run(data, Path(fixture).name, scope)
                self.check(f"invariance:{inv['id']}:canonical", canonical_result is not None, canonical_error)
                with tempfile.TemporaryDirectory(prefix="rl-worker-check-") as temp_dir:
                    for extension in inv["extensions"]:
                        renamed = Path(temp_dir) / f"renamed-upload{extension}"
                        renamed.write_bytes(data)
                        result, error = self.run(renamed.read_bytes(), renamed.name, scope)
                        self.check(f"invariance:{inv['id']}:parsed:{extension}", result is not None, error)
                        if result is not None and canonical_result is not None:
                            self.check(f"invariance:{inv['id']}:geometryHash:{extension}", result.get("diagnostics", {}).get("geometryHash") == canonical_result.get("diagnostics", {}).get("geometryHash"), "geometry hash differs for renamed extension")
                            self.check(f"invariance:{inv['id']}:status:{extension}", result.get("status") == canonical_result.get("status"), "status differs for renamed extension")
                    # CLI: same renamed bytes through the CLI JSON path.
                    temp_file = Path(temp_dir) / "cli-renamed-upload.txt"
                    temp_file.write_bytes(data)
                    cli_json = Path(temp_dir) / "cli-out.json"
                    cli_scope = scope
                    command = [
                        sys.executable,
                        str(WORKER_DIR / "cli.py"),
                        "--input",
                        str(temp_file),
                        "--building-id",
                        str(cli_scope["building_id"]),
                        "--floor-id",
                        str(cli_scope["floor_id"]),
                        "--floor-name",
                        str(cli_scope.get("floor_name", cli_scope["floor_id"])),
                        "--level",
                        str(cli_scope["level"]),
                        "--json-out",
                        str(cli_json),
                        "--compact",
                    ]
                    completed = subprocess.run(command, cwd=str(ROOT), capture_output=True, text=True, encoding="utf-8", timeout=180)
                    self.check(f"invariance:{inv['id']}:cli-exit", completed.returncode == 0, completed.stderr[-500:] or completed.stdout[-500:])
                    cli_result: dict[str, Any] | None = None
                    if cli_json.is_file():
                        try:
                            cli_result = json.loads(cli_json.read_text(encoding="utf-8"))
                        except Exception as error:  # noqa: BLE001
                            self.check(f"invariance:{inv['id']}:cli-json", False, str(error))
                    self.check(f"invariance:{inv['id']}:cli-json", cli_result is not None, "no JSON file written")
                    if cli_result is not None and canonical_result is not None:
                        self.check(f"invariance:{inv['id']}:cli-geometryHash", cli_result.get("diagnostics", {}).get("geometryHash") == canonical_result.get("diagnostics", {}).get("geometryHash"), "CLI geometry hash differs")
                        self.check(f"invariance:{inv['id']}:cli-status", cli_result.get("status") == canonical_result.get("status"), cli_result.get("status"))
                        self.check(f"invariance:{inv['id']}:cli-source-name", cli_result.get("source", {}).get("fileName") == temp_file.name, cli_result.get("source", {}).get("fileName"))
                    # CLI clean error path for unsupported content with a misleading .png name.
                    bad_file = Path(temp_dir) / "not-an-image.png"
                    bad_file.write_text("definitely not an image", encoding="utf-8")
                    bad_json = Path(temp_dir) / "cli-error.json"
                    bad_command = [
                        sys.executable,
                        str(WORKER_DIR / "cli.py"),
                        "--input",
                        str(bad_file),
                        "--building-id",
                        "12",
                        "--floor-id",
                        "1F",
                        "--json-out",
                        str(bad_json),
                        "--compact",
                    ]
                    bad_completed = subprocess.run(bad_command, cwd=str(ROOT), capture_output=True, text=True, encoding="utf-8", timeout=120)
                    self.check(f"invariance:{inv['id']}:cli-error-exit", bad_completed.returncode == 2, f"exit {bad_completed.returncode}: {bad_completed.stderr[-300:]}")
                    error_body: dict[str, Any] | None = None
                    if bad_json.is_file():
                        try:
                            error_body = json.loads(bad_json.read_text(encoding="utf-8"))
                        except Exception:  # noqa: BLE001
                            error_body = None
                    self.check(f"invariance:{inv['id']}:cli-error-json", error_body is not None and error_body.get("status") == "unsupported" and error_body.get("error", {}).get("code") == "UNSUPPORTED_CONTENT", error_body)

    def check_phase0_evidence(self, golden: dict[str, Any]) -> None:
        evidence_path = ROOT / golden["paths"]["phase0Evidence"]
        self.check("phase0:evidence-exists", evidence_path.is_file(), str(evidence_path))
        if not evidence_path.is_file():
            return
        try:
            evidence = json.loads(evidence_path.read_text(encoding="utf-8"))
        except Exception as error:  # noqa: BLE001
            self.check("phase0:evidence-readable", False, str(error))
            return
        by_file = {item.get("file"): item for item in evidence.get("results", []) if "diagnostics" in item}
        baseline_items = golden.get("phase0Baseline", {}).get("items", {})
        for name, baseline in baseline_items.items():
            if baseline is None:
                continue
            record = by_file.get(name)
            self.check(f"phase0:evidence-has:{name}", record is not None, name)
            if record is None:
                continue
            diagnostics = record["diagnostics"]
            self.check(
                f"phase0:evidence-matches-golden:{name}",
                record.get("status") == baseline.get("status")
                and diagnostics.get("wallCount") == baseline.get("walls")
                and diagnostics.get("spaceCount") == baseline.get("spaces")
                and len(diagnostics.get("elevatorCandidates") or []) == baseline.get("elevatorCandidates"),
                {"evidence": {"status": record.get("status"), "walls": diagnostics.get("wallCount"), "spaces": diagnostics.get("spaceCount"), "elevators": len(diagnostics.get("elevatorCandidates") or [])}, "golden": baseline},
            )

    def check_unsupported_formats(self) -> None:
        # The CLI/HTTP error contract already covers DXF/IFC.  Keep a content
        # sniffing guard here: a supported extension on unsupported bytes must
        # still fail as unsupported, not be dispatched by extension.
        if self.transport == "http":
            assert self.client is not None
            response = self.client.post(
                "/recognize",
                files={"file": ("looks-like-a-plan.png", b"PK\x03\x04 not a png", "image/png")},
                data={"building_id": "12", "floor_id": "1F", "floor_name": "1F", "level": "1"},
            )
            body = response.json() if response.status_code in (415, 422) else {}
            self.check("sniffing:misleading-extension-status", response.status_code == 415, response.status_code)
            self.check("sniffing:misleading-extension-envelope", body.get("status") == "unsupported" and body.get("source", {}).get("detectedFormat") == "unknown", body.get("source"))

    def summary(self, elapsed: float) -> dict[str, Any]:
        passed = sum(1 for item in self.checks if item["pass"])
        failed = len(self.checks) - passed
        failed_checks = [item for item in self.checks if not item["pass"]]
        return {
            "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "parser": {"id": PARSER_ID, "version": PARSER_VERSION},
            "transport": self.transport,
            "elapsedSeconds": round(elapsed, 2),
            "totalChecks": len(self.checks),
            "passed": passed,
            "failed": failed,
            "ok": failed == 0,
            "checksIncluded": "all" if self.full_checks else "failures-only",
            "checks": self.checks if self.full_checks else failed_checks,
            "cases": self.case_summaries,
            "legacyPhase0Comparison": self.legacy_comparison,
            "notes": [
                "Golden cases are matched by SHA-256 of input bytes; file names are metadata only.",
                "The legacy fixed-sample Node adapter was not modified by this worker.",
                "Raster geometry, rooms and lift/stair candidates are automatic drafts and require human review.",
                "Passing individual checks are summarized by totalChecks/passed; pass --full-checks to include every check in the report.",
            ],
        }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Golden validation for the RapideLoop floor-plan worker")
    parser.add_argument("--transport", choices=["http", "pipeline"], default="http", help="http = FastAPI TestClient (real endpoint), pipeline = direct function calls")
    parser.add_argument("--golden", type=Path, default=GOLDEN_PATH)
    parser.add_argument("--report-out", type=Path, default=None, help="Write the JSON report (default: worker/evidence/check-report.json)")
    parser.add_argument("--no-report", action="store_true")
    parser.add_argument("--full-checks", action="store_true", help="Include every individual passing check in the JSON report (large)")
    args = parser.parse_args(argv)

    started = time.time()
    golden = json.loads(args.golden.read_text(encoding="utf-8"))
    checker = CheckWorker(args.transport, full_checks=args.full_checks)
    checker.check_health()
    checker.check_phase0_evidence(golden)
    for case in golden["cases"]:
        checker.run_case(golden, case)
    checker.check_renamed_and_cli(golden)
    checker.check_error_contracts()
    checker.check_unsupported_formats()
    report = checker.summary(time.time() - started)
    report_path = args.report_out or DEFAULT_REPORT
    if not args.no_report:
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({key: report[key] for key in ("ok", "transport", "totalChecks", "passed", "failed", "elapsedSeconds", "cases", "legacyPhase0Comparison")}, ensure_ascii=False, indent=2))
    if report["failed"]:
        print("\nFAILED CHECKS:", file=sys.stderr)
        for item in report["checks"]:
            if not item["pass"]:
                print(f" - {item['check']}: {item['detail']}", file=sys.stderr)
    print(f"\nreport: {report_path}")
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
