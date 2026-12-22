import { describe, expect, it } from 'vitest';
import geometryDocument from '../../public/data/twin-building.json';
import type { GeneratedFloor, ResolvedEntity } from '@/types';
import {
  PLAN_ELEVATION,
  PLAN_FOV,
  THREE_FOV,
  computeCameraPose,
  getSafeArea
} from '@/lib/cameraMath';

const floors = geometryDocument.building.floors as unknown as GeneratedFloor[];

describe('cameraMath', () => {
  it('keeps the panel-aware safe rectangle inside the viewport', () => {
    const safe = getSafeArea(1440, 900);
    expect(safe.left).toBe(336);
    expect(safe.right).toBe(76);
    expect(safe.top).toBe(18);
    expect(safe.bottom).toBe(88);
    expect(safe.safeWidth).toBe(1028);
    expect(safe.safeHeight).toBe(794);
    expect(safe.centerX).toBe(850);
    expect(safe.centerY).toBe(415);
    expect(safe.ndcX).toBeCloseTo(0.18056, 4);
    expect(safe.ndcY).toBeCloseTo(0.07778, 4);
  });

  it('uses the narrow top-down plan camera and the shallow wall mode', () => {
    const pose = computeCameraPose({
      mode: 'plan',
      floorId: '1F',
      floorView: 'single',
      floors,
      width: 1440,
      height: 900
    });
    expect(pose).not.toBeNull();
    expect(pose!.mode).toBe('plan');
    expect(pose!.fov).toBe(PLAN_FOV);
    expect(pose!.elevationT).toBe(PLAN_ELEVATION);
    expect(pose!.position[1]).toBeGreaterThan(pose!.target[1]);
  });

  it('uses perspective and full-height walls in 3D, including all-floor stacking', () => {
    const pose = computeCameraPose({
      mode: '3d',
      floorId: '1F',
      floorView: 'all',
      floors,
      width: 1440,
      height: 900
    });
    expect(pose).not.toBeNull();
    expect(pose!.mode).toBe('3d');
    expect(pose!.fov).toBe(THREE_FOV);
    expect(pose!.elevationT).toBe(1);
    expect(pose!.position[1]).toBeGreaterThan(pose!.target[1]);
  });

  it('focuses a device within its floor and produces a safe-area pose', () => {
    const entity: ResolvedEntity = {
      id: 'EL-1201',
      kind: 'device',
      floorId: '1F',
      label: '01 号客梯',
      point: { u: 0.34916, v: 0.512358 }
    };
    const normal = computeCameraPose({
      mode: '3d',
      floorId: '1F',
      floorView: 'single',
      floors,
      width: 1440,
      height: 900
    })!;
    const focused = computeCameraPose({
      mode: '3d',
      floorId: '1F',
      floorView: 'single',
      floors,
      focusEntity: entity,
      width: 1440,
      height: 900
    })!;
    expect(focused.focusPoint).toBeDefined();
    expect(focused.target).not.toEqual(normal.target);
  });

  it('returns null for a degenerate viewport', () => {
    expect(computeCameraPose({
      mode: '3d',
      floorId: '1F',
      floorView: 'single',
      floors,
      width: 1,
      height: 1
    })).toBeNull();
  });
});
