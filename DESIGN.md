---
name: RapideLoop
description: A local-first digital-twin operations demo with a quiet map-table console.
colors:
  primary: "#4B55BF"
  action: "#4A53BF"
  paper: "#F3F0EA"
  panel: "#FFFEFC"
  surface: "#F8F6F1"
  ink: "#1D2438"
  ink-muted: "#4A566A"
  ink-subtle: "#5F6B80"
  line: "#DCE1E7"
  danger: "#A63252"
  attention: "#865616"
  info: "#275995"
  success: "#215F50"
  alarm-1: "#A63252"
  alarm-1-bright: "#FF9FB4"
  alarm-2: "#865616"
  alarm-2-bright: "#F5C77E"
  alarm-3: "#275995"
  alarm-3-bright: "#9CC8FF"
  alarm-4: "#215F50"
  alarm-4-bright: "#88DDC0"
typography:
  display:
    fontFamily: "Inter, Noto Sans SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 650
    lineHeight: 1.16
    letterSpacing: "-0.045em"
  title:
    fontFamily: "Inter, Noto Sans SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.03em"
  body:
    fontFamily: "Inter, Noto Sans SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Inter, Noto Sans SC, PingFang SC, Microsoft YaHei, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.25
  mono:
    fontFamily: "JetBrains Mono, SFMono-Regular, Consolas, monospace"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.3
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.action}"
    textColor: "{colors.panel}"
    rounded: "{rounded.sm}"
    padding: "0 9px"
    height: "28px"
    typography: "{typography.label}"
  button-primary-hover:
    backgroundColor: "{colors.primary}"
  panel:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "0"
  select:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.sm}"
    height: "28px"
    padding: "0 6px"
  response-rail:
    backgroundColor: "#1B2438"
    textColor: "{colors.panel}"
    rounded: "0px"
    padding: "0 18px"
    height: "76px"
---

# Design System: RapideLoop

## Overview

**Creative North Star: "The Quiet Atlas"**

RapideLoop should feel like a well-made map table in a calm operations room: a warm paper field, a precise cool-blue instrument language, and information that stays legible under real use. The map is the work surface; the queue, inspector, timeline and import panes are instruments around it. Decoration does not compete with the drawing.

