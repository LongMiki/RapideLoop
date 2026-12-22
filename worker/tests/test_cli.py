"""CLI tests: success JSON and clean unsupported error with misleading extension."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

from conftest import ROOT, SAMPLES, WORKER_DIR


def _run_cli(args: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(WORKER_DIR / "cli.py"), *args],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=180,
    )


def test_cli_parses_svg_to_json(tmp_path: Path):
    output = tmp_path / "out.json"
    completed = _run_cli(
        [
            "--input",
            str(SAMPLES / "vector-3f-demo.svg"),
            "--building-id",
            "12",
            "--floor-id",
            "3F",
            "--floor-name",
            "3F",
            "--level",
            "3",
            "--json-out",
            str(output),
            "--compact",
        ]
    )
    assert completed.returncode == 0, completed.stderr
    body = json.loads(output.read_text(encoding="utf-8"))
    assert body["status"] == "ok"
    assert body["parser"] == {"id": "rl-floorplan-worker", "version": "0.2.0"}
    assert len(body["floorDrafts"]) == 1
    assert body["floorDrafts"][0]["provenance"]["source"] == "vector"
    assert body["diagnostics"]["geometryHash"]
    # stdout is also parseable JSON for the same result.
    stdout_body = json.loads(completed.stdout)
    assert stdout_body["diagnostics"]["geometryHash"] == body["diagnostics"]["geometryHash"]


def test_cli_unsupported_content_uses_error_envelope_and_exit_code(tmp_path: Path):
    misleading = tmp_path / "not-a-floorplan.png"
    misleading.write_text("definitely not an image", encoding="utf-8")
    output = tmp_path / "error.json"
    completed = _run_cli(
        [
            "--input",
            str(misleading),
            "--building-id",
            "12",
            "--floor-id",
            "1F",
            "--json-out",
            str(output),
            "--compact",
        ]
    )
    assert completed.returncode == 2, completed.stderr
    body = json.loads(output.read_text(encoding="utf-8"))
    assert body["status"] == "unsupported"
    assert body["failureType"] == "unsupported"
    assert body["error"]["code"] == "UNSUPPORTED_CONTENT"
    assert body["floorDrafts"] == []
    assert body["source"]["fileName"] == "not-a-floorplan.png"
