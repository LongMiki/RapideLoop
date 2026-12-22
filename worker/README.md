# RapideLoop Phase 4 · Python floor-plan recognition worker

Self-contained Python service + CLI + tests for **content-driven, deterministic**
floor-plan recognition. It is the new generic pipeline behind the unchanged
legacy fixed-sample Node adapter. Recognition never dispatches on file name or
extension; the same bytes uploaded under a different name produce the same
geometry (`diagnostics.geometryHash`).

- Parser/service: `rl-floorplan-worker 0.2.0`, output schema `0.1.0`
- Default HTTP port: **8790**
- Core: Phase 0-style RapidOCR + OpenCV/scikit-image baseline + explicit
  preprocessing + staircase candidates + vector SVG/PDF.
- **Not** an LLM pipeline and not the out-of-domain Yytsi U-Net.
- Closed clean JSON error contract for unsupported/parse failures.

The legacy Phase 0 parser under `spikes/parser/`, the reusable sample set, the
map server and the frontend were not modified by this worker.

## 1. Install and run

Recommended from the repository root (creates `.venv` and installs the runtime
and vector extras; `start-demo.cjs` and the worker start scripts prefer it):

```powershell
.\setup-demo.ps1     # Windows
# ./setup-demo.sh    # Linux/macOS
```

Manual alternative:

```powershell
# From the repository root
python -m pip install -r worker/requirements.txt
python -m pip install -r worker/requirements-vector.txt   # SVG paths + PDF
python -m pip install -r worker/requirements-dev.txt      # pytest + httpx (tests)
```

`python-multipart` is required by FastAPI for the multipart `/recognize` form.
The validated environment is Python 3.13.5 on Windows; exact tested versions
are pinned in the requirements files.

Start the service:

```powershell
# Windows
.\worker\start.ps1

# Or directly (from the repository root)
python -m uvicorn app:app --app-dir worker --host 127.0.0.1 --port 8790
```

```bash
# Linux/macOS
./worker/start.sh
```

`start.ps1` accepts `-HostAddress`/`-Port`; `start.sh` honours
`RL_WORKER_HOST`/`RL_WORKER_PORT`.

### Endpoint examples

```powershell
curl.exe -s http://127.0.0.1:8790/health

curl.exe -s -X POST http://127.0.0.1:8790/recognize `
  -F "file=@spikes/parser/samples/12-3F-normal.png" `
  -F "building_id=12" -F "floor_id=3F" -F "floor_name=3F" -F "level=3"
```

### CLI

```powershell
python worker/cli.py --input spikes/parser/samples/liwan-house.png `
  --building-id 12 --floor-id 1F --floor-name 1F --level 1 `
  --json-out worker/out/liwan.json

# package form (worker/ on PYTHONPATH / cwd)
python -m floorplan_worker.cli --input spikes/parser/samples/vector-3f-demo.svg `
  --floor-id 3F --level 3 --json-out worker/out/vector.json
