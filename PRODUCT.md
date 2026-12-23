# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary [inferred from the brief]**: product, engineering and design reviewers evaluating a high-fidelity digital-twin operations demo on GitHub; they need to understand the complete workflow in minutes, without a sales walkthrough.
- **Secondary [inferred from the repository]**: a demo operator using the duty/map-admin roles to upload a floor plan, review candidates and walk the approval/publish flow.
- The primary scene is a desktop operations console (1440×900 and 1280×720); phone is not a designed primary target.

## Product Purpose

RapideLoop demonstrates one complete digital-twin operations loop: bring in a floor-plan image or vector drawing, get a content-driven recognition draft, correct it with a human, bind elevators deliberately, pass through draft/approval/publish, and then inspect the resulting multi-floor map alongside devices, events, analysis, permissions and settings. Success is a reviewer being able to trace real data and real server checks through the UI, not merely a visually impressive mock.

## Positioning

A **local-first, human-in-the-loop digital-twin operations demo** with a real Node contract and a real Python CV/OCR worker. It visualizes provenance, uncertainty and server denial instead of hiding them; it is not a production platform and does not claim CAD/IFC survey accuracy.

## Operating Context

- Runs locally from a GitHub checkout: Vite/React frontend, existing Node map service, Python worker, JSON state; no login, database or multi-tenant deployment.
- Demo identities are `只读访客` / `值班调度` / `地图管理员`, passed as a demo header. The server remains the authority for denial.
- A reviewer typically opens the monitor, sees the four-level response rail, enters the highest-priority alarm, follows a rescue/verification flow, searches or uses the queue, inspects a device/event, switches plan/3D or floors, then visits the import workspace and the governance pages.
- The delivery must remain usable with an empty state, a slow/failed read, a denied role, a missing worker or a version conflict; those states are part of the demonstration.
- Current evidence and upstream constraints live under [`docs/交接/`](docs/交接/) and [`frontend/evidence/`](https://github.com/LongMiki/RapideLoop/tree/main/frontend/evidence/).

## Capabilities and Constraints

- **Confirmed capabilities**: 1F/2F Figma-derived approximate 3D geometry; single/all-floor views; near-topdown plan and perspective 3D; unified selection/focus history; shared filters; log/map reverse lookup; analysis brush selection; role switching and server-denied actions; settings write/audit/drill; import workspace; local PNG/PDF/SVG (and JPG/WebP/BMP/TIFF for the worker) → worker draft → human binding → draft/submit/approve/publish; four-level alarm response rail with shape + Roman numeral + Chinese meaning + notification behavior; selected-alarm rescue/verification flow and demo route.
- **Confirmed constraints**: 1F/2F have no CAD/IFC source; worker geometry is approximate and scale/alignment are unconfirmed; 3F alignment is shown as “坐标需确认”; DXF/IFC direct parsing is not implemented; no real realtime device feed, auth, database or route/ETA conclusion. Rescue routes, ETA and the alarm flow are **demo cues derived from frozen event rows**, not real dispatch, voice or live tracking.
- **Worker policy**: default to interpretable RapidOCR + OpenCV/scikit-image, not a general LLM; the pretrained Yytsi U-Net remains out of domain and is not used. Old fixed samples remain regression compatibility, not a filename special case in the new worker.
- **Persistence policy**: maps, drafts, published versions, import records/sidecars, idempotency records, settings and config audit persist in the local JSON state; **drill state is intentionally process-only and resets on restart**. `--no-persist` remains available for clean tests.
- **Not claimed**: raw low-quality scans become publishable without human review; a demo header is authentication; Python recognition is 100% semantic.

## Brand Commitments

- Keep the **RapideLoop** name and the existing crescent/orbit mark.
- The product voice is direct, technical and Chinese-first; controls name their action, errors name problem and recovery, and demo/synthetic provenance is disclosed where it affects a decision.
- This is an **operate** surface: a dense, quiet operations console, not a marketing landing page. The map and inspector are the primary work surfaces.
- Existing visual tokens and the light/dark pair are the starting authority, but a single refined baseline should replace micro-label soup, very small functional text and decorative card/pill stacks.

## Evidence on Hand

- [`spikes/shared/twin-contracts.ts`](spikes/shared/twin-contracts.ts) — frozen geometry/focus/URL contracts.
- [`frontend/public/data/twin-building.json`](frontend/public/data/twin-building.json) — generated 1F/2F approximate geometry (56 walls, 13 spaces, 5 doors, 5 shafts, 5 elevators, 2 staircases per floor).
- [`frontend/evidence/`](https://github.com/LongMiki/RapideLoop/tree/main/frontend/evidence/) — End-to-end, alarm-response, and performance Playwright screenshots and reports.
- [`worker/evidence/check-report.json`](https://github.com/LongMiki/RapideLoop/blob/main/worker/evidence/check-report.json) — 37,899 golden checks; real scans, vector fixtures and failure cases.
- [`output/S3/evidence/`](https://github.com/LongMiki/RapideLoop/tree/main/output/S3/evidence/) — legacy API/browser regression and persistence evidence.
- There is no real customer testimonial, live telemetry feed, production database or CAD survey asset; none should be fabricated.

## Product Principles

1. **Show the real chain.** Every value that looks live should trace to the Node contract, the worker or a generated fixture; demo provenance and uncertainty stay visible.
2. **Human correction is a feature.** Recognition produces candidates and reasons; elevator binding, approval and publish remain explicit human decisions.
3. **One shared model.** Map, list, search, chart, inspector and the import flow use the same identity, selection and focus semantics.
4. **Failure is a designed state.** Missing worker, denied role, unsupported file, version conflict and missing candidates are first-class, legible states with a next action.
5. **Earn density.** A compact console is fine when scanning, selection and focus are fast; it stops being fine when functional text becomes unreadable decoration.
6. **Response is legible and staged.** Severity is encoded by shape, language, color and notification behavior; the selected alarm shows its current stage, next action and route preview without pretending to be a live dispatch system.

## Accessibility & Inclusion

- Target WCAG AA for the web UI: readable functional text, visible keyboard focus, labelled controls, no state conveyed by color alone.
- Support light/dark themes and `prefers-reduced-motion`; the 3D camera/wall transition must have a reduced-motion path that preserves state.
- Keep the demo usable at 1280×720 and check for horizontal overflow; touch is secondary but existing controls should remain usable.
- Known open issue from the design audit: functional text below 11px, low-contrast subtle text and overlapping map labels should be fixed before the visual baseline is locked.
