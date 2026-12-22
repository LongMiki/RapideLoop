import { createContext, useContext, useLayoutEffect, useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { GeometrySource, Point2, TwinFloor, TwinFloorProvenance } from '@contracts';
import type {
  BootstrapData,
  ContractData,
  DeviceFixture,
  EventRow,
  GeneratedFloor,
  GeneratedTwinDocument,
  RegistryData,
  RegistryFloor,
  ResolvedEntity
} from '@/types';
import { BootError, BootScreen } from '@/components/BootScreen';
import { useTwinStore } from '@/stores/useTwinStore';

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`${url} 返回 ${response.status}`);
  return response.json() as Promise<T>;
}

const TwinDataContext = createContext<BootstrapData | null>(null);

function centroid(points: Point2[]): Point2 {
  if (!points.length) return { u: 0.5, v: 0.5 };
  let u = 0;
  let v = 0;
  for (const point of points) {
    u += point.u;
    v += point.v;
  }
  return { u: u / points.length, v: v / points.length };
}

const WORKER_SPACE_FILL: Record<string, string> = {
  corridor: '#F0EEE7',
  hall: '#DDE4FB',
  lobby: '#E8EDF9',
  room: '#F8F5EB',
  stairwell: '#E7EAF0'
};

function point2OrUndefined(value: unknown): Point2 | undefined {
  if (!value || Array.isArray(value) || typeof value !== 'object') return undefined;
  const point = value as Partial<Point2>;
  return typeof point.u === 'number' && typeof point.v === 'number' ? { u: point.u, v: point.v } : undefined;
}

function isWorkerMapLabel(text: string): boolean {
  const compact = text.replace(/\s+/g, '');
  if (!compact) return false;
  if (/(示意|固定样例|非真实|图例|比例|标题|说明|示意数据)/.test(text)) return false;
  if (/^\d+(\.\d+)?m(\+|$)/i.test(compact)) return false;
  return true;
}

function workerFloor(floor: TwinFloor, registryFloor: RegistryFloor): GeneratedFloor {
  const source: GeometrySource = floor.provenance?.source ?? 'raster';
  const provenance: TwinFloorProvenance = floor.provenance ?? {
    source,
    precision: 'approximate',
    label: '通用识别导入',
    note: '由 Phase 4 通用 CV/OCR worker 生成；墙体、房间和梯门均为待人工校对的近似候选。'
  };
  const metric = {
    ...floor.coordinateSystem.metric,
    widthMeters: floor.coordinateSystem.metric.widthMeters ?? 39.6,
    depthMeters: floor.coordinateSystem.metric.depthMeters ?? 22.28
  };
  const doors = floor.doors ?? [];
  const doorLabels = new Set(doors.map((door) => (door.label ?? '').replace(/\s+/g, '')));
  return {
    ...floor,
    id: registryFloor.id || floor.id,
    name: floor.name || registryFloor.name,
    provenance,
    alignment: floor.alignment ?? {
      status: 'needs_confirmation',
      reference: '未找到共享公共核/轴网/井道参照',
      note: '通用识别草稿没有与 1F/2F 共享的配准基准，发布前需人工确认“坐标需确认”。'
    },
    coordinateSystem: { ...floor.coordinateSystem, metric },
    walls: floor.walls ?? [],
    spaces: floor.spaces ?? [],
    doors,
    shafts: floor.shafts ?? [],
    elevators: floor.elevators ?? [],
    staircases: floor.staircases ?? [],
    labels: (floor.labels ?? []).filter((label) => isWorkerMapLabel(label.text) && !doorLabels.has(label.text.replace(/\s+/g, ''))),
    recognition: floor.recognition ?? { overallConfidence: 0.4, warnings: [] },
    display: {
      spaceFills: Object.fromEntries((floor.spaces ?? []).map((space) => [space.id, WORKER_SPACE_FILL[space.kind] ?? '#F4F1E9'])),
      props: [],
      planFrame: { u0: 0, v0: 0, u1: 1, v1: 1 }
    }
  };
}

