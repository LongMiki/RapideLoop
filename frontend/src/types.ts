import type {
  Point2,
  TwinBuilding,
  TwinDocument,
  TwinFloor,
  TwinFloorProvenance
} from '@contracts';

export type Connectivity = 'online' | 'offline';
export type Severity = 1 | 2 | 3 | 4;

export interface DeviceFixture {
  id: string;
  label: string;
  building: string;
  floor: string;
  location: string;
  connectivity: Connectivity;
  severity: Severity | null;
  direction: string | null;
  loadKg: number | null;
  mapPublished: boolean;
}

export interface EventRow {
  key: string;
  time: string;
  id: string;
  deviceId: string;
  title: string;
  status: string;
  severity: Severity | null;
}

export interface ContractFixtures {
  schemaVersion: number;
  synthetic: boolean;
  scope: string;
  snapshotTime: string;
  metrics: { devices: number; online: number; offline: number };
  severitySemantics: Record<string, string>;
  devices: DeviceFixture[];
  eventRows: EventRow[];
  analytics: { current: number[][]; previous: number[][] };
}

export interface ContractData {
  schemaVersion: number;
  product: string;
  synthetic: boolean;
  themes: unknown;
  severity: unknown[];
  fixtures: ContractFixtures;
}

export interface RegistryPublished {
  version: number;
  source: string;
  sourceLabel: string;
  parser?: string;
  imageVersion: string;
  previewUrl: string | null;
  coordinateSystem: {
    type: string;
    origin: string;
    width: number;
    height: number;
  };
  shapes: unknown[];
  doors: unknown[];
  navigation: Record<string, unknown>;
  publishedAt: string;
  /** Generic CV/OCR worker result. Only worker-published floors carry this. */
  twinFloor?: TwinFloor | null;
}

export interface RegistryFloor {
  id: string;
  name: string;
  deviceCount: number;
  publishedVersion: number;
  published: RegistryPublished | null;
  draft: unknown | null;
}

export interface RegistryBuilding {
  id: string;
  name: string;
  floors: RegistryFloor[];
}

export interface RegistryData {
  synthetic: boolean;
  parser: string;
  generatedAt: string;
  buildings: RegistryBuilding[];
}

export interface DisplayProp {
  id: string;
  center: Point2;
  size: [number, number];
  heightMeters: number;
  fill: string;
  kind: 'furniture' | 'stair' | string;
}

export interface DisplaySpace {
  spaceFills: Record<string, string>;
  props: DisplayProp[];
  planFrame: { u0: number; v0: number; u1: number; v1: number };
}

export interface GeneratedFloor extends TwinFloor {
  provenance: TwinFloorProvenance;
  display: DisplaySpace;
}

export interface GeneratedBuilding extends Omit<TwinBuilding, 'floors'> {
  floors: GeneratedFloor[];
}

export interface GeneratedTwinDocument extends Omit<TwinDocument, 'building'> {
  building: GeneratedBuilding;
  generatedFrom?: {
    floorLayer: string;
    wallLayer: string;
    elevatorLayer: string;
    labels: string;
    note: string;
  };
}

export type EntityKind = 'device' | 'space' | 'floor' | 'event';

export interface ResolvedEntity {
  id: string;
  kind: EntityKind;
  floorId: string;
  label: string;
  point?: Point2;
  device?: DeviceFixture;
  event?: EventRow;
}

export interface BootstrapData {
  contract: ContractData;
  registry: RegistryData;
  geometry: GeneratedTwinDocument;
  devices: DeviceFixture[];
  events: EventRow[];
  deviceById: Map<string, DeviceFixture>;
  eventByKey: Map<string, EventRow>;
  floors: GeneratedFloor[];
  floorById: Map<string, GeneratedFloor>;
  registryFloorById: Map<string, RegistryFloor>;
  entityById: Map<string, ResolvedEntity>;
  spaceById: Map<string, { floorId: string; label?: string; kind: string }>;
  devicePlacementById: Map<string, Point2>;
  publishedFloorIds: Set<string>;
}
