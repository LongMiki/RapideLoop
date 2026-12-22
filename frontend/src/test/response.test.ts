import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { EventRow, GeneratedFloor } from '@/types';
import { buildResponseFlow } from '@/lib/response';
import { buildRescueRoute } from '@/lib/rescueRoute';
import { SEVERITY_META, SEVERITY_ROMAN } from '@/lib/severity';

const require = createRequire(import.meta.url);
const contract = require('../../../output/rapide-handoff/RapideLoop-contract.json') as {
  fixtures: { devices: Array<Record<string, any>>; eventRows: EventRow[] };
};
const geometry = require('../../public/data/twin-building.json') as {
  building: { floors: GeneratedFloor[] };
};
const device = (id: string) => contract.fixtures.devices.find((item) => item.id === id) as any;
const events = contract.fixtures.eventRows;

describe('four-level emergency semantics', () => {
  it('gives each level a distinct shape, response mode and notification behavior', () => {
    const levels = [1, 2, 3, 4] as const;
    expect(levels.map((level) => SEVERITY_META[level].shape)).toEqual(['diamond', 'triangle', 'square', 'circle']);
    expect(levels.map((level) => SEVERITY_ROMAN[level])).toEqual(['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ']);
    expect(SEVERITY_META[1].notification).toContain('二次确认');
    expect(SEVERITY_META[2].notification).toContain('可收起');
    expect(SEVERITY_META[3].notification).toContain('不抢焦点');
    expect(SEVERITY_META[4].notification).toContain('静默');
  });

  it('shows the real rescue chain for the level-1 elevator incident', () => {
    const flow = buildResponseFlow(device('EL-1203'), events)!;
    expect(flow.title).toBe('困人救援');
    expect(flow.routeLabel).toBe('救援路线');
    expect(flow.stages.map((stage) => stage.label)).toEqual(['告警确认', '记录派单', '明确接单', '到场反馈', '核验闭环']);
    expect(flow.stages.map((stage) => stage.state)).toEqual(['done', 'done', 'done', 'done', 'current']);
    expect(flow.doneCount).toBe(4);
    expect(flow.nextAction).toBe('核验人员结果并登记后续接管');
    expect(flow.followUp?.title).toBe('设备接管');
  });

  it('uses different, shorter response paths for levels 2 to 4', () => {
    const risk = buildResponseFlow(device('EL-1207'), events)!;
    expect(risk.title).toBe('风险核实');
    expect(risk.stages.map((stage) => stage.label)).toEqual(['风险记录', '现场核实', '风险解除']);
    expect(risk.currentStage?.id).toBe('verify');

    const inspect = buildResponseFlow(device('EL-1201'), events)!;
    expect(inspect.title).toBe('异常巡检');
    expect(inspect.stages.map((stage) => stage.state)).toEqual(['done', 'current', 'pending']);

    const maintenance = buildResponseFlow(device('EL-1206'), events)!;
    expect(maintenance.title).toBe('维保跟进');
    expect(maintenance.routeLabel).toBeNull();
    expect(maintenance.currentStage?.id).toBe('plan');
  });

  it('returns null for a device without a level', () => {
    expect(buildResponseFlow({ ...device('EL-1202'), severity: null }, events)).toBeNull();
  });
});

describe('demo rescue route', () => {
  it('draws a labelled lobby-to-lift route only for a routable level', () => {
    const floor = geometry.building.floors.find((item) => item.id === '1F')!;
    const door = floor.doors.find((item) => item.deviceId === 'EL-1203')!;
    const route = buildRescueRoute(floor, device('EL-1203'), door.center)!;
    expect(route.startLabel).toBe('入户门厅');
    expect(route.endLabel).toBe('03 号客梯');
    expect(route.waypoint).toBeDefined();
    expect(route.summary).toBe('入户门厅 → 03 号客梯');
    expect(route.dashed).toBe(true);
  });

  it('does not draw a route for the maintenance reminder level', () => {
    const floor = geometry.building.floors.find((item) => item.id === '2F')!;
    const door = floor.doors.find((item) => item.deviceId === 'EL-1206')!;
    expect(buildRescueRoute(floor, device('EL-1206'), door.center)).toBeNull();
  });
});
