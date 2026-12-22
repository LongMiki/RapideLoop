import { describe, expect, it } from 'vitest';
import geometryDocument from '../../public/data/twin-building.json';
import type { GeneratedFloor } from '@/types';
import type { Point2 } from '@contracts';
import { floorWorldPoint, footprintBounds, polygonAreaMeters } from '@/lib/twinGeometry';
import { encodeMonitorSearch, parseMonitorUrl, sameParsedState } from '@/lib/url';

const floors = geometryDocument.building.floors as unknown as GeneratedFloor[];

describe('coordinate contract', () => {
  it('maps normalized centre to zero and edges with the current floor dimensions', () => {
    const floor = floors[0];
    expect(floorWorldPoint(floor, 0.5, 0.5)).toEqual([0, 0]);
    const width = floor.coordinateSystem.metric.widthMeters ?? 39.6;
    const depth = floor.coordinateSystem.metric.depthMeters ?? 22.28;
    const [x, z] = floorWorldPoint(floor, 1, 1);
    expect(x).toBeCloseTo(width / 2, 6);
    expect(z).toBeCloseTo(depth / 2, 6);
  });

  it('computes footprint bounds with floor elevation and wall height', () => {
    const floor = floors[1];
    const bounds = footprintBounds(floor);
    expect(bounds.maxX).toBeGreaterThan(bounds.minX);
    expect(bounds.maxZ).toBeGreaterThan(bounds.minZ);
    expect(bounds.minY).toBe(floor.coordinateSystem.metric.floorElevationMeters);
    expect(bounds.maxY - bounds.minY).toBeCloseTo(floor.coordinateSystem.metric.wallHeightMeters, 6);
  });

  it('computes polygon area in metres from normalized points', () => {
    const floor = floors[0];
    const width = floor.coordinateSystem.metric.widthMeters ?? 39.6;
    const depth = floor.coordinateSystem.metric.depthMeters ?? 22.28;
    const square: Point2[] = [
      { u: 0.25, v: 0.25 },
      { u: 0.75, v: 0.25 },
      { u: 0.75, v: 0.75 },
      { u: 0.25, v: 0.75 }
    ];
    expect(polygonAreaMeters(floor, square)).toBeCloseTo((0.5 * width) * (0.5 * depth), 4);
  });

  it('round-trips the monitor URL state through parse and encode', () => {
    const state = {
      mode: 'plan' as const,
      floorId: '2F',
      focusedId: 'EL-1207',
      selectedId: 'event:audit-09',
      layers: { ...parseMonitorUrl('').layers, labels: false },
      timePreset: '7d' as const
    };
    const search = encodeMonitorSearch(state);
    const parsed = parseMonitorUrl(search);
    expect(parsed.mode).toBe('plan');
    expect(parsed.floorId).toBe('2F');
    expect(parsed.focusedId).toBe('EL-1207');
    expect(parsed.selectedId).toBe('event:audit-09');
    expect(parsed.timePreset).toBe('7d');
    expect(parsed.layers.labels).toBe(false);
    expect(sameParsedState(parsed, state)).toBe(true);
  });

  it('falls back to safe defaults for malformed URL values', () => {
    const parsed = parseMonitorUrl('?mode=sideways&floor=99F&time=year&layers=not-a-layer');
    expect(parsed.mode).toBe('3d');
    expect(parsed.floorId).toBe('99F');
    expect(parsed.timePreset).toBe('now');
    expect(Object.values(parsed.layers).every((value) => value === false)).toBe(true);
  });
});
