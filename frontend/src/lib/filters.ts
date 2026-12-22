import type { DeviceFixture, EventRow } from '@/types';
import type { TwinFilters } from '@/stores/useTwinStore';

export function timeToMinutes(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

export function formatMinutes(value: number): string {
  const hour = Math.floor(value / 60);
  const minute = Math.round(value % 60);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function eventMatchesTimeWindow(event: EventRow, filters: TwinFilters): boolean {
  if (!filters.timeWindow) return true;
  const value = timeToMinutes(event.time);
  return value >= filters.timeWindow.from && value <= filters.timeWindow.to;
}

export function eventMatchesFilters(event: EventRow, device: DeviceFixture | undefined, filters: TwinFilters): boolean {
  if (filters.severities.length && (!event.severity || !filters.severities.includes(event.severity))) return false;
  if (filters.floors.length && (!device || !filters.floors.includes(String(device.floor)))) return false;
  if (filters.deviceIds.length && !filters.deviceIds.includes(event.deviceId)) return false;
  return eventMatchesTimeWindow(event, filters);
}

export function deviceMatchesFilters(
  device: DeviceFixture,
  filters: TwinFilters,
  events: readonly EventRow[]
): boolean {
  if (filters.severities.length && (!device.severity || !filters.severities.includes(device.severity))) return false;
  if (filters.floors.length && !filters.floors.includes(String(device.floor))) return false;
  if (filters.deviceIds.length && !filters.deviceIds.includes(device.id)) return false;
  if (filters.timeWindow) {
    return events.some((event) => event.deviceId === device.id && eventMatchesTimeWindow(event, filters));
  }
  return true;
}

export function activeFilterCount(filters: TwinFilters): number {
  return filters.severities.length
    + filters.floors.length
    + filters.deviceIds.length
    + (filters.timeWindow ? 1 : 0);
}

export function activeFilterSummary(filters: TwinFilters): string[] {
  const summary: string[] = [];
  if (filters.severities.length) summary.push(`等级 ${filters.severities.join('/')}`);
  if (filters.floors.length) summary.push(`楼层 ${filters.floors.join('/')}`);
  if (filters.deviceIds.length) summary.push(`设备 ${filters.deviceIds.join('/')}`);
  if (filters.timeWindow) summary.push(`时间 ${formatMinutes(filters.timeWindow.from)}–${formatMinutes(filters.timeWindow.to)}`);
  return summary;
}
