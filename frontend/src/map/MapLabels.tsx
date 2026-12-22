import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Severity } from '@/types';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { QUEUE_DEVICE_IDS, SEVERITY_ROMAN } from '@/lib/severity';
import { SeverityGlyph } from '@/components/SeverityGlyph';
import { activeFilterCount, deviceMatchesFilters } from '@/lib/filters';
import { floorWorldPoint } from '@/lib/twinGeometry';
import { labelHeight, useSceneMotion } from './SceneMotionContext';

interface LabelLayerData {
  key: string;
  kind: 'room' | 'device';
  id: string;
  floorId: string;
  text: string;
  x: number;
  z: number;
  floorElevation: number;
  offset: number;
  severity?: Severity | null;
  selected?: boolean;
  hovered?: boolean;
  eventCount?: number;
}

export function MapLabelLayer() {
  const data = useTwinData();
  const layers = useTwinStore((state) => state.layers);
  const floorView = useTwinStore((state) => state.floorView);
  const floorId = useTwinStore((state) => state.floorId);
  const selectedId = useTwinStore((state) => state.selectedId);
  const focusedId = useTwinStore((state) => state.focusedId);
  const hoveredId = useTwinStore((state) => state.hoveredId);
  const filters = useTwinStore((state) => state.filters);
  const focusEntity = useTwinStore((state) => state.focusEntity);

  const labels = useMemo<LabelLayerData[]>(() => {
    if (!layers.labels) return [];
    const result: LabelLayerData[] = [];
    const eventCounts = new Map<string, number>();
    for (const event of data.events) eventCounts.set(event.deviceId, (eventCounts.get(event.deviceId) ?? 0) + 1);
    const filtersActive = activeFilterCount(filters) > 0;

    const activeLabelFloorId = floorView === 'all' && !data.floorById.has(floorId)
      ? data.floors[0]?.id ?? floorId
      : floorId;

    for (const floor of data.floors) {
      const isActiveFloor = floor.id === activeLabelFloorId;
      const floorVisible = floorView === 'all' || isActiveFloor;
      if (!floorVisible) continue;

      // The multi-floor stack keeps room labels on the active floor only.
      if (isActiveFloor) {
        for (const label of floor.labels) {
          const [x, z] = floorWorldPoint(floor, label.center.u, label.center.v);
          result.push({
            key: `room:${label.id}`,
            kind: 'room',
            id: label.id,
            floorId: floor.id,
            text: label.text,
            x,
            z,
            floorElevation: floor.coordinateSystem.metric.floorElevationMeters,
            offset: 0
          });
        }
      }

      if (!layers.devices) continue;
      for (const device of data.devices) {
        if (String(device.floor) !== floor.id) continue;
        const placement = data.devicePlacementById.get(device.id);
        if (!placement) continue;
        const selected = selectedId === device.id || focusedId === device.id;
        const hovered = hoveredId === device.id;
        const allowedByStack = isActiveFloor || selected || hovered;
        const filtersMatch = !filtersActive || deviceMatchesFilters(device, filters, data.events);
        const shownForState = (QUEUE_DEVICE_IDS as readonly string[]).includes(device.id) || selected || hovered;
        if (!allowedByStack || !shownForState) continue;
        if (!filtersMatch && !selected && !hovered) continue;
        const [x, z] = floorWorldPoint(floor, placement.u, placement.v);
        result.push({
          key: `device:${device.id}`,
          kind: 'device',
          id: device.id,
          floorId: floor.id,
          text: device.label,
          x,
          z,
          floorElevation: floor.coordinateSystem.metric.floorElevationMeters,
          offset: 0.1,
          severity: device.severity,
          selected,
          hovered,
          eventCount: eventCounts.get(device.id) ?? 0
        });
      }
    }
    return result;
  }, [data, filters, floorId, floorView, focusedId, hoveredId, layers.alarms, layers.devices, layers.events, layers.labels, selectedId]);

  return (
    <div className="map-label-layer" aria-label="地图标注">
      {labels.map((label) => (
        label.kind === 'room' ? (
          <span
            key={label.key}
            className="map-label map-label--room"
            data-map-label
            data-x={label.x}
            data-z={label.z}
            data-floor-y={label.floorElevation}
            data-y-offset={label.offset}
          >
            {label.text}
          </span>
        ) : (
          <button
            key={label.key}
            type="button"
            className={`map-label map-label--device severity-${label.severity ?? 'none'}${label.selected ? ' is-selected' : ''}${label.hovered ? ' is-hovered' : ''}`}
            data-map-label
            data-x={label.x}
            data-z={label.z}
            data-floor-y={label.floorElevation}
            data-y-offset={label.offset}
            title={`定位 ${label.text}`}
            aria-label={`定位 ${label.text}`}
            onClick={(event) => {
              event.stopPropagation();
              focusEntity(label.id, { source: 'map', floorId: label.floorId, floorView: 'single' });
            }}
            onDoubleClick={(event) => {
              event.stopPropagation();
              focusEntity(label.id, { source: 'map', floorId: label.floorId, floorView: 'single' });
            }}
          >
            {label.severity && layers.alarms ? <SeverityGlyph severity={label.severity} size={13} /> : null}
            {label.severity && layers.alarms ? <>{SEVERITY_ROMAN[label.severity]} · </> : null}
            {label.text}
            {layers.events && label.eventCount ? <em>{label.eventCount}</em> : null}
          </button>
        )
      ))}
    </div>
  );
}