The visual world is an **operate** surface, not a marketing page. Its density is earned by fast scanning and explicit state: focus, source, uncertainty, permission and next action are always visible. The warmth of the paper (#F3F0EA) is tied to architectural plan sheets and the Figma-derived map, not a generic cream landing-page treatment. Keep the ground flat, the borders quiet and the ultramarine accent reserved for selection and action.

The incumbent Figma-derived 1F/2F geometry and the worker-derived 3F geometry share the same surface language: pale solid floors, white walls, blue signs, one accent for focus, and severity color used only where a real alarm/event exists. Recognition uncertainty is shown as a readable warning, never as a decorative badge.

**Key Characteristics:**
- Warm chalk ground, white panels, graphite text, ultramarine instrument ink.
- Dense but readable: functional text never below 11px; body copy 12–13px.
- One map surface, one selection model, one focus history.
- Four alarm levels are always encoded by shape, Roman numeral, Chinese meaning, color and response behavior together—never color alone.
- Flattened lists and panes instead of card stacks and micro-pill decoration.
- Motion is functional: selection, focus and plan/3D transitions only.
- Every demo/synthetic/uncertain value is disclosed at the point of decision.

### Reference Anchors (pattern study, no copied assets)

- **[Linear](https://linear.app/)**: calm dense lists, restrained chrome, a single accent, keyboard-first navigation. The useful lesson is restraint and scan rhythm, not its specific palette.
- **[Figma](https://www.figma.com/)**: the canvas is primary; selection drives the inspector; direct manipulation is never buried under forms. The map/import canvas should keep this priority.
- **[Stripe Dashboard](https://dashboard.stripe.com/)**: data-dense operations views with hard boundaries between navigation, table, and detail; signal colors are scarce. The useful lesson is the separation of navigation, list and detail.

These are pattern anchors from public product surfaces. No competitor screenshots or brand assets are vendored into the repo.

## Colors

The palette is a warm map field against a cool ink and chemical-blue instrument accent. Color communicates state, selection, source and severity; it is not surface decoration.

### Primary
- **Ultramarine** (`#4B55BF`): selection, focus history, active mode, map target and the primary action. Do not use it as a background wash behind everything.
- **Action Ink** (`#4A53BF`): interactive labels, selected markers and the filled primary button. It is the same instrument voice as Primary, slightly darker for UI contrast.

### Neutral
- **Map Paper** (`#F3F0EA`): the page and map ground. It is intentionally warm and belongs to the map-sheet metaphor.
- **Panel** (`#FFFEFC`): context panels, inspector, popovers and data surfaces.
- **Surface** (`#F8F6F1`): secondary surface, selected/hover rows and quiet cards.
- **Graphite Ink** (`#1D2438`) / **Muted Ink** (`#4A566A`) / **Subtle Ink** (`#5F6B80`): text hierarchy. Subtle is for metadata, not for functional body copy below AA contrast.
- **Rule** (`#DCE1E7`): one-pixel separators and full borders. Prefer full borders and separators over one-sided stripes.
- **Success** (`#215F50`), **Attention** (`#865616`), **Danger** (`#A63252`), **Info** (`#275995`): severity and system state only. Never use them as decorative categories.

### Four-Level Alarm Semantics

| Level | Shape | Light ink | Bright on command ink | Notification | Demo response |
|---|---|---|---|---|---|
| Ⅰ 级 · 紧急 | Diamond | `#A63252` | `#FF9FB4` | 强制提醒 · 关闭需二次确认 | 立即响应、上报值班长 |
| Ⅱ 级 · 重要 | Triangle | `#865616` | `#F5C77E` | 弹窗提醒 · 可收起 | 当班核实、派单核实 |
| Ⅲ 级 · 关注 | Square | `#275995` | `#9CC8FF` | 应用内提示 · 不抢焦点 | 巡检跟进 |
| Ⅳ 级 · 记录 | Circle | `#215F50` | `#88DDC0` | 静默记录 | 知悉记录、下一班次跟进 |

The response wording above is the **demo response model**, not a production SOP. The visual encoding is binding: shape + Roman numeral + Chinese meaning + color + notification behavior. The bright values are for the dark command rail and high-contrast badges only; do not use them as page-level washes.

### Named Rules
**The Map-Paper Rule.** The warm ground is the map sheet, not a generic landing-page cream. Keep it flat; do not replace it with a gradient wash, glass, or a decorative texture. If a future redesign moves to a cool ground, it must move the map and panel canvases together.

**The Signal-Ink Rule.** Ultramarine is for selection, focus and action. Severity has its own four colors. A screen should not have more than one competing accent trying to be the primary action.

**The Shape-Before-Color Rule.** A severity is not legible if it depends on hue alone. Every level must carry its shape and Chinese meaning; the color and Roman numeral reinforce, never replace, those cues. The four shapes are fixed: diamond, triangle, square, circle.

## Typography

**Display / Body / Label / Mono Fonts:** `Inter` for UI, with `Noto Sans SC`, `PingFang SC`, `Microsoft YaHei` and system-ui fallbacks for Chinese; `JetBrains Mono` for identifiers, coordinates and numeric codes. Inter is a quiet UI voice; the map and the operations shell should not depend on a novelty display face.

### Hierarchy
- **Display** (650, 24px/1.16, -0.045em): entity title in the inspector; one per inspector.
- **Title** (650, 16px/1.2, -0.03em): panel and range headers.
- **Body** (400, 13px/1.45): primary copy, forms and map inspector detail. Supporting paragraphs in panels are 12px.
- **Label** (600, 11px/1.25): tabs, metadata, map labels, compact controls and status. 11px is the floor.
- **Mono** (600, 11px/1.3): device IDs, import IDs, coordinates, event codes and version numbers only.

### Named Rules
**The No-Micro-Label Rule.** Do not use 8–10px functional text or uppercase, letter-spaced English eyebrows above headings. A small label must be Chinese, functional, and at least 11px. The screen should read without zooming at 1440×900 and 1280×720.

**The Mono-Is-Data Rule.** Monospace is a measurement/identifier voice, not a technical costume. Never set a heading or a sentence in mono.

## Layout

- **Shell**: 64px topbar, 64px icon rail, a flexible map stage, and a 360px inspector. The inspector shrinks to 320px below 1120px.
- **Map**: a floating context panel (220–288px wide) sits over the left of the stage; the floor rail floats at the right. The context panel does not cover the inspector.
- **Main monitor rhythm**: shell → 76px four-level response rail → map stage → 148px timeline. The rail is the only persistent dark band in the light world; it makes the four-level semantics and the highest-priority action legible before the map. The map remains the dominant surface; the timeline is a reading instrument, not a second page.
- **Import workspace**: target/floor bar, then three panes (source candidates, 3D preview, inspector). Source selection is one command row: worker state, regression sample select, real sample select, primary upload button. Do not reintroduce five icon-chip rows for the regression fixtures.
- **Density**: 4/8/12/16/24px rhythm. Tight rows use 8–10px vertical padding; never trade readability for a smaller text size.
- **Responsive**: 1440×900 and 1280×720 are the designed desktop checks. Existing breakpoints at 1240/1120/1080 handle narrower shells; no horizontal page scroll is allowed.

## Elevation & Depth

The shell is mostly **flat tonal layering**: borders and surface changes do the work. Shadows belong to floating map controls, selection labels and popovers; they should carry an offset and soft blur, never a zero-offset colored halo.

**Shadow Vocabulary**
- `--rl-shadow-1` (`0 1px 2px rgba(24, 32, 56, 0.06)`): quiet panel and toolbar lift.
- `--rl-shadow-2` (`0 6px 18px rgba(24, 32, 56, 0.10)`): popovers and selected map labels.
- `--rl-shadow-3` (`0 18px 48px rgba(24, 32, 56, 0.18)`): dialogs only.

**The Flat-List Rule.** Queue items, import candidates and inspector sections are rows inside a panel, not cards inside cards. Use a full border or a bottom separator and tonal hover; do not use a one-sided colored stripe.

## Shapes

- Radii follow the surface: 8px controls/selects, 12px compact cards and image frames, 16px main panes, 24px large floating surfaces, full pill only for status chips and map labels.
- Borders are one pixel and use `--rl-line`; selected states use an ultramarine full border or wash.
- The map is clipped to the stage; floating controls sit above it with a soft shadow, not a glass panel.
- Import candidate rows use transparent borders and a simple hover wash; the source image frame is full-bleed inside its pane (no border, no nested card).
- Icons are Phosphor, one stroke weight, with labels where the action is not self-evident.
- Severity shapes are authored from the Phosphor shape family: diamond (Ⅰ), triangle (Ⅱ), square (Ⅲ), circle (Ⅳ). The 3D marker at the lift door uses the same four silhouettes (octahedron, three-sided cone, box, sphere).

## Components

**Buttons and selects.** Primary action uses the filled Action Ink surface with panel-colored text; secondary controls are quiet bordered surfaces. Selects use the same 28px height as the upload button and include a readable placeholder. Hover uses Primary Ink; focus uses the 2px focus ring. Disabled controls reduce opacity and keep the action's explanation nearby.

**Regression and real-source selects.** The source tray uses two quiet selects (`回归样例…`, `真实图档…`) plus one primary `上传图档` button. The regression select carries the fixed `fixed-sample-v1` parser in its title; it is not mixed visually with the worker pipeline. The worker state chip is a status, not a competing CTA.

**Response rail.** The 76px command rail uses ink #1B2438, panel ink and four bright severity accents for the level shapes. Each level segment carries shape, Roman numeral, meaning, notification short-form and count. The rail uses dividers, not four rounded cards; the active level is a tinted segment with a bottom inset indicator. The right block is the highest-priority alarm and its primary “定位并响应” action. At 1280 the secondary location line and subtitle collapse before any control is removed.

**Alert queue.** A flat list of rows with a 34px severity badge containing the shape and Roman numeral, a 12px title, a response-mode chip and muted location/meta, separated by 1px lines. Hover is a surface wash; active is a wash, never a colored left rail. The queue panel header and footer carry the count and drill controls. The four levels are one-per-row in the demo queue, so the rail and queue reinforce the same mapping.

**Inspector.** The inspector header states the current scope (`范围概览` or `实体详情`) and the origin; the body starts with the object title, then a meta line for the device/event ID where relevant. Do not add a second English type eyebrow above the title. Source and uncertainty live in a source section with readable tags; actions such as re-focus remain secondary to the title.

**Rescue flow.** Any selected alarm device (or event linked to one) shows a vertical five-step or three-step demo flow derived from its event chain: alert/risk/exception/maintenance definitions differ by level. Done stages use a check mark; the current stage uses a filled mark and the level color; pending stages are muted. The flow names the next action and, where present, the follow-up takeover. It is explicitly labelled `演示响应口径` and never claims a real dispatch, ETA or live progress.

**Rescue route.** Selecting a routable alarm draws a dashed 3D route from the floor foyer label through the nearest lift hall/corridor label to the selected lift door. Start and end rings use the level color; the route label chip provides the route name, `示意路线 · ETA 待核验`, and is non-interactive. Level Ⅳ (maintenance reminder) intentionally has no rescue route. The route line ignores pointer events so it never blocks map picking.

**Map labels.** Room labels are white translucent pills, 11px, weight 500; device labels are 11px, weight 600, with severity color and a selected-state fill. When a device label overlaps a room label, the room label is suppressed in screen space until the overlap clears. Do not let labels turn into decorative confetti; labels must remain readable and must not block device targets.

**Panels.** Main panes use 16px radius, 1px full border, panel fill and a quiet shadow. Nested content uses tinted surfaces or separators, not a second full card shell. Avoid gradient/glass backgrounds and one-sided accent bars.

**Forms and states.** Inputs have a 1px border, visible focus and a label. Empty states name the missing object and the next action. Error states pair a title with a recovery sentence. Loading states preserve the surrounding layout.

## Do's and Don'ts

### Do:
- **Do** keep functional text at 11px or larger; use 12–13px for body and helper copy.
- **Do** use full borders and bottom separators for lists; use primary ink only for focus/selection/action.
- **Do** keep the map and inspector side by side; selection must explain itself in the inspector.
- **Do** show demo, source, approximation and uncertainty labels near the decision they affect.
- **Do** preserve server denial, version conflicts and worker failures as readable states with a next action.
- **Do** keep the warm paper and the map-sheet metaphor; it is the incumbent world and the brief's "quiet atlas" direction.
- **Do** show the four-level response rail on the monitor and encode severity with shape, Roman numeral, Chinese meaning and color together.
- **Do** make the selected alarm's rescue route, current stage and next action visible in the same view; say `示意路线 · ETA 待核验` and `演示响应口径` where applicable.

### Don't:
- **Don't** add uppercase letter-spaced eyebrows or kicker labels above headings.
- **Don't** set functional text at 8–10px or use opacity to make metadata disappear.
- **Don't** nest cards inside cards or add one-sided colored stripes to rows.
- **Don't** use gradient text, decorative glass/blur, colored halos, or a second accent for decoration.
- **Don't** hide map labels with `display:none` permanently; collisions are resolved by priority and should clear when labels move.
- **Don't** fake a production system: no fabricated realtime feed, survey accuracy, authentication, or customer claims.
- **Don't** turn the import workspace back into a wall of sample chips; regression fixtures are secondary to the source tray.
- **Don't** collapse the four alarm levels into one hue or a generic numbered dot; the shape mapping and response-mode copy are part of the product legibility.
- **Don't** present rescue paths, ETA, dispatch or live progress as real production data; the route is a demo cue and the flow is derived from frozen events.
