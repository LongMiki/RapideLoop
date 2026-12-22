import type { LayerId, ViewMode } from '@contracts';
import { LAYER_CONTRACT } from '@contracts';
import {
  DEFAULT_FLOOR_ID,
  DEFAULT_LAYERS,
  DEFAULT_MODE,
  DEFAULT_TIME_PRESET,
  type TimePreset
} from '@/stores/useTwinStore';

export interface ParsedMonitorUrl {
  mode: ViewMode;
  floorId: string;
  focusedId: string | null;
  selectedId: string | null;
  layers: Record<LayerId, boolean>;
  timePreset: TimePreset;
}

const TIME_PRESETS: TimePreset[] = ['now', 'today', '7d'];

export function parseMonitorUrl(search: string): ParsedMonitorUrl {
  const params = new URLSearchParams(search);
  const modeParam = params.get('mode');
  const mode: ViewMode = modeParam === 'plan' || modeParam === '3d' ? modeParam : DEFAULT_MODE;
  const floorId = params.get('floor') || DEFAULT_FLOOR_ID;
  const focusedId = params.get('focus') || null;
  const inspectParam = params.get('inspect');
  const selectedId = inspectParam ?? focusedId;
  const timeParam = params.get('time');
  const timePreset: TimePreset = TIME_PRESETS.includes(timeParam as TimePreset)
    ? (timeParam as TimePreset)
    : DEFAULT_TIME_PRESET;

  let layers: Record<LayerId, boolean>;
  if (params.has('layers')) {
    const visible = new Set((params.get('layers') || '').split(',').map((value) => value.trim()).filter(Boolean));
    layers = LAYER_CONTRACT.reduce((acc, layer) => {
      acc[layer.id] = visible.has(layer.id);
      return acc;
    }, {} as Record<LayerId, boolean>);
  } else {
    layers = { ...DEFAULT_LAYERS };
  }

  return { mode, floorId, focusedId, selectedId, layers, timePreset };
}

function layersEqual(a: Record<LayerId, boolean>, b: Record<LayerId, boolean>): boolean {
  return LAYER_CONTRACT.every((layer) => a[layer.id] === b[layer.id]);
}

export function encodeMonitorSearch(state: {
  mode: ViewMode;
  floorId: string;
  focusedId: string | null;
  selectedId: string | null;
  layers: Record<LayerId, boolean>;
  timePreset: TimePreset;
}): string {
  const params = new URLSearchParams();
  params.set('building', '12');
  params.set('floor', state.floorId);
  params.set('mode', state.mode);
  if (state.focusedId) params.set('focus', state.focusedId);
  if (state.selectedId && state.selectedId !== state.focusedId) params.set('inspect', state.selectedId);
  if (!layersEqual(state.layers, DEFAULT_LAYERS)) {
    params.set(
      'layers',
      LAYER_CONTRACT.filter((layer) => state.layers[layer.id]).map((layer) => layer.id).join(',')
    );
  }
  if (state.timePreset !== DEFAULT_TIME_PRESET) params.set('time', state.timePreset);
  // The frozen URL contract shows layers with literal commas; keep the
  // shareable URL readable while URLSearchParams still handles every value.
  return '?' + params.toString().replaceAll('%2C', ',');
}

export function sameParsedState(parsed: ParsedMonitorUrl, state: {
  mode: ViewMode;
  floorId: string;
  focusedId: string | null;
  selectedId: string | null;
  layers: Record<LayerId, boolean>;
  timePreset: TimePreset;
}): boolean {
  return (
    parsed.mode === state.mode &&
    parsed.floorId === state.floorId &&
    parsed.focusedId === state.focusedId &&
    parsed.selectedId === state.selectedId &&
    parsed.timePreset === state.timePreset &&
    layersEqual(parsed.layers, state.layers)
  );
}

export function readMonitorHash(hash: string): { pathname: string; search: string } {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return { pathname: '/', search: '' };
  const url = new URL(raw, window.location.origin);
  return { pathname: url.pathname || '/', search: url.search };
}