function buildBootstrap(contract: ContractData, registry: RegistryData, geometry: GeneratedTwinDocument): BootstrapData {
  const devices = contract.fixtures.devices;
  const events = contract.fixtures.eventRows;
  const deviceById = new Map<string, DeviceFixture>(devices.map((device) => [device.id, device]));
  const eventByKey = new Map<string, EventRow>(events.map((event) => [event.key, event]));
  const registryFloorById = new Map<string, RegistryFloor>();
  for (const building of registry.buildings) {
    for (const floor of building.floors) registryFloorById.set(floor.id, floor);
  }
  const staticFloors = geometry.building.floors;
  const floors: GeneratedFloor[] = staticFloors.map((floor) => ({ ...floor }));
  const floorIds = new Set(floors.map((floor) => floor.id));
  for (const registryFloor of registryFloorById.values()) {
    const publishedFloor = registryFloor.published?.twinFloor;
    if (publishedFloor && !floorIds.has(registryFloor.id)) {
      floors.push(workerFloor(publishedFloor, registryFloor));
      floorIds.add(registryFloor.id);
    }
  }
  floors.sort((a, b) => a.level - b.level || a.id.localeCompare(b.id));
  const floorById = new Map<string, GeneratedFloor>(floors.map((floor) => [floor.id, floor]));
  const publishedFloorIds = new Set<string>();
  for (const floor of registryFloorById.values()) {
    if (floor.published) publishedFloorIds.add(floor.id);
  }

  const devicePlacementById = new Map<string, Point2>();
  for (const entity of geometry.building.entities) {
    if (entity.kind !== 'device') continue;
    const point = point2OrUndefined(entity.geometry);
    if (point) devicePlacementById.set(entity.id, point);
  }
  for (const floor of floors) {
    for (const door of floor.doors) {
      if (!door.deviceId) continue;
      const device = deviceById.get(door.deviceId);
      if (device && String(device.floor) === floor.id) devicePlacementById.set(door.deviceId, door.center);
    }
  }

  const entityById = new Map<string, ResolvedEntity>();
  const spaceById = new Map<string, { floorId: string; label?: string; kind: string }>();

  for (const device of devices) {
    const point = devicePlacementById.get(device.id);
    entityById.set(device.id, {
      id: device.id,
      kind: 'device',
      floorId: String(device.floor),
      label: device.label,
      point,
      device
    });
  }

  for (const event of events) {
    const device = deviceById.get(event.deviceId);
    const deviceEntity = entityById.get(event.deviceId);
    entityById.set(`event:${event.key}`, {
      id: `event:${event.key}`,
      kind: 'event',
      floorId: deviceEntity?.floorId ?? String(device?.floor ?? '1F'),
      label: `${event.id} · ${event.title}`,
      point: deviceEntity?.point,
      device,
      event
    });
  }

  for (const floor of registryFloorById.values()) {
    const floorLabel = floor.name.startsWith(floor.id) ? floor.name : `${floor.id} · ${floor.name}`;
    entityById.set(`floor:${floor.id}`, {
      id: `floor:${floor.id}`,
      kind: 'floor',
      floorId: floor.id,
      label: floorLabel
    });
  }

  for (const floor of floors) {
    for (const space of floor.spaces) {
      const label = space.label ?? (space.kind === 'corridor' ? '公共走廊' : space.kind === 'hall' ? '候梯厅' : '未命名空间');
      entityById.set(space.id, {
        id: space.id,
        kind: 'space',
        floorId: floor.id,
        label,
        point: centroid(space.polygon)
      });
      spaceById.set(space.id, { floorId: floor.id, label, kind: space.kind });
    }
  }

  return {
    contract,
    registry,
    geometry,
    devices,
    events,
    deviceById,
    eventByKey,
    floors,
    floorById,
    registryFloorById,
    entityById,
    spaceById,
    devicePlacementById,
    publishedFloorIds
  };
}

export function TwinDataProvider({ children }: { children: ReactNode }) {
  const contractQuery = useQuery({
    queryKey: ['rapideloop', 'contract'],
    queryFn: () => fetchJson<ContractData>('/output/rapide-handoff/RapideLoop-contract.json'),
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1
  });
  const registryQuery = useQuery({
    queryKey: ['rapideloop', 'map-registry'],
    queryFn: () => fetchJson<RegistryData>('/api/maps/registry'),
    staleTime: 10_000,
    retry: 1
  });
  const geometryQuery = useQuery({
    queryKey: ['rapideloop', 'twin-geometry'],
    queryFn: () => fetchJson<GeneratedTwinDocument>(`${import.meta.env.BASE_URL}data/twin-building.json`),
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1
  });

  const isLoading = contractQuery.isPending || registryQuery.isPending || geometryQuery.isPending;
  const error = contractQuery.error ?? registryQuery.error ?? geometryQuery.error;
  const retry = () => {
    void contractQuery.refetch();
    void registryQuery.refetch();
    void geometryQuery.refetch();
  };

  const data = useMemo(() => {
    if (!contractQuery.data || !registryQuery.data || !geometryQuery.data) return null;
    return buildBootstrap(contractQuery.data, registryQuery.data, geometryQuery.data);
  }, [contractQuery.data, registryQuery.data, geometryQuery.data]);

  // The normalized entity index is shared by map, lists, search, charts and
  // the inspector through TwinStore. Layout timing keeps deep-link selections
  // painted with their resolved entity on the first visible frame.
  useLayoutEffect(() => {
    if (data) {
      useTwinStore.getState().setEntityIndex(Object.fromEntries(data.entityById));
    }
  }, [data]);

  if (isLoading) return <BootScreen />;
  if (error || !data) return <BootError error={error} onRetry={retry} />;

  return <TwinDataContext.Provider value={data}>{children}</TwinDataContext.Provider>;
}

export function useTwinData(): BootstrapData {
  const value = useContext(TwinDataContext);
  if (!value) throw new Error('useTwinData must be used inside TwinDataProvider');
  return value;
}