```

CLI exit codes: `0` = a ParserOutput-like JSON result was produced (even when
its status is `recognition_failed` / `points_missing`; the status is in the
JSON), `2` = unsupported content/optional dependency, `3` = parse error,
`1` = input path could not be read. The CLI and HTTP service call the same
`floorplan_worker.pipeline.recognize_bytes`.

## 2. HTTP contract

### `GET /health`

Returns service/parser ids and versions, feature flags, optional dependency
availability (`pymupdf`, `svgpathtools`, `ezdxf`, `ifcopenshell`, OCR/CV/HTTP
libraries), supported formats, and the default port. Example shape:

```json
{
  "status": "ok",
  "parser": {"id": "rl-floorplan-worker", "version": "0.2.0"},
  "features": {"raster": true, "svg": true, "pdf": true, "dxf": false, "ifc": false, "staircases": true},
  "optionalDependencies": {"pymupdf": {"available": true, "version": "1.28.2"}, "ezdxf": {"available": false}},
  "supportedFormats": {"raster": ["png", "jpeg", "webp", "bmp", "tiff"], "vector": ["svg", "pdf"], "dependency_gated": ["dxf", "ifc"]}
}
```

`features.dxf`/`features.ifc` are false in this build even if the optional
library is installed; see [Vector/CAD support](#7-vector-and-cad-support).

### `POST /recognize`

`multipart/form-data`:

| field | type | required | meaning |
| --- | --- | --- | --- |
| `file` | binary | yes | PNG/JPG/JPEG/WebP/BMP/TIFF/PDF/SVG; DXF/IFC are dependency-gated |
| `building_id` | string | yes | copied to `source.targetBuildingId`; not used for recognition |
| `floor_id` | string | yes | floor draft id / source target |
| `floor_name` | string | no | defaults to `floor_id` |
| `level` | int | no | defaults to `1` |

**200 OK** when the content is supported and decoded. The body is
`ParserOutput`-like:

```json
{
  "schemaVersion": "0.1.0",
  "parser": {"id": "rl-floorplan-worker", "version": "0.2.0"},
  "source": {
    "fileName": "12-3F-normal.png", "mimeType": "image/png",
    "sha256": "6782c8ea...", "widthPx": 1600, "heightPx": 900,
    "kind": "raster", "targetBuildingId": "12", "targetFloorId": "3F",
    "detectedFormat": "png", "byteSize": 51036
  },
  "status": "ok",
  "failureType": null,
  "failureTypes": ["scale_unconfirmed"],
  "warnings": [{"code": "NO_SCALE", "message": "...", "severity": "warn", "confidence": 0.3}],
  "floorDrafts": [{
    "id": "3F", "name": "3F", "level": 3,
    "coordinateSystem": {"normalized": {"origin": "top-left", "uAxis": "right", "vAxis": "down", "uRange": [0,1], "vRange": [0,1]}, "source": {"widthPx": 1600, "heightPx": 900, "fileName": "12-3F-normal.png"}, "metric": {"scaleKnown": false}},
    "provenance": {"source": "raster", "precision": "approximate", "label": "...", "note": "..."},
    "alignment": {"status": "needs_confirmation", "reference": "none", "note": "..."},
    "footprint": {"polygon": [{"u": 0.1, "v": 0.1}], "confidence": 0.4, "source": "raster"},
    "walls": [{"id": "wall-1", "kind": "interior", "points": [{"u": 0.09, "v": 0.08}, {"u": 0.3, "v": 0.08}], "source": "raster", "confidence": 0.6}],
    "spaces": [{"id": "space-1", "kind": "room", "label": "Room", "polygon": [{"u": 0.2, "v": 0.3}], "confidence": 0.7}],
    "doors": [{"id": "door-1", "kind": "elevator", "center": {"u": 0.35, "v": 0.48}, "shaftId": "shaft-1", "confidence": 0.82}],
    "shafts": [{"id": "shaft-1", "kind": "unknown", "polygon": [{"u": 0.3, "v": 0.4}], "confidence": 0.82}],
    "elevators": [{"id": "elev-1", "shaftId": "shaft-1", "kind": "unknown", "doorIds": ["door-1"], "center": {"u": 0.35, "v": 0.48}, "confidence": 0.82}],
    "staircases": [],
    "labels": [{"id": "label-1", "text": "Room", "kind": "room", "center": {"u": 0.2, "v": 0.3}, "bbox": {"u0": 0.2, "v0": 0.3, "u1": 0.3, "v1": 0.35}, "confidence": 0.8}],
    "recognition": {"overallConfidence": 0.85, "warnings": []},
    "status": "ok", "failureType": null, "failureTypes": ["scale_unconfirmed"]
  }],
  "diagnostics": {
    "detectedFormat": "png", "mimeType": "image/png", "formatDetail": "PNG signature",
    "byteSize": 51036, "inputSha256": "6782c8ea...", "floorCount": 1,
    "processTimeMs": 1665.2, "durationSeconds": 1.67, "scaleConfirmed": false,
    "stages": [{"floorId": "3F", "status": "ok", "wallCount": 162, "spaceCount": 6, "elevatorCandidateCount": 2, "stairCount": 0}],
    "floors": [{"format": "raster", "dimensions": [1600, 900], "preprocessing": {"steps": [], "metrics": {}, "mapping": {}}, "elevatorCandidates": []}],
    "reproducibility": {"geometryHash": "2af09bd4...", "algorithm": "sha256(canonical JSON of floorDrafts with coordinateSystem.source.fileName removed)", "deterministic": true}
  }
}
```

Contract details:

- **Geometry is `Point2` `{u,v}` everywhere the TwinFloor contract uses
  points**: wall points, space polygons, footprint, shaft polygons, door
  centres, stair polygons, label centres. Labels/boxes also carry `SourceBox`
  `{u0,v0,u1,v1}`. Coordinates are normalized `0..1` relative to the
  EXIF-oriented source image, top-left origin, u right, v down. The same
  values are used by 2D rendering and `u→X, v→Z` 3D conversion.
- **Source metadata is kept** (`source.fileName/mimeType/sha256/widthPx/heightPx/
  kind/targetBuildingId/targetFloorId`). `source.fileName` is metadata only.
- **Provenance** (`floor.provenance`) uses `source: "raster" | "vector"`,
  `precision: "approximate" | "vector"`, a human label and note.
- **Alignment** (`floor.alignment`) is additive to TwinFloor. Without a shared
  grid/control-point reference every draft uses
  `status: "needs_confirmation"` (contract values: `base`, `aligned`,
  `needs_confirmation`), `reference: "none"`, and a note. No floor-alignment
  transform is invented.
- **Defaults:** `scaleKnown=false`; metric fields (`floorToFloorMeters`,
  `wallHeightMeters`, ...) are display defaults and must not be published as
  surveyed values.
- **Additive fields** beyond the frozen TS contract: top-level
  `failureType`, `failureTypes`, `diagnostics`; per-floor `status`,
  `failureType`, `failureTypes`, `alignment`; and an elevator `center`
  (`Point2`, lift-door centre) for downstream views. Warning code
  `STAIR_CANDIDATE_UNCONFIRMED` is an additive extension; other codes come
  from the contract.
- **`processTimeMs`/`durationSeconds` are the only timing fields** and are
  excluded from the deterministic geometry hash.

### Text/status/failure semantics

`status` is the authoritative result state:

| status | meaning |
| --- | --- |
| `ok` | walls+spaces and lift points recovered, no review-triggering warning. Still an automatic draft requiring review. |
| `needs_review` | draft exists with candidates, but a warning requires human review (unconfirmed lift/stair, unresolved rooms, low resolution, weak confidence). |
| `points_missing` | structure exists but no elevator/shaft/door candidates; manual point placement required. |
| `recognition_failed` | no usable structure (walls+spaces) and/or the source could not be parsed. |
| `unsupported` | unsupported content or missing optional dependency; no draft. |

`failureType` is the single primary display value: `null` for `ok`, otherwise
the highest-priority applicable type. `failureTypes` lists **all** applicable
failure/caveat classes (including the non-blocking `scale_unconfirmed`), in
priority order:

`unsupported` > `recognition_failed` > `structure_missing` > `points_missing` > `elevator_candidate_missing` > `scale_unconfirmed`

- `structure_missing`: walls and/or footprint absent.
- `points_missing` / `elevator_candidate_missing`: no lift/shaft/door point
  candidates (both are emitted together for that condition).
- `scale_unconfirmed`: no reliable scale/dimension chain; almost every draft
  has this caveat, so it does not by itself force a non-ok status.
- `needs_review` drafts whose only listed failure class is `scale_unconfirmed`
  have `failureType: "scale_unconfirmed"`; the warning list carries the actual
  review reason.

Warnings use `severity` `info | warn | error`: `info` = informational (draft
still usable after review), `warn` = requires review / may reduce reliability,
`error` = must not be used (error envelopes). Common codes: `NO_SCALE`,
`LOW_RESOLUTION`, `TEXT_UNREADABLE`, `ROOM_UNRESOLVED`,
`ELEVATOR_CANDIDATE_UNCONFIRMED`, `ELEVATOR_LABEL_UNREADABLE`,
`PARSER_FALLBACK_MANUAL`, `SKEW_DETECTED`, `CURVE_APPROXIMATED`,
`UNSUPPORTED_OBJECT`, plus the additive `STAIR_CANDIDATE_UNCONFIRMED`.

### Error envelope (HTTP 415 / 422)

- **415** = content is unsupported, or a recognized optional format (DXF/IFC)
  is missing its dependency; `status: "unsupported"`.
- **422** = content sniffed as a supported format but could not be
  decoded/parsed; `status: "recognition_failed"`.
- **Missing/invalid multipart form fields** use FastAPI's standard 422
  `{"detail":[...]}` validation response (not the recognition envelope).

Example 415/422 body (same shape):

```json
{
  "schemaVersion": "0.1.0",
  "parser": {"id": "rl-floorplan-worker", "version": "0.2.0"},
  "source": {"fileName": "fake.png", "mimeType": "application/octet-stream", "sha256": "...", "widthPx": 0, "heightPx": 0, "kind": "unknown", "detectedFormat": "unknown"},
  "status": "unsupported",
  "failureType": "unsupported",
  "failureTypes": ["unsupported"],
  "warnings": [{"code": "UNSUPPORTED_OBJECT", "message": "...", "severity": "error", "confidence": 0.0}],
  "floorDrafts": [],
  "error": {"code": "UNSUPPORTED_CONTENT", "message": "...", "details": {"detectedFormat": "unknown"}},
  "diagnostics": {"detectedFormat": "unknown", "processTimeMs": 0.2, "cleanErrorEnvelope": true, "optionalDependencies": {}},
}
```

Error codes include `UNSUPPORTED_CONTENT`, `OPTIONAL_DEPENDENCY_MISSING`,
`CAD_PARSER_NOT_IMPLEMENTED`, `RASTER_DECODE_FAILED`,
`RASTER_RECOGNITION_FAILED`, `SVG_PARSE_FAILED`, `PDF_PARSE_FAILED`,
`PDF_ENCRYPTED`, `PDF_PAGE_PARSE_FAILED`, `NO_FLOORS_PRODUCED`.

## 3. Content sniffing

`floorplan_worker/sniff.py` detects signatures only: PNG, JPEG, WebP, BMP,
TIFF, PDF (`%PDF-`), SVG XML root, ASCII/binary DXF markers, IFC
(`ISO-10303-21;`). Unknown content → 415. File names/extensions are copied to
`source.fileName` metadata and are never consulted for format dispatch or
recognition. No temp input file is required by the service; bytes are decoded
in memory (PDF pages are rasterized in memory). Uploaded `content_type` is also
ignored for dispatch; `source.mimeType` is content-derived.

An identical-bytes fixture with a `.bin` extension and a runtime copy with
`.txt`/`.jpg`/`.webp` extensions are covered by the golden checker and produce
the same geometry hash as the original fixture.

## 4. Raster pipeline

`floorplan_worker/raster.py` reuses the Phase 0 detector logic (RapidOCR labels,
LSD wall segments, convex-hull footprint, colour-fill/marker-watershed spaces,
X-in-rectangle and dark-door lift candidates) so known counts remain
comparable. New orchestration adds:

1. explicit preprocessing with an invertible working→source mapping;
2. Point2 normalization and remapping of every geometry element to source
   coordinates;
3. conservative staircase candidates;
4. provenance/alignment;
5. failure/status classification;
6. reproducible diagnostics.

### Preprocessing (`floorplan_worker/preprocess.py`)

Every step records `applied`, a `reason` when skipped, and its parameters.
Order: EXIF orientation → perspective correction → denoise → CLAHE → low-res
OCR scaling → skew/deskew → Otsu threshold availability. `diagnostics.preprocessing`
contains the steps, quality metrics, the EXIF record and the composed
working→source matrix.

| step | policy |
| --- | --- |
| **EXIF orientation** | Decode with Pillow `ImageOps.exif_transpose`; record raw/oriented sizes and orientation tag. Source coordinates refer to the EXIF-oriented image. |
| **Perspective correction** | Conservative page-quad detection (Canny contour, 4 convex corners, contour area ≥ 40% of canvas, bbox coverage ≥ 50%, at least 6° corner-angle deviation). Applied only when confident; warps to the quadrilateral and composes a homography back to the source. Otherwise skipped with reason. |
| **Denoise** | `fastNlMeansDenoisingColored` only when the robust Laplacian noise estimate > 18.0; otherwise skipped. |
| **CLAHE** | LAB-L CLAHE (`clipLimit=2.0`, 8×8 tiles) only for genuinely low contrast (p99 < 246, p99−p1 < 215, p1 > 25); otherwise skipped with the measured metrics. |
| **Low-res scaling** | For long edge < 1300px, the **OCR working copy** is upscaled up to 2× to a 1600px long edge and OCR boxes are mapped back; geometry stays at source resolution. This is deliberate: full-image upscale changed Phase 0 wall/room counts and produced false lift candidates on the low-res stress fixtures. Applied/skipped is recorded with `scope: "ocr_working_copy"`. |
| **Skew estimate/deskew** | LSD near-axis segments, 0.25° weighted histogram, smoothed support; requires ≥12 segments, ≥0.55 support and an off-axis angle in 1°..15°. Applies a same-canvas rotation and maps geometry back; emits `SKEW_DETECTED`. Otherwise records the candidate angle and why it was rejected. |
| **Binarization** | Otsu threshold is always computed and reported (`available: true`, `threshold`), but `applied: false`: the primary pipeline keeps grayscale/colour to preserve room fills and anti-aliased strokes. |

The mapper composes inverse perspective, inverse scale (if geometry scaling is
ever enabled) and inverse deskew affine transforms. OCR boxes are mapped back
to the working image before the final working→source mapping. This avoids the
common bug of returning coordinates in the deskewed/upscaled image.

The skew-lowres Liwan fixture is deskewed (step `skew_deskew` applied) and its
`SKEW_DETECTED` warning plus wall count delta are visible in the golden report.

### Structured output

- `walls`: kind `exterior/interior/unknown` (Phase 0's convex-hull edge test),
  confidence, source `raster`, display-default metric thickness/height.
- `spaces`: kind from OCR text (`room/corridor/hall/lobby/stairwell/...`),
  polygon, confidence and source bounds; colour-fill or marker-watershed.
- `doors`, `shafts`, `elevators`: lift candidates with shaft/door ids and
  confidence; unconfirmed X-symbols retain warnings.
- `staircases`: **new**. Conservative candidates require stair OCR words
  (`STAIR*`, `STEP*`, `楼梯/扶梯/台阶`) plus either a stair-labelled space
  polygon containing the label or a compact group of ≥5 parallel,
  regularly-spaced line segments near the label. Confidence stays below 0.72
  and every candidate emits `STAIR_CANDIDATE_UNCONFIRMED`; stair text without
  confirmed geometry produces a warning but no staircase. The WH2 fixture
  yields one low-confidence candidate; the authored 3F plan yields none.
- `labels`: all OCR labels with kind/center/bbox/confidence.
- `recognition.overallConfidence`, warnings, footprint.

### Known raster limitations

- Walls are LSD candidates and include hatching/furniture; rooms can leak
  through doorways; the footprint is a low-confidence convex hull.
- `floor-plan-5` still yields zero rooms under the conservative seed filter
  (known Phase 0 limitation).
- The UI screenshot is not rejected outright (`needs_review`, not `ok`);
  a semantic non-plan classifier is future work.
- No reliable metric scale is recovered.
- Low-res geometry is intentionally not upscaled (see above).
- OCR/CV results are deterministic for a given library/model version on CPU;
  a different ONNX/OpenCV/skimage version may shift counts within golden
  ranges.

## 5. Vector and CAD support

### SVG — supported directly

`floorplan_worker/svg.py` uses ElementTree for `rect`, `polygon`, `polyline`,
`line`, `circle`, `ellipse`, `text` and common group/element transforms
(matrix/translate/scale/rotate/skew), and `svgpathtools` for `path` (if
available; otherwise basic M/L/H/V/Z fallback for paths without curves and
unsupported paths are reported). Curves are flattened and `CURVE_APPROXIMATED`
is emitted. ViewBox/user units define the normalized coordinate system.

Classification: light filled closed shapes become footprint/spaces; dark
stroked shapes produce wall segments (collinear overlaps merged); closed dark
fill symbols matched to elevator OCR text become shaft/door/elevator
candidates; stair text plus a matching stair-labelled space can produce a
staircase. Output uses `provenance.source=vector`, `precision=vector`, and
`alignment.status=needs_confirmation`.

Not supported: CSS `<style>`/class-selector styling, `<image>`, `<use>`,
nested SVG viewBoxes, patterns/masks/clip paths, text layout/font metrics
(text boxes are estimated), holes/compound paths. These are skipped and
reported as `UNSUPPORTED_OBJECT`; an SVG containing only an embedded image is
not rasterized by this worker (convert to PNG/PDF first). The authored SVG
fixture produces 6 spaces, 10 merged walls, 2 lift elevators and 8 labels.

### PDF — supported via PyMuPDF

`floorplan_worker/pdf.py` opens with PyMuPDF. For each page:

- If page rotation is 0 and the page has meaningful vector drawings
  (stroke/fill primitives beyond a full-page background), parse vector
  geometry/text directly (`usedVector: true`, vector provenance).
- Otherwise rasterize the page (zoom follows embedded image resolution,
  clamped 1.0–3.0) and run the generic raster pipeline
  (`usedVector: false`, raster provenance).
- **Every page is processed.** A multi-page PDF returns one `floorDraft` per
  page. A page parse failure fails the whole request with a 422 envelope
  rather than silently dropping the page.

Multi-page identity convention (deterministic placeholder for review): page 1
keeps the requested `floor_id`/`floor_name`/`level`; page N>1 gets
`f"{floor_id}-pN"`, `f"{floor_name} (page N)"`, and `level + (N-1)`.
`coordinateSystem.source.page` records the actual page. The client should map
these placeholders to real floors during review.

The sample two-page PDF has image-only pages; both are rasterized (2 drafts,
8 and 19 spaces). `source.kind` is `raster` (mixed page kinds use `unknown` at
the file level; each floor's provenance says `raster` or `vector`).

If PyMuPDF is absent, PDF content fails cleanly with
`OPTIONAL_DEPENDENCY_MISSING` (415).

### DXF / IFC — detected and explicitly gated, not semantically parsed

DXF/IFC content is sniffed by signature. In this build:

- library absent → HTTP 415, `error.code=OPTIONAL_DEPENDENCY_MISSING`,
  `status=unsupported`, `details.dependency` is `ezdxf`/`ifcopenshell`;
- library present → HTTP 415, `error.code=CAD_PARSER_NOT_IMPLEMENTED`
  (honest, never a silent success).

Direct DXF/IFC semantic extraction is **not implemented** in 0.2.0; convert to
PDF/SVG (or extend `floorplan_worker/pipeline.py` + add a tested parser). The
golden checker covers both dependency-gated outcomes.

## 6. Golden validation and tests

```powershell
# Full content-based golden suite through the real FastAPI endpoint
python worker/check_worker.py
# Pipeline-only (faster) with a saved report
python worker/check_worker.py --transport pipeline --report-out worker/evidence/check-report.json
# Include every individual passing check in the report (large; default keeps failures + totals)
python worker/check_worker.py --full-checks

