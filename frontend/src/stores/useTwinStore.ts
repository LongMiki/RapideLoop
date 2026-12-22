import { create } from 'zustand';
import type { FocusSource, LayerId, ViewMode } from '@contracts';
import { LAYER_CONTRACT } from '@contracts';
import type { ResolvedEntity, Severity } from '@/types';
import type { DemoRole } from '@/lib/roles';

export type FloorView = 'single' | 'all';
export type TimePreset = 'now' | 'today' | '7d';
export type ThemeMode = 'light' | 'dark';

export interface TimeWindow {
  /** Minutes from midnight, inclusive. */
  from: number;
  to: number;
}

/** Shared cross-filter dimensions used by analysis, lists, logs and the map. */
export interface TwinFilters {
  /** Empty means all. */
  severities: Severity[];
  floors: string[];
  deviceIds: string[];
  timeWindow: TimeWindow | null;
}

export interface FocusContext {
  focusedId: string | null;
  selectedId: string | null;
  floorId: string;
  floorView: FloorView;
  mode: ViewMode;
  focusSource: FocusSource | 'map';
}

export const EMPTY_FILTERS: TwinFilters = {
  severities: [],
  floors: [],
  deviceIds: [],
  timeWindow: null
};

export const DEFAULT_FLOOR_ID = '1F';
export const DEFAULT_MODE: ViewMode = '3d';
export const DEFAULT_TIME_PRESET: TimePreset = 'now';
export const DEFAULT_THEME: ThemeMode = 'light';

export const DEFAULT_LAYERS: Record<LayerId, boolean> = LAYER_CONTRACT.reduce(
  (acc, layer) => {
    acc[layer.id] = layer.defaultVisible;
    return acc;
  },
  {} as Record<LayerId, boolean>
);

export interface FocusEntityOptions {
  source?: FocusSource;
  floorId?: string;
  select?: boolean;
  inspect?: boolean;
  /** Inspector target when it differs from the camera target (e.g. event linked to a device). */
  inspectId?: string;
  animate?: boolean;
  floorView?: FloorView;
  mode?: ViewMode;
  /** Internal history moves (restoring a prior context) must not push again. */
  record?: boolean;
}

export interface HydrateOptions {
  mode?: ViewMode;
  floorId?: string;
  focusedId?: string | null;
  selectedId?: string | null;
  layers?: Partial<Record<LayerId, boolean>>;
  timePreset?: TimePreset;
}

export interface TwinStore {
  mode: ViewMode;
  floorId: string;
  floorView: FloorView;
  focusedId: string | null;
  selectedId: string | null;
  hoveredId: string | null;
  focusSource: FocusSource | 'map';
  focusIntent: 'inspect' | 'resolve' | 'review';
  focusNonce: number;
  cameraNonce: number;
  layers: Record<LayerId, boolean>;
  timePreset: TimePreset;
  /** Normalized entity index, populated once by DataProvider and shared by all views. */
  entityIndex: Record<string, ResolvedEntity>;
  /** Demo identity; the server remains the authority for capability checks. */
  role: DemoRole;
  theme: ThemeMode;
  filters: TwinFilters;
  focusHistory: FocusContext[];
  /** Duty notes keyed by the selected entity (device id for linked events). */
  notes: Record<string, string>;
  /** Hint to the URL bridge: explicit focus/selection is a history entry. */
  historyMode: 'push' | 'replace';

  // Ephemeral shell state (never in the URL).
  searchOpen: boolean;
  deviceDrawerOpen: boolean;

  setMode: (mode: ViewMode, options?: { floorView?: FloorView }) => void;
  setFloor: (floorId: string, options?: { preserveSelection?: boolean; preserveFocus?: boolean }) => void;
  setFloorView: (view: FloorView) => void;
  focusEntity: (entityId: string, options?: FocusEntityOptions) => void;
  selectEntity: (entityId: string | null, source?: FocusSource | 'map', options?: { focus?: boolean }) => void;
  clearSelection: () => void;
  hoverEntity: (entityId: string | null) => void;
  setLayer: (layer: LayerId, visible: boolean) => void;
  toggleLayer: (layer: LayerId) => void;
  setTimePreset: (preset: TimePreset) => void;
  setEntityIndex: (index: Record<string, ResolvedEntity>) => void;
  setRole: (role: DemoRole) => void;
  setTheme: (theme: ThemeMode) => void;
  toggleSeverityFilter: (severity: Severity) => void;
  toggleFloorFilter: (floorId: string) => void;
  setSeverityFilters: (severities: Severity[]) => void;
  setFloorFilters: (floors: string[]) => void;
  toggleDeviceFilter: (deviceId: string) => void;
  setDeviceFilter: (deviceIds: string[]) => void;
  setTimeWindow: (window: TimeWindow | null) => void;
  clearFilters: () => void;
  setNote: (key: string, value: string) => void;
  focusBack: () => void;
  fitScope: () => void;
  resetView: () => void;
  topView: () => void;
  setSearchOpen: (open: boolean) => void;
  setDeviceDrawerOpen: (open: boolean) => void;
  hydrate: (options: HydrateOptions) => void;
}

