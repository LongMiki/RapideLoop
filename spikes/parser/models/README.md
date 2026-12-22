# Optional pretrained segmentation weights

Phase 0 tested the public **Yytsi / floorplan-to-3d** ResNet34-UNet weights
(4 classes: floor, wall, door, window) as a possible semantic backend for the
Python parser.

- Source: <https://github.com/Yytsi/floorplan-to-3d>
- License: MIT, Copyright (c) 2026 Tuukka Yildirim (see the source repository).
- Included files for local evaluation: `best.safetensors`, `config.yaml` (~98 MB total for the weights).
- Training domain: CubiCasa5K rendered floor plans.

**Phase 0 result:** it is not reliable out of the box on the demo's historical
scans, colored diagrams or authored fixture. The masks were useful on part of
the Jewelers scan but produced mostly floor/window classes on Liwan, WH2 and
the 3F diagram. It is therefore **not used by `parse_floorplan.py`** and must
not be treated as an arbitrary-PNG acceptance backend without fine-tuning on
a mixed dataset.

If these weights are published, keep the MIT copyright/license notice. For a
lighter repository, omit the 98 MB weights and fetch them from the source release
on demand. See `../evidence/model-preview/` for the masks and overlays.
