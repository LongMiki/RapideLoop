#!/usr/bin/env python3
"""Create the clean 3F TwinFloor fixture used for the Three.js plan/3D validation.

It is derived from the 3F demo fixture layout and keeps the two lift doors at
the locations produced by the Phase 0 parser spike. The floor is deliberately
a clean fixture so the camera/geometry validation is not confounded by parser
errors. Scale uses the visible 5 m scale bar (~202 px).
"""
from __future__ import annotations

import json
from pathlib import Path

OUT = Path(__file__).resolve().parent / "floor-3f.json"

WIDTH_PX, HEIGHT_PX = 1600, 900
WIDTH_M, DEPTH_M = 39.6, 22.28          # 202 px = 5 m -> 1600/202*5, 900/202*5
FLOOR_HEIGHT = 3.2
WALL_HEIGHT = 3.0
WALL_THICKNESS = 0.16
ELEVATION = 7.0
DOOR_HEIGHT = 2.2

rooms = [
    {
        "id": "space-office-a", "kind": "room", "label": "办公区 A",
        "poly": [(0.11, 0.155), (0.312, 0.155), (0.312, 0.35), (0.11, 0.35)],
        "door": ("bottom", 0.18, 0.24),
    },
    {
        "id": "space-equipment", "kind": "room", "label": "设备间",
        "poly": [(0.35, 0.155), (0.595, 0.155), (0.595, 0.35), (0.35, 0.35)],
        "door": ("bottom", 0.43, 0.50),
    },
    {
        "id": "space-waiting-north", "kind": "hall", "label": "候梯厅北",
        "poly": [(0.632, 0.155), (0.89, 0.155), (0.89, 0.35), (0.632, 0.35)],
        "door": ("bottom", 0.72, 0.79),
    },
    {
        "id": "space-office-b", "kind": "room", "label": "办公区 B",
        "poly": [(0.11, 0.635), (0.323, 0.635), (0.323, 0.843), (0.11, 0.843)],
        "door": ("top", 0.18, 0.24),
    },
    {
        "id": "space-meeting", "kind": "room", "label": "会议区",
        "poly": [(0.632, 0.635), (0.89, 0.635), (0.89, 0.843), (0.632, 0.843)],
        "door": ("top", 0.70, 0.77),
    },
]
corridor = {
    "id": "space-corridor", "kind": "corridor", "label": "3F 公共连廊 / 候梯厅",
    "poly": [(0.09, 0.35), (0.91, 0.35), (0.91, 0.635), (0.09, 0.635)],
}

walls = []
wall_counter = 0


def add_wall(a, b, kind="interior"):
    global wall_counter
    wall_counter += 1
    walls.append({
        "id": f"wall-{wall_counter}",
        "kind": kind,
        "points": [[a[0], a[1]], [b[0], b[1]]],
        "thicknessMeters": WALL_THICKNESS,
        "heightMeters": WALL_HEIGHT,
        "source": "manual",
        "confidence": 1,
    })


def add_horizontal(y, x0, x1, gaps, kind="interior"):
    cursor = x0
    for g0, g1 in sorted(gaps):
        if g0 > cursor:
            add_wall((cursor, y), (g0, y), kind)
        cursor = max(cursor, g1)
    if cursor < x1:
        add_wall((cursor, y), (x1, y), kind)


def add_vertical(x, y0, y1, kind="interior"):
    add_wall((x, y0), (x, y1), kind)


# Outer envelope with a southern entrance gap.
add_horizontal(0.08, 0.06, 0.94, [], "exterior")
add_vertical(0.06, 0.08, 0.90, "exterior")
add_vertical(0.94, 0.08, 0.90, "exterior")
add_horizontal(0.90, 0.06, 0.94, [(0.46, 0.54)], "exterior")

# Room walls; door openings face the public corridor.
for room in rooms:
    pts = room["poly"]
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    side, g0, g1 = room["door"]
    add_vertical(x0, y0, y1)
    add_vertical(x1, y0, y1)
    add_horizontal(y0, x0, x1, [(g0, g1)] if side == "top" else [])
    add_horizontal(y1, x0, x1, [(g0, g1)] if side == "bottom" else [])

