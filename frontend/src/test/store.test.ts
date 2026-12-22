import { beforeEach, describe, expect, it } from 'vitest';
import type { ResolvedEntity } from '@/types';
import {
  DEFAULT_LAYERS,
  EMPTY_FILTERS,
  useTwinStore
} from '@/stores/useTwinStore';

function resetStore() {
  useTwinStore.setState({
    mode: '3d',
    floorId: '1F',
    floorView: 'single',
    focusedId: null,
    selectedId: null,
    hoveredId: null,
    focusSource: 'system',
    focusIntent: 'inspect',
    focusNonce: 0,
    cameraNonce: 0,
    layers: { ...DEFAULT_LAYERS },
    timePreset: 'now',
    entityIndex: {},
    role: 'viewer',
    theme: 'light',
    filters: { ...EMPTY_FILTERS, severities: [], floors: [], deviceIds: [] },
    focusHistory: [],
    notes: {},
    historyMode: 'replace',
    searchOpen: false,
    deviceDrawerOpen: false
  });
}

const entities: Record<string, ResolvedEntity> = {
  'EL-1201': { id: 'EL-1201', kind: 'device', floorId: '1F', label: '01 号客梯', point: { u: 0.35, v: 0.51 } },
  'EL-1203': { id: 'EL-1203', kind: 'device', floorId: '1F', label: '03 号客梯', point: { u: 0.61, v: 0.5 } }
};

describe('TwinStore', () => {
  beforeEach(() => {
    resetStore();
    useTwinStore.getState().setEntityIndex(entities);
  });

  it('keeps one selection/focus identity across a focus sequence', () => {
    const store = useTwinStore.getState();
    store.focusEntity('EL-1201', { source: 'search' });
    expect(useTwinStore.getState().focusedId).toBe('EL-1201');
    expect(useTwinStore.getState().selectedId).toBe('EL-1201');
    expect(useTwinStore.getState().focusSource).toBe('search');
  });

  it('records and restores the previous focus context', () => {
    useTwinStore.getState().focusEntity('EL-1201', { source: 'search' });
    useTwinStore.getState().focusEntity('EL-1203', { source: 'queue', floorId: '2F' });
    expect(useTwinStore.getState().focusHistory.length).toBeGreaterThan(0);
    useTwinStore.getState().focusBack();
    const state = useTwinStore.getState();
    expect(state.focusedId).toBe('EL-1201');
    expect(state.selectedId).toBe('EL-1201');
    expect(state.floorId).toBe('1F');
    expect(state.focusSource).toBe('search');
  });

  it('supports event inspection while focusing the linked device', () => {
    useTwinStore.getState().focusEntity('EL-1203', { source: 'log', inspectId: 'event:audit-09' });
    const state = useTwinStore.getState();
    expect(state.focusedId).toBe('EL-1203');
    expect(state.selectedId).toBe('event:audit-09');
    expect(state.focusHistory.length).toBeGreaterThan(0);
  });

  it('preserves notes and selection across mode and floor changes', () => {
    const store = useTwinStore.getState();
    store.focusEntity('EL-1201', { source: 'list' });
    store.setNote('EL-1201', '待复核');
    useTwinStore.getState().setMode('plan');
    expect(useTwinStore.getState().floorView).toBe('single');
    expect(useTwinStore.getState().notes['EL-1201']).toBe('待复核');
    useTwinStore.getState().setFloor('2F');
    expect(useTwinStore.getState().floorId).toBe('2F');
    expect(useTwinStore.getState().selectedId).toBe('EL-1201');
    expect(useTwinStore.getState().notes['EL-1201']).toBe('待复核');
  });

  it('switches all-floor views to 3D and clears focus but keeps inspection', () => {
    useTwinStore.getState().focusEntity('EL-1201', { source: 'queue' });
    useTwinStore.getState().setFloorView('all');
    const state = useTwinStore.getState();
    expect(state.floorView).toBe('all');
    expect(state.mode).toBe('3d');
    expect(state.focusedId).toBeNull();
    expect(state.selectedId).toBe('EL-1201');
  });

  it('maintains shared filter dimensions and clears them', () => {
    const store = useTwinStore.getState();
    store.toggleSeverityFilter(2);
    store.toggleFloorFilter('2F');
    store.toggleDeviceFilter('EL-1203');
    store.setTimeWindow({ from: 585, to: 610 });
    expect(useTwinStore.getState().filters.severities).toEqual([2]);
    expect(useTwinStore.getState().filters.floors).toEqual(['2F']);
    expect(useTwinStore.getState().filters.deviceIds).toEqual(['EL-1203']);
    expect(useTwinStore.getState().filters.timeWindow).toEqual({ from: 585, to: 610 });
    useTwinStore.getState().clearFilters();
    expect(useTwinStore.getState().filters).toEqual(EMPTY_FILTERS);
  });

  it('stores role, theme and empty notes correctly', () => {
    const store = useTwinStore.getState();
    store.setRole('map-admin');
    store.setTheme('dark');
    store.setNote('EL-1201', '  ');
    expect(useTwinStore.getState().role).toBe('map-admin');
    expect(useTwinStore.getState().theme).toBe('dark');
    expect(useTwinStore.getState().notes['EL-1201']).toBeUndefined();
  });
});
