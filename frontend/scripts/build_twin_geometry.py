#!/usr/bin/env python3
"""Build the Phase 1 approximate 1F/2F TwinBuilding from the Figma plan layers.

Source layers (1440x810 SVG vectors) live in output/S3/product/assets:
  b54d75a69a61840f.svg  indoor floor: corridors, halls, zones
  b3c675f12ff3728f.svg  cut enclosure: walls, stairs, furniture
  c969a7b48684484a.svg  elevator group: doors, cars, door seams

The 1F flat plan is the base geometry. The Figma 2F layer shares the same
floor/wall geometry, but only the 2F labels/device layers differ; the source
has no flat 2F plan. 2F therefore reuses the 1F plan geometry with 2F labels.
This is explicitly marked as approximate in each floor's provenance block.

Run from the repository root:
  python frontend/scripts/build_twin_geometry.py
"""
from __future__ import annotations

import json
import math
import pathlib
import xml.etree.ElementTree as ET
from typing import Any

from shapely.geometry import Point, Polygon
from svgpathtools import parse_path

ROOT = pathlib.Path(__file__).resolve().parents[2]
ASSETS = ROOT / "output" / "S3" / "product" / "assets"
CONTRACT = ROOT / "output" / "rapide-handoff" / "RapideLoop-contract.json"
OUT = ROOT / "frontend" / "public" / "data" / "twin-building.json"
SVG_NS = "{http://www.w3.org/2000/svg}"
W, H = 1440, 810
WIDTH_M, DEPTH_M = 39.6, 22.28
FLOOR_TO_FLOOR = 3.2
WALL_HEIGHT = 2.8

LAYER_FILES = {
    "floor": "b54d75a69a61840f.svg",
    "walls": "b3c675f12ff3728f.svg",
    "elevators": "c969a7b48684484a.svg",
}


def parse_shapes(file_name: str) -> dict[str, dict[str, Any]]:
    tree = ET.parse(ASSETS / file_name)
    shapes: dict[str, dict[str, Any]] = {}
    for path_el in tree.getroot().iter(SVG_NS + "path"):
        path_id = path_el.get("id")
        data = path_el.get("d")
        if not path_id or not data:
            continue
        try:
            path = parse_path(data)
            n = max(16, min(240, len(path) * 10))
            points = [path.point(i / n) for i in range(n)]
            polygon = Polygon([(p.real, p.imag) for p in points]).simplify(0.45, preserve_topology=True)
            if polygon.is_empty or polygon.area < 1:
                continue
            shapes[path_id] = {
                "polygon": polygon,
                "area": polygon.area,
                "bbox": polygon.bounds,
                "fill": path_el.get("fill") or "",
                "stroke": path_el.get("stroke") or "",
            }
        except Exception:
            # A handful of decorative paths are not simple closed polygons; they
            # are not part of the room/wall skeleton used here.
            continue
    return shapes


def normalize(u: float, v: float) -> dict[str, float]:
    """Emit the frozen contract's Point2 shape, not a tuple."""
    return {"u": round(u / W, 6), "v": round(v / H, 6)}


def polygon_points(poly: Polygon) -> list[dict[str, float]]:
    points = list(poly.exterior.coords)
    if len(points) > 1 and points[0] == points[-1]:
        points = points[:-1]
    return [normalize(x, y) for x, y in points]


def box_polygon(bounds: tuple[float, float, float, float]) -> Polygon:
    x0, y0, x1, y1 = bounds
    return Polygon([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])


def centroid_polygon(poly: Polygon) -> tuple[float, float]:
    return poly.centroid.x, poly.centroid.y


def label_record(floor_id: str, index: int, text: str, u: float, v: float, space_id: str) -> dict[str, Any]:
    return {
        "id": f"{floor_id}:label-{index}",
        "text": text,
        "kind": "room",
        "center": normalize(u, v),
        "bbox": {
            "u0": round((u - 26) / W, 6),
            "v0": round((v - 11) / H, 6),
            "u1": round((u + 26) / W, 6),
            "v1": round((v + 11) / H, 6),
        },
        "confidence": 0.9,
        # Extra display relation; ignored by the shared parser contract.
        "spaceId": space_id,
    }


