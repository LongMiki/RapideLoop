import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const {
  prepareWorkerResult,
  mapCandidatesToDevices
} = require('../../../output/S3/product/map-worker-result.cjs') as {
  prepareWorkerResult: (workerResult: unknown, context: unknown) => any;
  mapCandidatesToDevices: (twinFloor: unknown, devices: unknown[]) => any[];
};

const devices = [
  { id: 'EL-1209', label: '09 号客梯', floor: '3F', location: '北侧候梯厅' },
  { id: 'EL-1210', label: '10 号客梯', floor: '3F', location: '北侧候梯厅' },
  { id: 'EL-1211', label: '11 号客梯', floor: '3F', location: '北侧候梯厅' },
  { id: 'EL-1212', label: '12 号客梯', floor: '3F', location: '北侧候梯厅' }
];

function sampleWorkerResult() {
  return {
    schemaVersion: '0.1.0',
    parser: { id: 'rl-floorplan-worker', version: '0.2.0' },
    source: { kind: 'raster', fileName: 'renamed.bin' },
    status: 'ok',
    failureType: null,
    failureTypes: ['scale_unconfirmed'],
    warnings: [{ code: 'NO_SCALE', message: 'no scale', severity: 'warn' }],
    diagnostics: { geometryHash: 'abc123' },
    floorDrafts: [{
      id: '3F',
      name: '3F',
      level: 3,
      coordinateSystem: {
        normalized: { origin: 'top-left', uAxis: 'right', vAxis: 'down', uRange: [0, 1], vRange: [0, 1] },
        source: { widthPx: 1600, heightPx: 900, fileName: 'renamed.bin' },
        metric: {
          scaleKnown: false,
          floorElevationMeters: 0,
          floorToFloorMeters: 3.2,
          wallHeightMeters: 3,
          slabThicknessMeters: 0.18,
          doorHeightMeters: 2.2,
          shaftHeightMeters: 3.2
        }
      },
      provenance: {
        source: 'raster',
        precision: 'approximate',
        label: 'Raster auto-recognition (approximate geometry)',
        note: 'english worker note'
      },
      alignment: { status: 'unconfirmed', reference: 'none', note: 'english alignment note' },
      footprint: { polygon: [[0, 0], [1, 0], [1, 1], [0, 1]], confidence: 0.4, source: 'raster' },
      walls: [{ id: 'wall-1', kind: 'exterior', points: [[0, 0], [1, 0]], thicknessMeters: 0.18, heightMeters: 3 }],
      spaces: [{ id: 'space-1', kind: 'room', label: '设备间', polygon: [[0, 0], [1, 0], [1, 1], [0, 1]], confidence: 0.7 }],
      doors: [{
        id: 'door-1',
        label: 'EL-1209',
        center: { u: 0.35, v: 0.48 },
        kind: 'elevator',
        confidence: 0.8,
        deviceId: 'EL-1209'
      }],
      shafts: [{ id: 'shaft-1', kind: 'passenger', polygon: [[0.3, 0.4], [0.4, 0.4], [0.4, 0.6], [0.3, 0.6]], confidence: 0.7 }],
      elevators: [{ id: 'elev-1', label: 'EL-1209', shaftId: 'shaft-1', kind: 'passenger', doorIds: ['door-1'], confidence: 0.8 }],
      staircases: [{ id: 'stair-1', label: '楼梯', polygon: [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]], confidence: 0.4 }],
      labels: [{ id: 'label-1', text: '设备间', kind: 'room', center: { u: 0.5, v: 0.5 }, bbox: { u0: 0.4, v0: 0.45, u1: 0.6, v1: 0.55 }, confidence: 0.8 }],
      recognition: { overallConfidence: 0.85, warnings: [] }
    }]
  };
}

describe('worker result adapter', () => {
  it('normalizes worker output into the frontend TwinFloor and analysis contract', () => {
    const prepared = prepareWorkerResult(sampleWorkerResult(), {
      floorId: '3F',
      floorName: '3F · 三层',
      level: 3,
      devices
    });
    const floor = prepared.twinFloor;
    expect(prepared.analysis.bindingRequired).toBe(true);
    expect(floor.coordinateSystem.metric.floorElevationMeters).toBeCloseTo(6.4, 6);
    expect(floor.coordinateSystem.metric.widthMeters).toBe(39.6);
    expect(floor.coordinateSystem.metric.depthMeters).toBeCloseTo(22.28, 2);
    expect(floor.alignment.status).toBe('needs_confirmation');
    expect(floor.alignment.note).toContain('坐标需确认');
    expect(floor.provenance.label).toBe('通用 CV/OCR 识别');
    expect(floor.walls[0].points[0]).toEqual({ u: 0, v: 0 });
    expect(floor.footprint.polygon[2]).toEqual({ u: 1, v: 1 });
    expect(floor.doors[0].center).toEqual({ u: 0.35, v: 0.48 });
    expect(floor.doors[0].deviceId).toBeUndefined();
    expect(floor.doors[0].deviceCandidateIds[0]).toBe('EL-1209');
    expect(prepared.analysis.shapes[0].points[0]).toEqual([0, 0]);
    expect(prepared.analysis.points[0].deviceId).toBeNull();
    expect(prepared.analysis.points[0].deviceCandidateIds[0]).toBe('EL-1209');
    expect(prepared.analysis.geometrySummary).toMatchObject({ walls: 1, spaces: 1, doors: 1, elevators: 1, staircases: 1 });
  });

  it('never auto-confirms device bindings', () => {
    const twinFloor = {
      id: '3F',
      doors: [{ id: 'door-1', label: 'EL-1210', deviceId: 'EL-1210' }],
      elevators: []
    };
    const bindings = mapCandidatesToDevices(twinFloor, devices);
    expect(twinFloor.doors[0].deviceId).toBeUndefined();
    expect(bindings[0].requiresConfirmation).toBe(true);
    expect(bindings[0].candidateIds[0]).toBe('EL-1210');
    expect(bindings[0].scores[0].basis).toContain('一致');
  });

  it('returns a null floor for an empty failed result', () => {
    const prepared = prepareWorkerResult({
      status: 'recognition_failed',
      failureType: 'recognition_failed',
      failureTypes: ['recognition_failed', 'structure_missing', 'scale_unconfirmed'],
      warnings: [{ code: 'NO_SCALE', message: 'no scale', severity: 'warn' }],
      floorDrafts: []
    }, { floorId: '3F', level: 3, devices });
    expect(prepared.twinFloor).toBeNull();
    expect(prepared.analysis).toBeNull();
    expect(prepared.status).toBe('recognition_failed');
    expect(prepared.failureTypes).toContain('structure_missing');
  });
});