function estimatedLabelWidth(element: HTMLElement, device: boolean): number {
  const text = element.textContent?.trim() ?? '';
  let width = 0;
  for (const character of text) {
    if (character === ' ') width += 3;
    else if (/[\u3400-\u9fff]/u.test(character)) width += 11;
    else width += 6.5;
  }
  return width + (device ? 28 : 18);
}

interface ProjectedLabel {
  element: HTMLElement;
  device: boolean;
  screenX: number;
  screenY: number;
  width: number;
  height: number;
}

function labelsOverlap(a: ProjectedLabel, b: ProjectedLabel): boolean {
  return Math.abs(a.screenX - b.screenX) < (a.width + b.width) / 2
    && Math.abs(a.screenY - b.screenY) < (a.height + b.height) / 2;
}

/** Runs inside the R3F canvas and writes only CSS transforms to the DOM label layer. */
export function MapLabelProjector() {
  const motion = useSceneMotion();
  const vector = useRef(new THREE.Vector3());

  useFrame(({ camera, size }) => {
    const layer = document.querySelector<HTMLElement>('.map-label-layer');
    if (!layer) return;
    const elements = layer.querySelectorAll<HTMLElement>('[data-map-label]');
    const elevationT = motion.current.elevationT;
    const height = labelHeight(elevationT);
    const projected: ProjectedLabel[] = [];
    for (const element of elements) {
      const x = Number(element.dataset.x);
      const z = Number(element.dataset.z);
      const floorY = Number(element.dataset.floorY);
      const offset = Number(element.dataset.yOffset ?? 0);
      const device = element.classList.contains('map-label--device');
      const deviceLift = device ? 0.42 * elevationT : 0;
      if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(floorY)) {
        element.style.display = 'none';
        continue;
      }
      vector.current.set(x, floorY + height + offset + deviceLift, z).project(camera);
      if (vector.current.z < -1 || vector.current.z > 1) {
        element.style.display = 'none';
        continue;
      }
      const screenX = ((vector.current.x + 1) / 2) * size.width;
      const screenY = ((1 - vector.current.y) / 2) * size.height;
      element.style.display = '';
      element.style.transform = `translate3d(${screenX}px, ${screenY}px, 0) translate(-50%, -50%)`;
      element.style.opacity = '1';
      projected.push({
        element,
        device,
        screenX,
        screenY,
        width: estimatedLabelWidth(element, device),
        height: device ? 25 : 19
      });
    }
    const deviceLabels = projected.filter((label) => label.device);
    const acceptedRoomLabels: ProjectedLabel[] = [];
    for (const label of projected) {
      if (label.device) continue;
      if (deviceLabels.some((deviceLabel) => labelsOverlap(label, deviceLabel))
        || acceptedRoomLabels.some((roomLabel) => labelsOverlap(label, roomLabel))) {
        label.element.style.display = 'none';
      } else {
        acceptedRoomLabels.push(label);
      }
    }
  });

  return null;
}