def main() -> None:
    floor_shapes = parse_shapes(LAYER_FILES["floor"])
    wall_shapes = parse_shapes(LAYER_FILES["walls"])
    elevator_shapes = parse_shapes(LAYER_FILES["elevators"])
    with CONTRACT.open(encoding="utf-8") as fh:
        contract = json.load(fh)
    devices: list[dict[str, Any]] = contract["fixtures"]["devices"]

    footprint_path = floor_shapes["Vector_2"]["polygon"]
    footprint_bbox = footprint_path.bounds
    outer_edges = []
    coords = list(footprint_path.exterior.coords)
    for a, b in zip(coords, coords[1:]):
        outer_edges.append((a, b))

    # Room/zoning rectangles from the Figma 1F flat floor layer.
    space_specs: list[tuple[str, str, str | None, str]] = [
        # (source vector id, kind, 1F label, 2F label)
        ("Vector_4", "corridor", None, None),
        ("Vector_6", "corridor", "西侧连廊", "西侧连廊"),
        ("Vector_7", "hall", "5 单元候梯厅", "2F 客梯厅"),
        ("Vector_8", "lobby", "入户门厅", "2F 门厅"),
        ("Vector_9", "room", None, None),
        ("Vector_15", "room", "值班间", "值班间"),
        ("Vector_22", "room", "设备间", "设备间"),
        ("Vector_29", "room", None, None),
        ("Vector_38", "stairwell", "楼梯间", "楼梯间"),
        ("Vector_46", "room", None, None),
        ("Vector_52", "room", None, None),
        ("Vector_58", "room", None, None),
    ]
    custom_spaces = {
        "east-corridor": {
            "polygon": Polygon([(1040.0, 406.1), (1181.0, 406.1), (1181.0, 525.5), (1040.0, 525.5)]),
            "kind": "corridor",
            "label1F": "东侧主廊",
            "label2F": "东侧主廊",
            "fill": "#F8F5EB",
        }
    }

    label_positions_1f = {
        "Vector_6": (446.91, 484.48),
        "east-corridor": (1057.78, 487.02),
        "Vector_8": (760.6, 634.34),
        "Vector_7": (853.31, 466.2),
        "Vector_38": (1090.8, 328.0),
        "Vector_15": (554.86, 328.0),
        "Vector_22": (683.13, 331.81),
    }
    label_names_1f = {
        "Vector_6": "西侧连廊",
        "east-corridor": "东侧主廊",
        "Vector_8": "入户门厅",
        "Vector_7": "5 单元候梯厅",
        "Vector_38": "楼梯间",
        "Vector_15": "值班间",
        "Vector_22": "设备间",
    }
    label_names_2f = {
        **label_names_1f,
        "Vector_8": "2F 门厅",
        "Vector_7": "2F 客梯厅",
    }

    # Wall centre-lines from the flat section layer. These are the bars around
    # the corridor, rooms and stair/plant spaces; solid fills are furniture.
    wall_bars = []
    for path_id, shape in wall_shapes.items():
        if not shape["fill"].startswith("url("):
            continue
        x0, y0, x1, y1 = shape["bbox"]
        if x1 - x0 >= y1 - y0:
            a = (x0, (y0 + y1) / 2)
            b = (x1, (y0 + y1) / 2)
        else:
            a = ((x0 + x1) / 2, y0)
            b = ((x0 + x1) / 2, y1)
        wall_bars.append((path_id, a, b))

    # A south entrance gap is cut out of the footprint's bottom edge so the 3D
    # view has an obvious entrance rather than a sealed box.
    entrance_gap = (725.0, 923.0)
    exterior_wall_lines = []
    for (ax, ay), (bx, by) in outer_edges:
        if abs(ay - by) < 0.1 and ay > 690:
            x0, x1 = sorted((ax, bx))
            cursor = x0
            for g0, g1 in [entrance_gap]:
                if g0 > cursor:
                    exterior_wall_lines.append(((cursor, ay), (g0, ay)))
                cursor = max(cursor, g1)
            if cursor < x1:
                exterior_wall_lines.append(((cursor, ay), (x1, ay)))
        else:
            exterior_wall_lines.append(((ax, ay), (bx, by)))

    # Elevator shafts/doors from the plan's elevator group layer.
    elevator_boxes = []
    for path_id, shape in elevator_shapes.items():
        x0, y0, x1, y1 = shape["bbox"]
        if shape["area"] > 1000 and (x1 - x0) > 30 and (y1 - y0) > 30:
            elevator_boxes.append((path_id, shape["bbox"], shape["polygon"]))
    elevator_boxes.sort(key=lambda item: (item[1][0], item[1][1]))

    # Device placements. The four alarmed landmarks use the Figma plan/second
    # ring coordinates. The remaining 1F/2F devices get approximate positions
    # derived from their location labels and are marked as such.
    ring_positions = {
        "1F": {
            "EL-1201": (502.79, 415.01),
            "EL-1203": (883.79, 408.66),
        },
        "2F": {
            "EL-1207": (971.39, 432.1),
            "EL-1206": (1036.59, 442.41),
        },
    }
    approximate_positions = {
        "1F": {
            "EL-1204": (570.7, 396.6),
            "EL-1205": (729.0, 462.0),
        },
        "2F": {
            "EL-1202": (446.91, 484.48),
            "EL-1208": (1090.8, 388.0),
        },
    }
    door_device_map = {
        "1F": {
            # Figma plan lift boxes: 483.7, 551.0, 864.7, 925.7, 989.2
            "EL-1201": "Vector",
            "EL-1203": "Vector_13",
        },
        "2F": {
            "EL-1207": "Vector_19",
            "EL-1206": "Vector_25",
        },
    }

    floors: list[dict[str, Any]] = []
    building_entities: list[dict[str, Any]] = []

    for floor_id, level, elevation, label_names, provenance in [
        (
            "1F", 1, 0.0, label_names_1f,
            {"source": "figma", "precision": "approximate", "label": "Figma 1F 室内平面图层",
             "note": "由 Figma 1F 平面图层底板/剖切围护/客梯组提取；房间、墙体及设备点位为演示近似，不是 CAD 测绘图。"},
        ),
        (
            "2F", 2, FLOOR_TO_FLOOR, label_names_2f,
            {"source": "figma", "precision": "approximate", "label": "Figma 2F 同源层 + 2F 标签",
             "note": "Figma 2F 使用与 1F 相同的室内地坪/剖切围护几何，但没有独立平面图层；本页复用 1F 平面几何并替换 2F 标签。设备点位为演示近似。"},
        ),
    ]:
        spaces = []
        label_records = []
        display_space_fills: dict[str, str] = {}
        for source_id, kind, label1, label2 in space_specs:
            shape = floor_shapes.get(source_id)
            if shape is None:
                continue
            space_id = f"{floor_id}:space-{source_id}"
            label = label1 if floor_id == "1F" else label2
            spaces.append({
                "id": space_id,
                "kind": kind,
                "label": label,
                "polygon": polygon_points(shape["polygon"]),
                "confidence": 0.55,
            })
            display_space_fills[space_id] = shape["fill"] if shape["fill"].startswith("#") else "#F8F5EB"
            if source_id in label_names:
                u, v = label_positions_1f[source_id]
                label_records.append(label_record(floor_id, len(label_records) + 1, label_names[source_id], u, v, space_id))
        for custom_id, spec in custom_spaces.items():
            space_id = f"{floor_id}:space-{custom_id}"
            label = spec["label1F"] if floor_id == "1F" else spec["label2F"]
            spaces.append({
                "id": space_id,
                "kind": spec["kind"],
                "label": label,
                "polygon": polygon_points(spec["polygon"]),
                "confidence": 0.5,
            })
            display_space_fills[space_id] = spec["fill"]
            u, v = label_positions_1f[custom_id]
            label_records.append(label_record(floor_id, len(label_records) + 1, label, u, v, space_id))

        # Wall segments: exterior footprint (with the south entrance gap) plus
        # the cut-section bars around the rooms.
        walls = []
        for i, ((ax, ay), (bx, by)) in enumerate(exterior_wall_lines):
            walls.append({
                "id": f"{floor_id}:wall-exterior-{i + 1}",
                "kind": "exterior",
                "points": [normalize(ax, ay), normalize(bx, by)],
                "thicknessMeters": 0.18,
                "heightMeters": 2.7,
                "source": "figma",
                "confidence": 0.56,
            })
        for path_id, a, b in wall_bars:
            points = [normalize(a[0], a[1]), normalize(b[0], b[1])]
            walls.append({
                "id": f"{floor_id}:wall-{path_id}",
                "kind": "interior",
                "points": points,
                "thicknessMeters": 0.16,
                "heightMeters": WALL_HEIGHT,
                "source": "figma",
                "confidence": 0.6,
            })

        doors = []
        shafts = []
        elevators = []
        for box_index, (path_id, bounds, poly) in enumerate(elevator_boxes):
            cx, cy = centroid_polygon(poly)
            shaft_id = f"{floor_id}:shaft-{path_id}"
            door_id = f"{floor_id}:door-{path_id}"
            elev_id = f"{floor_id}:elev-{path_id}"
            linked_device = next(
                (device_id for device_id, source in door_device_map.get(floor_id, {}).items() if source == path_id),
                None,
            )
            label = next((d["label"] for d in devices if d["id"] == linked_device), "电梯") if linked_device else "电梯"
            shafts.append({
                "id": shaft_id,
                "label": label,
                "kind": "passenger",
                "polygon": polygon_points(poly),
                "elevatorIds": [elev_id],
                "confidence": 0.58,
            })
            door = {
                "id": door_id,
                "kind": "elevator",
                "label": label,
                "center": normalize(cx, cy),
                "orientationDeg": 0,
                "widthMeters": round((bounds[2] - bounds[0]) / W * WIDTH_M, 2),
                "shaftId": shaft_id,
                "spaceIds": [],
                "confidence": 0.58,
            }
            if linked_device:
                door["deviceId"] = linked_device
            doors.append(door)
            elevators.append({
                "id": elev_id,
                "label": label,
                "shaftId": shaft_id,
                "kind": "passenger",
                "doorIds": [door_id],
                "confidence": 0.55,
            })

        # Display-only props from the furniture layer: desks, chairs, monitors
        # and stair flights. They are not part of the semantic parser contract.
        props = []
        if floor_id in {"1F", "2F"}:
            for path_id, shape in wall_shapes.items():
                fill = shape["fill"]
                if not fill.startswith("#") or fill in {"#F1EEE8", "#F8F5EB", "#E6E8E9", "#DCE3FC"}:
                    continue
                if shape["area"] < 100:
                    continue
                x0, y0, x1, y1 = shape["bbox"]
                height = 0.72 if fill == "#D2C3A8" else 0.46 if fill in {"#CBD3E8", "#CCD5EE"} else 0.9
                props.append({
                    "id": f"{floor_id}:prop-{path_id}",
                    "center": normalize((x0 + x1) / 2, (y0 + y1) / 2),
                    "size": [round((x1 - x0) / W, 6), round((y1 - y0) / H, 6)],
                    "heightMeters": height,
                    "fill": fill,
                    "kind": "stair" if fill == "#D9DDE3" else "furniture",
                })

        staircases = []
        for prop in props:
            if prop["kind"] != "stair":
                continue
            half_u, half_v = prop["size"][0] / 2, prop["size"][1] / 2
            cu, cv = prop["center"]["u"], prop["center"]["v"]
            staircases.append({
                "id": prop["id"].replace("prop-", "stair-"),
                "label": "楼梯",
                "polygon": [
                    {"u": round(cu - half_u, 6), "v": round(cv - half_v, 6)},
                    {"u": round(cu + half_u, 6), "v": round(cv - half_v, 6)},
                    {"u": round(cu + half_u, 6), "v": round(cv + half_v, 6)},
                    {"u": round(cu - half_u, 6), "v": round(cv + half_v, 6)},
                ],
                "direction": "unknown",
                "confidence": 0.45,
            })
        props = [prop for prop in props if prop["kind"] != "stair"]

        floor = {
            "id": floor_id,
            "name": f"{floor_id} · {'一层' if floor_id == '1F' else '二层'}",
            "level": level,
            "coordinateSystem": {
                "normalized": {"origin": "top-left", "uAxis": "right", "vAxis": "down", "uRange": [0, 1], "vRange": [0, 1]},
                "source": {
                    "widthPx": W, "heightPx": H,
                    "fileName": "figma-12-1F-plan.svg" if floor_id == "1F" else "figma-12-2F-source.svg",
                },
                "metric": {
                    "scaleKnown": False,
                    "widthMeters": WIDTH_M,
                    "depthMeters": DEPTH_M,
                    "floorElevationMeters": elevation,
                    "floorToFloorMeters": FLOOR_TO_FLOOR,
                    "wallHeightMeters": WALL_HEIGHT,
                    "slabThicknessMeters": 0.18,
                    "doorHeightMeters": 2.2,
                    "shaftHeightMeters": FLOOR_TO_FLOOR,
                },
            },
            "footprint": {
                "polygon": polygon_points(footprint_path),
                "confidence": 0.58,
                "source": "figma",
            },
            "provenance": provenance,
            "alignment": (
                {"status": "base", "reference": "1F Figma plan", "note": "1F 作为源基准；2F 复用 1F 的地坪、围护和井道坐标。"}
                if floor_id == "1F" else
                {"status": "aligned", "reference": "1F footprint / shaft axes", "note": "2F 复用 1F 的平面几何，不额外引入对齐误差。"}
            ),
            "walls": walls,
            "spaces": spaces,
            "doors": doors,
            "shafts": shafts,
            "elevators": elevators,
            "staircases": staircases,
            "labels": label_records,
            "recognition": {
                "overallConfidence": 0.55 if floor_id == "1F" else 0.45,
                "warnings": [
                    {
                        "code": "PARSER_FALLBACK_MANUAL",
                        "message": "该层由 Figma 平面图层近似重建，不是 CAD/测绘几何；请以界面来源标记为准。",
                        "severity": "info",
                        "confidence": 0.5,
                    }
                ],
            },
            # Display-only extensions used by the R3F renderer. They do not
            # alter the shared TwinFloor semantics.
            "display": {
                "spaceFills": display_space_fills,
                "props": props,
                "planFrame": {"u0": 0.0, "v0": 0.0, "u1": 1.0, "v1": 1.0},
            },
        }
        floors.append(floor)

    for device in devices:
        floor_id = str(device["floor"])
        pos = ring_positions.get(floor_id, {}).get(device["id"])
        placement = "figma-ring"
        if pos is None:
            pos = approximate_positions.get(floor_id, {}).get(device["id"])
            placement = "approximate"
        if pos is None:
            placement = "unmapped"
        entity = {
            "id": device["id"],
            "kind": "device",
            "floorId": floor_id,
            "metadata": {
                "label": device["label"],
                "location": device["location"],
                "placement": placement,
                "mapPublished": bool(device.get("mapPublished")),
            },
        }
        if pos is not None:
            entity["geometry"] = normalize(*pos)
        building_entities.append(entity)

    document = {
        "schemaVersion": "0.1.0",
        "building": {
            "id": "12",
            "name": "云栖园区 / 12 号楼",
            "floors": floors,
            "entities": building_entities,
            "relationships": [],
        },
        "generatedFrom": {
            "floorLayer": str((ASSETS / LAYER_FILES["floor"]).relative_to(ROOT)).replace("\\", "/"),
            "wallLayer": str((ASSETS / LAYER_FILES["walls"]).relative_to(ROOT)).replace("\\", "/"),
            "elevatorLayer": str((ASSETS / LAYER_FILES["elevators"]).relative_to(ROOT)).replace("\\", "/"),
            "labels": "output/S3/product/cartography.js (plan/second ring and label positions)",
            "note": "1F flat plan is the base geometry; 2F reuses the same interior geometry with 2F labels because Figma has no separate flat 2F plan.",
        },
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(document, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"wrote {OUT} | floors={len(floors)} walls={sum(len(f['walls']) for f in floors)} spaces={sum(len(f['spaces']) for f in floors)} elevators={sum(len(f['elevators']) for f in floors)} entities={len(building_entities)}")


if __name__ == "__main__":
    main()
