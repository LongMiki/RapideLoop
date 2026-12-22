import { useMemo } from 'react';
import * as THREE from 'three';
import { useTwinStore, type ThemeMode } from '@/stores/useTwinStore';
import type { Severity } from '@/types';

export interface MapPalette {
  slab: string;
  slabEdge: string;
  wallTop: string;
  wallSide: string;
  wallEdge: string;
  shaft: string;
  shaftEdge: string;
  door: string;
  elevatorCar: string;
  stair: string;
  stairEdge: string;
  selected: string;
  hover: string;
  marker: string;
  markerOffline: string;
  focusRing: string;
  spaceFallback: string;
  hallFallback: string;
  severity: Record<Severity, string>;
}

function palette(theme: ThemeMode): MapPalette {
  if (theme === 'dark') {
    return {
      slab: '#1A2235',
      slabEdge: '#46536E',
      wallTop: '#56637D',
      wallSide: '#3B4860',
      wallEdge: '#697794',
      shaft: '#A9B7FF',
      shaftEdge: '#92A0C6',
      door: '#8FA0C8',
      elevatorCar: '#A8B2FF',
      stair: '#4A5773',
      stairEdge: '#7C89A4',
      selected: '#A8B2FF',
      hover: '#D0D6FF',
      marker: '#A8B2FF',
      markerOffline: '#697897',
      focusRing: '#D0D6FF',
      spaceFallback: '#222C42',
      hallFallback: '#34436A',
      severity: {
        1: '#FF9FB4',
        2: '#F5C77E',
        3: '#9BC7FC',
        4: '#8DE0C3'
      }
    };
  }
  return {
    slab: '#EFEAE1',
    slabEdge: '#B1BDD1',
    wallTop: '#FBF9F3',
    wallSide: '#C8D1E2',
    wallEdge: '#B1BDD1',
    shaft: '#2D3A66',
    shaftEdge: '#5C6FA8',
    door: '#303D61',
    elevatorCar: '#4B55BF',
    stair: '#D9DDE3',
    stairEdge: '#B1BDD1',
    selected: '#4B55BF',
    hover: '#7B86E8',
    marker: '#4A53BF',
    markerOffline: '#8A93A7',
    focusRing: '#4B55BF',
    spaceFallback: '#F1EEE8',
    hallFallback: '#DCE3FC',
    severity: {
      1: '#A63252',
      2: '#865616',
      3: '#275995',
      4: '#215F50'
    }
  };
}

export function useMapPalette(): MapPalette {
  const theme = useTwinStore((state) => state.theme);
  return useMemo(() => palette(theme), [theme]);
}

/** Darken candidate SVG/vector fills that were authored for a light plan. */
export function tonePlanFill(color: string, theme: ThemeMode): string {
  if (theme !== 'dark') return color;
  const value = new THREE.Color(color);
  value.multiplyScalar(0.36);
  value.lerp(new THREE.Color('#1D2842'), 0.32);
  return `#${value.getHexString()}`;
}