# Unit/API tests
python -m pytest worker/tests -q
```

`check_worker.py`:

- loads `worker/golden_cases.json` and matches every case by **SHA-256 of
  input bytes**, never by file name;
- runs each fixture, validates the response envelope and every Point2/box
  invariant, asserts status/failure types/count ranges/confidence/warnings/
  preprocessing;
- reruns one fixture per case to assert deterministic geometry;
- verifies the byte-identical `12-3F-normal.png` / `12-3F-recognition-failed.png`
  pair, both physical renamed fixtures (`worker/fixtures/renamed-3f.bin`,
  `renamed-noise.dat`), and runtime copies with misleading extensions;
- runs the CLI on renamed bytes and verifies its JSON/exit code, plus the CLI
  unsupported error path;
- checks `/health`, the 415/422 error envelopes, misleading-extension
  sniffing, DXF/IFC gates, and the old Phase 0 evidence report separately
  (counts compared as a legacy baseline, not used for assertions of the new
  pipeline).

Golden expectations live in [`golden_cases.json`](golden_cases.json) with a
`why` per case and a Phase 0 baseline snapshot.

### Current verified behaviour

Verified in the delivered environment:

- `python worker/check_worker.py` (HTTP/TestClient): **37,899 checks, 37,899
  passed, 0 failed**, ~49.4s. It writes
  `worker/evidence/check-report.json` (default report lists failed checks plus
  totals; use `--full-checks` for every check). See that report for per-case
  summaries, geometry hashes, the CLI/error checks and Phase 0 deltas.
- `python -m pytest worker/tests -q`: **27 passed** (~22s; one third-party
  Starlette `BlockingPortal` deprecation warning).
- The real service was started via `start.ps1 -Port 8791` (8790 was already
  occupied by the host integration process) and `/health` plus
  `POST /recognize` were exercised with `curl.exe`; the renamed `.bin` upload
  returned `ok`, 162 walls, 6 spaces, 2 elevators and geometry hash
  `2af09bd478225b6b...`.

The content outcomes are:

| fixture | status | failureType | walls | spaces | lift candidates | stairs |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 12-3F-normal.png | ok | null | 162 | 6 | 2 | 0 |
| 12-3F-missing-points.png | points_missing | points_missing | 132 | 6 | 0 | 0 |
| 12-3F-recognition-failed.png | ok | null | 162 | 6 | 2 | 0 |
| liwan-house.png | points_missing | points_missing | 168 | 8 | 0 | 0 |
| liwan-house-skew-lowres.png | points_missing | points_missing | 154* | 8 | 0 | 0 |
| wh2-floor-plan.png | points_missing | points_missing | 493 | 19 | 0 | 1** |
| wh2-floor-plan-lowres.png | points_missing | points_missing | 164 | 19 | 0 | 1** |
| jewelers-building.png | needs_review | scale_unconfirmed | 500 | 3 | 4 | 0 |
| jewelers-building-lowcontrast.png | needs_review | scale_unconfirmed | 499* | 3 | 4 | 0 |
| floor-plan-5.png | points_missing | points_missing | 468 | 0 | 0 | 0 |
| floor-plan-5-no-legend.png | points_missing | points_missing | 301 | 2 | 0 | 0 |
| not-a-floorplan-ui.png | needs_review | scale_unconfirmed | 367 | 3 | 3 | 0 |
| invalid-noise.png | recognition_failed | recognition_failed | 0 | 0 | 0 | 0 |
| vector-3f-demo.svg | ok | null | 10 | 6 | 2 | 0 |
| multi-floor-two-page.pdf (2 drafts) | points_missing | points_missing | 168 / 492 | 8 / 19 | 0 / 0 | 0 / 0 |

\* Difference from Phase 0 caused by explicit preprocessing (deskew for the
skew fixture, CLAHE for the low-contrast Jewelers scan) and documented in the
golden `why`; no change was silent.  
\*\* Staircases were empty in Phase 0; the new conservative detector produces
one unconfirmed candidate (warning included) for WH2.  
Counts in the table are the current deterministic result; golden assertions
use ranges so minor OCR/CV version differences do not break the suite.

The Phase 0 evidence report under
`spikes/parser/evidence/validation-2026-12-22T05-11-52Z/` was left untouched;
`check_worker.py` reads it and compares its counts against the golden baseline
snapshot. The legacy fixed-sample Node adapter was left in place and was not
modified by the worker.

## 7. Known limitations (overall)

- Automatic drafts, not CAD/survey precision; every wall/room/lift/stair
  candidate needs human review before publishing.
- No metric scale detection; all metric fields remain display defaults with
  `scaleKnown=false`; `scale_unconfirmed` is reported.
- No floor registration/alignment without a shared grid/reference;
  `alignment.status=needs_confirmation` for every draft.
- Raster recall/precision limitations of the Phase 0 CV/OCR baseline remain
  (room leakage, furniture/hatching walls, numbered-room plans, non-plan
  screenshots not rejected outright).
- Perspective correction is conservative and only triggers on a clear page
  quadrilateral with ≥6° corner deviation; it is not a general document
  unwarping model.
- Low-res scaling is OCR-only (see rationale above); geometry stays at source
  resolution.
- SVG support excludes CSS classes, images/use/nested canvases; text boxes are
  estimated; curves are flattened.
- PDF vector path uses PyMuPDF drawings when meaningful, otherwise rasterizes;
  rotated PDF pages are always rasterized. Vector PDF holes/compound shapes are
  approximated by individual subpaths.
- DXF/IFC are only dependency-gated and never silently accepted; direct CAD
  parsing is not implemented.
- Multi-page PDF floor identity/level mapping is a deterministic placeholder;
  no automatic multi-floor alignment is performed.
- OCR/CV determinism is tied to the pinned library/model versions; counts may
  shift outside them.
- No tests were run with `ezdxf`/`ifcopenshell` installed (they are absent in
  the environment); both presence and absence paths are handled explicitly.

## 8. File map

```
worker/
  app.py                      FastAPI /health, /recognize
  cli.py                      convenience CLI wrapper
  check_worker.py             content-based golden + HTTP/CLI validation
  golden_cases.json           golden expectations, Phase 0 baseline, invariance checks
  README.md
  requirements.txt            core exact pins
  requirements-vector.txt     svgpathtools + PyMuPDF exact pins
  requirements-optional-cad.txt  DXF/IFC note (not installed/parsed)
  requirements-dev.txt        pytest + httpx
  start.ps1 / start.sh        run service on 127.0.0.1:8790
  fixtures/
    renamed-3f.bin            identical bytes to 12-3F-normal.png, misleading extension
    renamed-noise.dat         identical bytes to invalid-noise.png, misleading extension
  floorplan_worker/
    pipeline.py               content sniff + dispatch + output/error assembly
    sniff.py                  magic-byte detection
    preprocess.py             EXIF, perspective, denoise, CLAHE, OCR scale, skew, mapping
    raster.py                 adapted Phase 0 detector + stairs + Point2 mapping
    vector_common.py          shared SVG/PDF scene -> TwinFloor builder
    svg.py                    direct SVG parsing
    pdf.py                    PyMuPDF vector/raster multi-page parsing
    schema.py                 failure/status helpers, hashing, contract helpers
    model.py, constants.py, deps.py, errors.py
    cli.py, __main__.py
  tests/                      pytest API/CLI/pipeline/preprocess/vector tests
```
