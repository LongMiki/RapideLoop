"""Shared pytest fixtures for the worker tests.

The tests run against the real FastAPI app (TestClient) and the shared pipeline.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

WORKER_DIR = Path(__file__).resolve().parents[1]
ROOT = WORKER_DIR.parent
SAMPLES = ROOT / "spikes" / "parser" / "samples"
FIXTURES = WORKER_DIR / "fixtures"

sys.path.insert(0, str(WORKER_DIR))


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient

    import app as app_module

    with TestClient(app_module.app) as test_client:
        yield test_client


@pytest.fixture(scope="session")
def recognize():
    """Cached direct pipeline calls, keyed by fixture name/name/floor scope."""
    from floorplan_worker.pipeline import recognize_bytes

    cache: dict[tuple[str, str, str, int, str], dict] = {}

    def run(name: str, *, floor_id: str = "1F", floor_name: str | None = None, level: int = 1, source_name: str | None = None, data: bytes | None = None) -> dict:
        if data is None:
            path = SAMPLES / name if (SAMPLES / name).exists() else FIXTURES / name
            data = path.read_bytes()
        key = (name, floor_id, floor_name or floor_id, level, source_name or name)
        if key not in cache:
            cache[key] = recognize_bytes(
                data,
                building_id="12",
                floor_id=floor_id,
                floor_name=floor_name or floor_id,
                level=level,
                source_name=source_name or name,
            )
        return cache[key]

    return run
