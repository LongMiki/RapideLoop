import type { Point2 } from '@contracts';
import type { DeviceFixture, GeneratedFloor } from '@/types';
import { SEVERITY_META } from './severity';

export interface RescueRoute {
  start: Point2;
  waypoint: Point2;
  end: Point2;
  startLabel: string;
  endLabel: string;
  summary: string;
  label: string;
  dashed: true;
}

function distance(a: Point2, b: Point2): number {
  return Math.hypot(a.u - b.u, a.v - b.v);
}

/**
 * Builds a clearly labelled demo route: lobby/near entrance label -> the
 * nearest lift-hall/corridor label -> the selected lift door. It is a visual
 * cue, not a navigation graph and not a promise of a passable path.
 */
export function buildRescueRoute(floor: GeneratedFloor, device: DeviceFixture, placement: Point2): RescueRoute | null {
  if (!device.severity || !SEVERITY_META[device.severity].routeLabel) return null;
  const startLabel = floor.labels.find((label) => /门厅|入口/.test(label.text) && !/候梯厅|电梯厅/.test(label.text))
    ?? floor.labels.find((label) => /门厅|入口/.test(label.text));
  if (!startLabel) return null;
  const start = startLabel.center;
  const end = placement;
  const waypointCandidates = floor.labels.filter((label) => label !== startLabel
    && /候梯厅|客梯厅|连廊|主廊/.test(label.text)
    && !/门厅|入口/.test(label.text));
  const nearest = waypointCandidates.sort((a, b) => distance(a.center, end) - distance(b.center, end))[0];
  const waypoint = nearest?.center ?? { u: (start.u + end.u) / 2, v: (start.v + end.v) / 2 };
  const routeLabel = SEVERITY_META[device.severity].routeLabel ?? '路线';
  const summary = `${startLabel.text} → ${device.label}`;
  return {
    start,
    waypoint,
    end,
    startLabel: startLabel.text,
    endLabel: device.label,
    summary,
    label: routeLabel,
    dashed: true
  };
}
