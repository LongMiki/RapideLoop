#!/usr/bin/env python3
"""RapideLoop Phase 4 FastAPI worker service.

Run:
    uvicorn app:app --app-dir worker --host 127.0.0.1 --port 8790
or:
    python -m uvicorn app:app --host 127.0.0.1 --port 8790   (from worker/)

Endpoints:
    GET  /health     parser id/version, feature flags, optional dependency status
    POST /recognize  multipart: file + building_id, floor_id, floor_name, level
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from fastapi import FastAPI, File, Form, UploadFile  # noqa: E402
from fastapi.responses import JSONResponse  # noqa: E402

from floorplan_worker.constants import (  # noqa: E402
    API_VERSION,
    PARSER_ID,
    PARSER_VERSION,
    SERVICE_ID,
)
from floorplan_worker.deps import health_payload  # noqa: E402
from floorplan_worker.errors import WorkerError  # noqa: E402
from floorplan_worker.pipeline import error_output, recognize_bytes  # noqa: E402

app = FastAPI(
    title="RapideLoop floor-plan recognition worker",
    version=PARSER_VERSION,
    description="Content-only raster/vector floor-plan recognition (Phase 4).",
)


@app.get("/health")
def health() -> dict:
    payload = health_payload()
    payload["service"] = SERVICE_ID
    payload["apiVersion"] = API_VERSION
    payload["parser"] = {"id": PARSER_ID, "version": PARSER_VERSION}
    return payload


@app.get("/")
def root() -> dict:
    return {
        "service": SERVICE_ID,
        "parser": {"id": PARSER_ID, "version": PARSER_VERSION},
        "apiVersion": API_VERSION,
        "endpoints": ["GET /health", "POST /recognize"],
    }


@app.post("/recognize")
def recognize(
    file: UploadFile = File(..., description="PNG/JPG/JPEG/WebP/BMP/TIFF/PDF/SVG (content-sniffed)"),
    building_id: str = Form(...),
    floor_id: str = Form(...),
    floor_name: str = Form(""),
    level: int = Form(1),
):
    """Recognize one uploaded file.

    200: ParserOutput-like object for recognized content (status may be
    ok/needs_review/points_missing/recognition_failed).
    415: clean error envelope for unsupported content or a missing optional
    dependency (status `unsupported`).
    422: clean error envelope for malformed/corrupt content that sniffed as a
    supported format (status `recognition_failed`); FastAPI also uses 422 for
    missing/invalid form fields.
    """
    started = time.perf_counter()
    data = file.file.read()
    source_name = file.filename or "upload"
    try:
        return recognize_bytes(
            data,
            building_id=building_id,
            floor_id=floor_id,
            floor_name=floor_name,
            level=level,
            source_name=source_name,
        )
    except WorkerError as error:
        body = error_output(
            error,
            data=data,
            source_name=source_name,
            building_id=building_id,
            floor_id=floor_id,
            started=started,
        )
        return JSONResponse(status_code=error.http_status, content=body)


if __name__ == "__main__":  # pragma: no cover
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8790)
