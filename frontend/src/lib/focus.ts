import type { FocusSource } from '@contracts';

export type FocusOrigin = FocusSource | 'map';

export const FOCUS_SOURCE_LABEL: Record<FocusOrigin, string> = {
  search: '搜索',
  queue: '当班队列',
  list: '设备/记录列表',
  map: '地图',
  log: '事件记录',
  analysis: '分析',
  import: '地图导入',
  'direct-link': '链接',
  system: '系统',
  // 'map' is already in FocusSource, but keep the label explicit for readers.
};

export function focusOriginLabel(source: FocusOrigin | string): string {
  return FOCUS_SOURCE_LABEL[source as FocusOrigin] ?? '系统';
}
