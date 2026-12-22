# RapideLoop Phase 0 · raster floor-plan recognition spike

This is a **content-only** Python baseline for the user requirement “upload any
PNG/scan and get a configurable floor-plan draft”. It is deliberately a spike,
not a production recognizer: every candidate must still be reviewed in the
product. The parser never dispatches on file names or fixture names.

## Run

```powershell
python -m pip install -r spikes/parser/requirements.txt
python spikes/parser/run_validation.py
```

Single file:

```powershell
python spikes/parser/parse_floorplan.py `
  --input spikes/parser/samples/liwan-house.png `
  --building-id 12 --floor-id 1F --level 1 `
  --json-out spikes/parser/out/liwan.json `
  --overlay-out spikes/parser/out/liwan-overlay.png `
  --reconstruction-out spikes/parser/out/liwan-plan.png
```

The latest validation evidence is
`spikes/parser/evidence/validation-2026-12-22T05-11-52Z/`:
`report.json`, per-file JSON/diagnostics, overlays, reconstructed plans, and
`index.html`. The report records 9/9 checks, with no filename-based shortcuts.

## Pipeline

1. Load PNG/JPG/WebP and OCR all text with **RapidOCR** (small ONNX model).
2. Filter labels into room seeds, floor/dimension/legend labels and elevator
   labels. Text boxes are removed from the wall/gradient signal.
3. Detect long lines with OpenCV **LSD**. A convex hull of wall lines is used as
   the current low-confidence footprint/clipping approximation.
4. Segment rooms by:
   - **colour-fill connected components** when the drawing has clean coloured
     room fills (e.g. the authored 3F fixture); or
   - **OCR-seeded marker watershed** over gradients/dark walls (historical or
     coloured plans without separated fills).
5. Detect elevator candidates from:
   - **X-in-rectangle** diagonal line groups (e.g. the Jewelers Building bank), and
   - large dark filled rectangles paired with OCR “梯门/ELEVATOR” labels (e.g. the
     3F fixed fixture).
   OCR of the cropped X symbols provides a fuzzy “ELKTOR”-style label when full-
   page OCR misses it. Unconfirmed X candidates are kept with low confidence and
   an explicit warning.
6. Emit a `TwinFloor` draft conforming to
   `spikes/shared/twin-contracts.ts` (`ParserOutput`/`FloorDraft`), including
   `status`, per-floor `recognition.overallConfidence`, warnings, source hash and
   source dimensions. No metric scale is invented: `scaleKnown` stays `false`.
7. Render an overlay (source + extracted geometry) and a plain reconstruction
   plan for human inspection.

## What the sample set covers

See `samples/SOURCES.md` and `sample-manifest.json`.

- real irregular/old plans: Liwan House (public domain), White House 2F
  (CC BY-SA 3.0), Jewelers Building (public domain), Floor plan 5 (CC BY-SA 4.0);
- stress variants: skew/low-res, low contrast, missing legend;
- negative inputs: a RapideLoop UI screenshot and generated noise;
- project fixtures: 3F normal, missing-points, and a byte-identical
  “recognition-failed” filename duplicate;
- target-vector/multi-floor inputs: authored SVG, two-page PDF (outside this
  raster-only spike).

## Results on the current sample set

| input | status | spaces | walls | lift candidates |
| --- | --- | ---: | ---: | ---: |
| liwan-house.png | points_missing | 8 | 168 | 0 |
| liwan-house-skew-lowres.png | points_missing | 8 | 148 | 0 |
| wh2-floor-plan.png | points_missing | 19 | 493 | 0 |
| wh2-floor-plan-lowres.png | points_missing | 19 | 164 | 0 |
| jewelers-building.png | needs_review | 3 | 500 | 4 |
| jewelers-building-lowcontrast.png | needs_review | 3 | 500 | 4 |
| floor-plan-5.png | points_missing | 0 | 468 | 0 |
| floor-plan-5-no-legend.png | points_missing | 2 | 301 | 0 |
| 12-3F-normal.png | ok | 6 | 162 | 2 |
| 12-3F-missing-points.png | points_missing | 6 | 132 | 0 |
| 12-3F-recognition-failed.png | ok | 6 | 162 | 2 |
| not-a-floorplan-ui.png | needs_review | 3 | 367 | 3 |
| invalid-noise.png | recognition_failed | 0 | 0 | 0 |

Key findings:

- **No filename shortcut:** `12-3F-normal.png` and
  `12-3F-recognition-failed.png` have the same SHA-256 and produce equivalent
  results (the old parser returned failure from the filename).
- **Real scanned elevator bank:** the Jewelers Building produces four
  crossing-line elevator candidates with no label dictionary or filename rule.
- **3F fixed fixture:** clean six-room colour-fill segmentation and two
  dark-door candidates with “梯门 A/B” labels.
- **No elevator in a plan:** Liwan and the White House 2F correctly return
  `points_missing` rather than fabricating lift points.
- **Failure handling:** noise produces `recognition_failed`; the UI screenshot
  is held at `needs_review` (it also gets false-positive candidates, a known
  limitation of this baseline).
- **Numeric/legend-only plans:** `floor-plan-5` has no room seeds under the
  current conservative label filter and yields zero spaces; this needs a
  review pass and better numbered-room handling.

## Known limitations / next steps

- Room polygons are approximate. The current colour/watershed approach leaks
  through doorways and is not a trained semantic segmentation model.
- Wall lines are LSD candidates; furniture/hatching can produce noise.
- `floor-plan-5`/numbered-room plans and complex labelled drawings need a
  better seed strategy.
- The UI screenshot is not rejected outright; a general non-plan classifier
  or review gate is still needed.
- The optional pretrained Yytsi U-Net was evaluated (see
  `evidence/model-preview/` and `models/README.md`) but is out-of-domain for
  these inputs and is not used by the CLI. Fine-tuning on a mixed raster/
  scan/vector dataset is a later task.
- Vector PDF/SVG/DXF/IFC and multi-page parsing are in the target stack, not in
  this Phase 0 PNG spike.