function bump(state: TwinStore) {
  return {
    focusNonce: state.focusNonce + 1,
    cameraNonce: state.cameraNonce + 1
  };
}

function captureContext(state: TwinStore): FocusContext {
  return {
    focusedId: state.focusedId,
    selectedId: state.selectedId,
    floorId: state.floorId,
    floorView: state.floorView,
    mode: state.mode,
    focusSource: state.focusSource
  };
}

function sameContext(a: FocusContext, b: FocusContext): boolean {
  return a.focusedId === b.focusedId
    && a.selectedId === b.selectedId
    && a.floorId === b.floorId
    && a.floorView === b.floorView
    && a.mode === b.mode;
}

function pushHistory(history: FocusContext[], context: FocusContext): FocusContext[] {
  if (history.length && sameContext(history[history.length - 1], context)) return history;
  return [...history, context].slice(-12);
}

export const useTwinStore = create<TwinStore>((set, get) => ({
  mode: DEFAULT_MODE,
  floorId: DEFAULT_FLOOR_ID,
  floorView: 'single',
  focusedId: null,
  selectedId: null,
  hoveredId: null,
  focusSource: 'system',
  focusIntent: 'inspect',
  focusNonce: 0,
  cameraNonce: 0,
  layers: { ...DEFAULT_LAYERS },
  timePreset: DEFAULT_TIME_PRESET,
  entityIndex: {},
  role: 'viewer',
  theme: DEFAULT_THEME,
  filters: { ...EMPTY_FILTERS },
  focusHistory: [],
  notes: {},
  historyMode: 'replace',
  searchOpen: false,
  deviceDrawerOpen: false,

  setMode: (mode, options) => {
    const state = get();
    if (state.mode === mode && (!options?.floorView || state.floorView === options.floorView)) return;
    // All-floor stack is a 3D view. A plan view of the stack would overlap
    // floors; keep the stack explicitly 3D rather than pretending otherwise.
    const floorView = options?.floorView ?? (mode === 'plan' ? 'single' : state.floorView);
    set({
      mode,
      floorView,
      cameraNonce: state.cameraNonce + 1,
      historyMode: 'replace'
    });
  },

  setFloor: (floorId, options = {}) => {
    const state = get();
    if (state.floorId === floorId && state.floorView === 'single' && state.focusedId === null) return;
    set({
      floorId,
      floorView: 'single',
      focusedId: options.preserveFocus ? state.focusedId : null,
      selectedId: options.preserveSelection === false ? null : state.selectedId,
      cameraNonce: state.cameraNonce + 1,
      focusNonce: state.focusNonce + 1,
      historyMode: 'replace'
    });
  },

  setFloorView: (floorView) => {
    const state = get();
    if (state.floorView === floorView) return;
    set({
      floorView,
      focusedId: floorView === 'all' ? null : state.focusedId,
      mode: floorView === 'all' ? '3d' : state.mode,
      cameraNonce: state.cameraNonce + 1,
      historyMode: 'replace'
    });
  },

  focusEntity: (entityId, options = {}) => {
    const state = get();
    const floorId = options.floorId ?? state.floorId;
    const mode = options.mode ?? state.mode;
    const floorView = options.floorView ?? 'single';
    const selectedId = options.select === false
      ? state.selectedId
      : (options.inspect === false
        ? state.selectedId
        : (options.inspectId !== undefined ? options.inspectId : entityId));
    const nextContext: FocusContext = {
      focusedId: entityId,
      selectedId,
      floorId,
      floorView,
      mode,
      focusSource: options.source ?? state.focusSource
    };
    const previous = captureContext(state);
    const shouldRecord = options.record !== false && !sameContext(previous, nextContext);
    set({
      focusedId: entityId,
      selectedId,
      floorId,
      floorView,
      mode,
      focusSource: nextContext.focusSource,
      focusIntent: 'inspect',
      focusHistory: shouldRecord ? pushHistory(state.focusHistory, previous) : state.focusHistory,
      ...bump(state),
      historyMode: 'push'
    });
  },

  selectEntity: (entityId, source = 'map', options = {}) => {
    const state = get();
    if (entityId === null) {
      set({ selectedId: null, focusedId: null });
      return;
    }
    set({
      selectedId: entityId,
      focusedId: options.focus === false ? state.focusedId : entityId,
      focusSource: source,
      ...bump(state),
      historyMode: 'push'
    });
  },

  clearSelection: () => {
    const state = get();
    set({
      selectedId: null,
      focusedId: null,
      hoveredId: null,
      focusNonce: state.focusNonce + 1,
      cameraNonce: state.cameraNonce + 1,
      historyMode: 'replace'
    });
  },

  hoverEntity: (entityId) => {
    if (get().hoveredId !== entityId) set({ hoveredId: entityId });
  },

  setLayer: (layer, visible) => {
    const state = get();
    if (state.layers[layer] === visible) return;
    set({ layers: { ...state.layers, [layer]: visible }, historyMode: 'replace' });
  },

  toggleLayer: (layer) => {
    const state = get();
    set({ layers: { ...state.layers, [layer]: !state.layers[layer] }, historyMode: 'replace' });
  },

  setTimePreset: (preset) => {
    if (get().timePreset !== preset) set({ timePreset: preset, historyMode: 'replace' });
  },

  setEntityIndex: (entityIndex) => set({ entityIndex }),

  setRole: (role) => {
    if (get().role !== role) set({ role });
  },

  setTheme: (theme) => {
    if (get().theme !== theme) set({ theme });
  },

  toggleSeverityFilter: (severity) => {
    const current = get().filters;
    const severities = current.severities.includes(severity)
      ? current.severities.filter((item) => item !== severity)
      : [...current.severities, severity].sort((a, b) => a - b);
    set({ filters: { ...current, severities } });
  },

  toggleFloorFilter: (floorId) => {
    const current = get().filters;
    const floors = current.floors.includes(floorId)
      ? current.floors.filter((item) => item !== floorId)
      : [...current.floors, floorId].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    set({ filters: { ...current, floors } });
  },

  setSeverityFilters: (severities) => {
    set({ filters: { ...get().filters, severities: [...new Set(severities)].sort((a, b) => a - b) } });
  },

  setFloorFilters: (floors) => {
    set({
      filters: {
        ...get().filters,
        floors: [...new Set(floors)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      }
    });
  },

  toggleDeviceFilter: (deviceId) => {
    const current = get().filters;
    const deviceIds = current.deviceIds.includes(deviceId)
      ? current.deviceIds.filter((item) => item !== deviceId)
      : [...current.deviceIds, deviceId];
    set({ filters: { ...current, deviceIds } });
  },

  setDeviceFilter: (deviceIds) => {
    const current = get().filters;
    set({ filters: { ...current, deviceIds: [...new Set(deviceIds)] } });
  },

  setTimeWindow: (timeWindow) => {
    const current = get().filters;
    set({ filters: { ...current, timeWindow } });
  },

  clearFilters: () => {
    set({ filters: { ...EMPTY_FILTERS } });
  },

  setNote: (key, value) => {
    const notes = { ...get().notes };
    if (value.trim()) notes[key] = value;
    else delete notes[key];
    set({ notes });
  },

  focusBack: () => {
    const state = get();
    if (!state.focusHistory.length) return;
    const previous = state.focusHistory[state.focusHistory.length - 1];
    set({
      focusedId: previous.focusedId,
      selectedId: previous.selectedId,
      floorId: previous.floorId,
      floorView: previous.floorView,
      mode: previous.mode,
      focusSource: previous.focusSource,
      focusIntent: 'inspect',
      focusHistory: state.focusHistory.slice(0, -1),
      ...bump(state),
      historyMode: 'push'
    });
  },

  fitScope: () => {
    const state = get();
    set({
      focusedId: null,
      floorView: state.mode === 'plan' ? 'single' : state.floorView,
      cameraNonce: state.cameraNonce + 1,
      focusNonce: state.focusNonce + 1,
      historyMode: 'replace'
    });
  },

  resetView: () => {
    const state = get();
    set({
      mode: '3d',
      focusedId: null,
      floorView: state.floorView === 'all' ? 'all' : 'single',
      cameraNonce: state.cameraNonce + 1,
      focusNonce: state.focusNonce + 1,
      historyMode: 'replace'
    });
  },

  topView: () => {
    const state = get();
    set({
      mode: 'plan',
      floorView: 'single',
      focusedId: null,
      cameraNonce: state.cameraNonce + 1,
      focusNonce: state.focusNonce + 1,
      historyMode: 'replace'
    });
  },

  setSearchOpen: (open) => set({ searchOpen: open }),
  setDeviceDrawerOpen: (open) => set({ deviceDrawerOpen: open }),

  hydrate: (options) => {
    const state = get();
    const mode = options.mode ?? state.mode;
    const floorId = options.floorId ?? state.floorId;
    const focusedId = options.focusedId !== undefined ? options.focusedId : state.focusedId;
    const selectedId = options.selectedId !== undefined
      ? options.selectedId
      : (options.focusedId !== undefined ? options.focusedId : state.selectedId);
    const layers = options.layers ? { ...state.layers, ...options.layers } : state.layers;
    set({
      mode,
      floorId,
      floorView: 'single',
      focusedId,
      selectedId,
      layers,
      timePreset: options.timePreset ?? state.timePreset,
      focusSource: 'direct-link',
      focusNonce: state.focusNonce + 1,
      cameraNonce: state.cameraNonce + 1,
      historyMode: 'replace'
    });
  }
}));
