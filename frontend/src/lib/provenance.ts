import type { GeometrySource } from '@contracts';

export const GEOMETRY_SOURCE_LABEL: Record<GeometrySource, string> = {
  cad: 'CAD',
  vector: '矢量',
  raster: '栅格',
  figma: 'Figma',
  manual: '手工'
};

export const GEOMETRY_SOURCE_CODE: Record<GeometrySource, string> = {
  cad: 'cad',
  vector: 'vector',
  raster: 'raster',
  figma: 'figma',
  manual: 'manual'
};

export function geometrySourceLabel(source: GeometrySource | string): string {
  return GEOMETRY_SOURCE_LABEL[source as GeometrySource] ?? String(source);
}

export function geometrySourceCode(source: GeometrySource | string): string {
  return GEOMETRY_SOURCE_CODE[source as GeometrySource] ?? String(source);
}
