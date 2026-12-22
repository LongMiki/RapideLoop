import * as THREE from 'three';
import type { Point2 } from '@contracts';
import type { GeneratedFloor } from '@/types';

export function shapeFromNormalizedPoints(points: Point2[], floor: GeneratedFloor): THREE.Shape {
  const width = floor.coordinateSystem.metric.widthMeters ?? 39.6;
  const depth = floor.coordinateSystem.metric.depthMeters ?? 22.28;
  const shape = new THREE.Shape();
  points.forEach((point, index) => {
    const x = (point.u - 0.5) * width;
    const z = (point.v - 0.5) * depth;
    // ShapeGeometry lives in XY. rotateX(-PI/2) maps shape Y to world Z;
    // using -z here makes positive v point south (+Z).
    if (index === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();
  return shape;
}

export function floorShapeGeometry(points: Point2[], floor: GeneratedFloor): THREE.ShapeGeometry {
  const geometry = new THREE.ShapeGeometry(shapeFromNormalizedPoints(points, floor));
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

export function slabGeometry(floor: GeneratedFloor): THREE.ExtrudeGeometry {
  const shape = shapeFromNormalizedPoints(floor.footprint?.polygon ?? [], floor);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.18,
    bevelEnabled: false,
    curveSegments: 1
  });
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

export function pointsFromNormalized(points: Point2[], floor: GeneratedFloor, y = 0): THREE.Vector3[] {
  const width = floor.coordinateSystem.metric.widthMeters ?? 39.6;
  const depth = floor.coordinateSystem.metric.depthMeters ?? 22.28;
  return points.map((point) => new THREE.Vector3((point.u - 0.5) * width, y, (point.v - 0.5) * depth));
}

export function polygonLoop(points: Point2[], floor: GeneratedFloor, y = 0.02): THREE.BufferGeometry {
  const world = pointsFromNormalized(points, floor, y);
  if (world.length) world.push(world[0].clone());
  return new THREE.BufferGeometry().setFromPoints(world);
}

export function polygonCenter(points: Point2[], floor: GeneratedFloor): [number, number, number] {
  const width = floor.coordinateSystem.metric.widthMeters ?? 39.6;
  const depth = floor.coordinateSystem.metric.depthMeters ?? 22.28;
  let u = 0;
  let v = 0;
  for (const point of points) {
    u += point.u;
    v += point.v;
  }
  u /= Math.max(1, points.length);
  v /= Math.max(1, points.length);
  return [(u - 0.5) * width, 0, (v - 0.5) * depth];
}
