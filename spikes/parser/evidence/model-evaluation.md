# Optional U-Net evaluation (Phase 0)

The Phase 0 spike tested the public `Yytsi/floorplan-to-3d` ResNet34-UNet
weights as a potential semantic backend. This was an optional research probe;
it is **not** used by `parse_floorplan.py` or the Phase 0 parser checks.

- Model: ResNet34-UNet, 4 classes (floor / wall / door / window).
- Weights: `spikes/parser/models/best.safetensors` (~97.9 MB);
  source <https://github.com/Yytsi/floorplan-to-3d>; MIT license.
- Inference: input resized to 512×512 with aspect-preserving letterbox and
  ImageNet normalization, no fine-tuning.
- No ground-truth labels exist for these out-of-domain examples; this is a
  qualitative/class-distribution check, not an IoU benchmark.

## Prediction class counts (512×512 letterboxed input)

Class 0 = floor, 1 = wall, 2 = door, 3 = window. Source:
`model-evaluation.json`; masks/overlays are in `model-preview/`.

| image | floor | wall | door | window | observation |
| --- | ---: | ---: | ---: | ---: | --- |
| liwan-house.png | 192,874 | 263 | 1,604 | 1,867 | historical line plan: walls essentially missed |
| wh2-floor-plan.png | 170,836 | 0 | 0 | 684 | colored White House 2F: no structural classes |
| jewelers-building.png | 170,951 | 19,398 | 4,317 | 32,662 | some useful wall/door/window response |
| floor-plan-5.png | 92,914 | 2 | 148 | 10,360 | weak response on low-quality library plan |
| 12-3F-normal.png | 140,564 | 356 | 278 | 6,258 | authored diagram: misclassifies colored regions as windows |
| liwan-house-skew-lowres.png | 195,101 | 60 | 50 | 1,397 | stress variant: worse |
| wh2-floor-plan-lowres.png | 170,624 | 0 | 0 | 384 | stress variant: no structure |
| jewelers-building-lowcontrast.png | 170,954 | 12,108 | 4,217 | 40,049 | still partially responsive |

## Conclusion

The pretrained model is useful only on a subset (notably the Jewelers
Building scan) and is strongly domain-shifted for the historical White House
plan, Liwan House and the authored 3F diagram. It should remain an **optional**
backend requiring fine-tuning on a mixed dataset of scans, colored plans and
rendered vector plans. Until then, the Phase 0 demonstrator uses the
deterministic CV/OCR baseline and clearly marks its candidates for review.

The weight files are kept only for this local evaluation. A public repository
should either retain the MIT license notice or fetch the weights on demand;
see `../models/README.md`.