spaces = []
for room in rooms:
    spaces.append({
        "id": room["id"],
        "kind": room["kind"],
        "label": room["label"],
        "polygon": [list(p) for p in room["poly"]],
        "confidence": 1,
    })
spaces.append({
    "id": corridor["id"], "kind": corridor["kind"], "label": corridor["label"],
    "polygon": [list(p) for p in corridor["poly"]], "confidence": 1,
})

doors = [
    {
        "id": "door-a", "kind": "elevator", "label": "梯门 A",
        "center": {"u": 0.350313, "v": 0.478333}, "orientationDeg": 0,
        "widthMeters": 1.1, "shaftId": "shaft-a", "spaceIds": [corridor["id"]], "confidence": 1,
    },
    {
        "id": "door-b", "kind": "elevator", "label": "梯门 B",
        "center": {"u": 0.650313, "v": 0.478333}, "orientationDeg": 0,
        "widthMeters": 1.1, "shaftId": "shaft-b", "spaceIds": [corridor["id"]], "confidence": 1,
    },
]
shafts = [
    {"id": "shaft-a", "label": "梯门 A", "kind": "passenger", "polygon": [[0.305, 0.4], [0.395625, 0.4], [0.395625, 0.556667], [0.305, 0.556667]], "elevatorIds": ["elev-a"], "confidence": 1},
    {"id": "shaft-b", "label": "梯门 B", "kind": "passenger", "polygon": [[0.605, 0.4], [0.695625, 0.4], [0.695625, 0.556667], [0.605, 0.556667]], "elevatorIds": ["elev-b"], "confidence": 1},
]
elevators = [
    {"id": "elev-a", "label": "梯门 A", "shaftId": "shaft-a", "kind": "passenger", "doorIds": ["door-a"], "confidence": 1},
    {"id": "elev-b", "label": "梯门 B", "shaftId": "shaft-b", "kind": "passenger", "doorIds": ["door-b"], "confidence": 1},
]
labels = []
for space in spaces:
    xs = [p[0] for p in space["polygon"]]
    ys = [p[1] for p in space["polygon"]]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    labels.append({
        "id": "label-" + space["id"], "text": space["label"], "kind": "room",
        "center": [cx, cy],
        "bbox": {"u0": min(xs), "v0": min(ys), "u1": max(xs), "v1": max(ys)},
        "confidence": 1,
    })
for door in doors:
    labels.append({
        "id": "label-" + door["id"], "text": door["label"], "kind": "elevator",
        "center": [door["center"]["u"], door["center"]["v"]],
        "bbox": {"u0": door["center"]["u"] - 0.03, "v0": door["center"]["v"] - 0.02, "u1": door["center"]["u"] + 0.03, "v1": door["center"]["v"] + 0.02},
        "confidence": 1,
    })

floor = {
    "id": "3F",
    "name": "3F 演示楼层",
    "level": 3,
    "coordinateSystem": {
        "normalized": {"origin": "top-left", "uAxis": "right", "vAxis": "down", "uRange": [0, 1], "vRange": [0, 1]},
        "source": {"widthPx": WIDTH_PX, "heightPx": HEIGHT_PX, "fileName": "12-3F-normal.png"},
        "metric": {
            "scaleKnown": True, "widthMeters": WIDTH_M, "depthMeters": DEPTH_M,
            "floorElevationMeters": ELEVATION, "floorToFloorMeters": FLOOR_HEIGHT,
            "wallHeightMeters": WALL_HEIGHT, "slabThicknessMeters": 0.18,
            "doorHeightMeters": DOOR_HEIGHT, "shaftHeightMeters": FLOOR_HEIGHT,
        },
    },
    "footprint": {"polygon": [[0.06, 0.08], [0.94, 0.08], [0.94, 0.90], [0.06, 0.90]], "confidence": 0.85, "source": "manual"},
    "walls": walls,
    "spaces": spaces,
    "doors": doors,
    "shafts": shafts,
    "elevators": elevators,
    "staircases": [],
    "labels": labels,
    "recognition": {"overallConfidence": 1, "warnings": []},
}
OUT.write_text(json.dumps(floor, ensure_ascii=False, indent=2), encoding="utf-8")
print("wrote", OUT, "walls", len(walls), "spaces", len(spaces), "doors", len(doors))
