import type { Point2 } from '@contracts';
import type { GeneratedFloor, ResolvedEntity } from '@/types';

export interface WorldBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

export function floorWorldPoint(floor: GeneratedFloor, u: number, v: number): [number, number] {
  const width = floor.coordinateSystem.metric.widthMeters ?? 39.6;
  const depth = floor.coordinateSystem.metric.depthMeters ?? 22.28;
  return [(u - 0.5) * width, (v - 0.5) * depth];
}

export function footprintBounds(floor: GeneratedFloor): WorldBounds {
  const points = floor.footprint?.polygon ?? [];
  if (!points.length) return { minX: -10, maxX: 10, minZ: -7, maxZ: 7, minY: 0, maxY: 3 };
  const world = points.map((point) => floorWorldPoint(floor, point.u, point.v));
  const xs = world.map(([x]) => x);
  const zs = world.map(([, z]) => z);
  const elevation = floor.coordinateSystem.metric.floorElevationMeters;
  const wallHeight = floor.coordinateSystem.metric.wallHeightMeters;
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minZ: Math.min(...zs),
    maxZ: Math.max(...zs),
    minY: elevation,
    maxY: elevation + wallHeight
  };
}

export function unionBounds(bounds: WorldBounds[]): WorldBounds | null {
  if (!bounds.length) return null;
  return bounds.reduce((acc, item) => ({
    minX: Math.min(acc.minX, item.minX),
    maxX: Math.max(acc.maxX, item.maxX),
    minZ: Math.min(acc.minZ, item.minZ),
    maxZ: Math.max(acc.maxZ, item.maxZ),
    minY: Math.min(acc.minY, item.minY),
    maxY: Math.max(acc.maxY, item.maxY)
  }));
}

export function spacesBounds(floor: GeneratedFloor, spaceId: string): WorldBounds | null {
  const space = floor.spaces.find((item) => item.id === spaceId);
  if (!space) return null;
  const world = space.polygon.map((point) => floorWorldPoint(floor, point.u, point.v));
  if (!world.length) return null;
  const xs = world.map(([x]) => x);
  const zs = world.map(([, z]) => z);
  const elevation = floor.coordinateSystem.metric.floorElevationMeters;
  const wallHeight = floor.coordinateSystem.metric.wallHeightMeters;
  return {
    minX: Math.min(...xs) - 0.8,
    maxX: Math.max(...xs) + 0.8,
    minZ: Math.min(...zs) - 0.8,
    maxZ: Math.max(...zs) + 0.8,
    minY: elevation,
    maxY: elevation + wallHeight
  };
}

export function focusBounds(entity: ResolvedEntity, floor: GeneratedFloor): WorldBounds | null {
  if (entity.kind === 'space') {
    return spacesBounds(floor, entity.id);
  }
  if (!entity.point) return null;
  const [x, z] = floorWorldPoint(floor, entity.point.u, entity.point.v);
  const elevation = floor.coordinateSystem.metric.floorElevationMeters;
  const wallHeight = floor.coordinateSystem.metric.wallHeightMeters;
  return {
    minX: x - 4.8,
    maxX: x + 4.8,
    minZ: z - 3.8,
    maxZ: z + 3.8,
    minY: elevation,
    maxY: elevation + wallHeight
  };
}

export function boundsCenter(bounds: WorldBounds): [number, number, number] {
  return [
    (bounds.minX + bounds.maxX) / 2,
    (bounds.minY + bounds.maxY) / 2,
    (bounds.minZ + bounds.maxZ) / 2
  ];
}

export function boundsCorners(bounds: WorldBounds): [number, number, number][] {
  const result: [number, number, number][] = [];
  for (const x of [bounds.minX, bounds.maxX]) {
    for (const y of [bounds.minY, bounds.maxY]) {
      for (const z of [bounds.minZ, bounds.maxZ]) {
        result.push([x, y, z]);
      }
    }
  }
  return result;
}

export function polygonAreaMeters(floor: GeneratedFloor, points: Point2[]): number {
  if (points.length < 3) return 0;
  const world = points.map((point) => floorWorldPoint(floor, point.u, point.v));
  let area = 0;
  for (let index = 0; index < world.length; index += 1) {
    const [x1, z1] = world[index];
    const [x2, z2] = world[(index + 1) % world.length];
    area += x1 * z2 - x2 * z1;
  }
  return Math.abs(area) / 2;
}

export function worldFromPoint(
  floor: GeneratedFloor,
  point: Point2,
  height = 0
): [number, number, number] {
  const [x, z] = floorWorldPoint(floor, point.u, point.v);
  return [x, floor.coordinateSystem.metric.floorElevationMeters + height, z];
}
