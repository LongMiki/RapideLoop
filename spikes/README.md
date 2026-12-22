# Phase 0 technical spikes

These are the executable proofs behind
[Phase 0 技术验证与冻结记录](../docs/交接/11_RapideLoop-Phase0技术验证与冻结记录.md).

| spike | purpose | run | latest evidence |
| --- | --- | --- | --- |
| [`phase0/baseline.cjs`](phase0/baseline.cjs) | measure the current Node/vanilla app before rebuilding: load, route switches, full-root redraws, search behavior | `node spikes/phase0/baseline.cjs` | [`baseline report`](phase0/evidence/baseline-2026-12-22T04-38-20-271Z/report.json) |
| [`parser/`](parser/README.md) | content-only PNG/scan recognition: OCR, LSD walls, room segmentation, lift candidates, TwinFloor draft | `python spikes/parser/run_validation.py` | [`parser report`](parser/evidence/validation-2026-12-22T05-11-52Z/report.json) |
| [`plan3d/`](plan3d/README.md) | same TwinFloor geometry, Three.js plan ↔ 3D with camera + wall extrusion | `node spikes/plan3d/check-plan3d.cjs` | [`plan3d report`](plan3d/evidence/plan3d-2026-12-22T05-06-13-242Z/report.json) |

Frozen shared definitions live in [`shared/twin-contracts.ts`](shared/twin-contracts.ts)
and [`shared/design-tokens.json`](shared/design-tokens.json). The parsed sample
sources and licenses are in [`parser/samples/SOURCES.md`](parser/samples/SOURCES.md).
