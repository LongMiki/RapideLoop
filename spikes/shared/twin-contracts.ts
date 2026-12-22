// RapideLoop Phase 0 contract freeze.
// This file is intentionally framework-free so parser, frontend and API can share it.

export type EntityId = string;
export type FloorId = string;
export type BuildingId = string;

export type GeometrySource = 'cad' | 'vector' | 'raster' | 'figma' | 'manual';
export type GeometryPrecision = 'surveyed' | 'cad' | 'vector' | 'approximate' | 'manual';
export type Confidence = number; // 0..1

export interface TwinFloorProvenance {
  source: GeometrySource;
  precision: GeometryPrecision;
  label: string;
  note?: string;
}

export interface Point2 {
  u: number; // 0..1, left -> right
  v: number; // 0..1, top -> bottom
}

export interface SourceBox {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

/**
 * Coordinate freeze:
 * - All geometry is stored as normalized top-left u,v relative to the source floor image.
 * - Plan view renders u,v directly.
 * - 3D view converts u -> X, v -> Z and elevation -> Y (Three.js Y-up),
 *   centered on the building for camera convenience.
 * - If scaleKnown is false, widthMeters/depthMeters are display defaults and
 *   the UI must show "比例未确认".
 */
export interface TwinCoordinateSystem {
  normalized: {
    origin: 'top-left';
    uAxis: 'right';
    vAxis: 'down';
    uRange: [0, 1];
    vRange: [0, 1];
  };
  source: {
    widthPx: number;
    heightPx: number;
    fileName?: string;
    page?: number;
  };
  metric: {
    scaleKnown: boolean;
    widthMeters?: number;
    depthMeters?: number;
    floorElevationMeters: number;
    floorToFloorMeters: number;
    wallHeightMeters: number;
    slabThicknessMeters: number;
    doorHeightMeters: number;
    shaftHeightMeters: number;
  };
}

export interface TwinWall {
  id: EntityId;
  kind: 'exterior' | 'interior' | 'shaft' | 'unknown';
  points: Point2[]; // polyline
  thicknessMeters: number;
  heightMeters: number;
  source: GeometrySource;
  confidence: Confidence;
  sourceBounds?: SourceBox;
}

export interface TwinSpace {
  id: EntityId;
  kind: 'room' | 'corridor' | 'hall' | 'lobby' | 'stairwell' | 'shaft' | 'service' | 'unknown';
  label?: string;
  polygon: Point2[];
  confidence: Confidence;
  sourceBounds?: SourceBox;
}

export interface TwinDoor {
  id: EntityId;
  kind: 'elevator' | 'room' | 'fire' | 'stair' | 'other' | 'unknown';
  label?: string;
  center: Point2;
  orientationDeg?: number; // 0 = +u, 90 = +v
  widthMeters?: number;
  shaftId?: EntityId;
  spaceIds?: EntityId[];
  deviceId?: EntityId; // only after human confirmation
  deviceCandidateIds?: EntityId[]; // unconfirmed candidates
  confidence: Confidence;
  sourceBounds?: SourceBox;
}

export interface TwinShaft {
  id: EntityId;
  label?: string;
  kind: 'passenger' | 'freight' | 'fire' | 'accessible' | 'unknown';
  polygon: Point2[];
  elevatorIds?: EntityId[];
  confidence: Confidence;
  sourceBounds?: SourceBox;
}

export interface TwinElevator {
  id: EntityId;
  label?: string;
  shaftId?: EntityId;
  kind: 'passenger' | 'freight' | 'fire' | 'accessible' | 'unknown';
  doorIds: EntityId[];
  deviceId?: EntityId; // only after human confirmation
  deviceCandidateIds?: EntityId[];
  confidence: Confidence;
}

export interface TwinStair {
  id: EntityId;
  label?: string;
  polygon: Point2[];
  direction?: 'up' | 'down' | 'both' | 'unknown';
  confidence: Confidence;
}

export interface TwinLabel {
  id: EntityId;
  text: string;
  kind: 'room' | 'elevator' | 'floor' | 'dimension' | 'legend' | 'other';
  center: Point2;
  bbox: SourceBox;
  confidence: Confidence;
}

export interface ParseWarning {
  code:
    | 'LOW_RESOLUTION'
    | 'SKEW_DETECTED'
    | 'TEXT_UNREADABLE'
    | 'NO_SCALE'
    | 'WALL_GAP_CLOSED'
    | 'ROOM_UNRESOLVED'
    | 'ELEVATOR_LABEL_UNREADABLE'
    | 'ELEVATOR_CANDIDATE_UNCONFIRMED'
    | 'CURVE_APPROXIMATED'
    | 'UNSUPPORTED_OBJECT'
    | 'PARSER_FALLBACK_MANUAL'
    | 'STRUCTURE_MISSING'
    | 'ELEVATOR_CANDIDATE_MISSING'
    | 'COORDINATE_SCALE_UNCONFIRMED'
    | 'DECORATIVE_OBJECT_IGNORED';
  message: string;
  severity: 'info' | 'warn' | 'error';
  entityId?: EntityId;
  confidence?: Confidence;
}

export interface TwinFloor {
  id: FloorId;
  name: string;
  level: number;
  coordinateSystem: TwinCoordinateSystem;
  /** Optional floor slab / building envelope derived from the source. */
  footprint?: {
    polygon: Point2[];
    confidence: Confidence;
    source: GeometrySource;
  };
  /** Multi-floor registration status. Worker drafts without a shared reference stay unconfirmed. */
  alignment?: {
    status: 'base' | 'aligned' | 'needs_confirmation';
    reference?: string;
    note?: string;
  };
  /** Human-readable source/accuracy label for maps reconstructed without CAD. */
  provenance?: TwinFloorProvenance;
  walls: TwinWall[];
  spaces: TwinSpace[];
  doors: TwinDoor[];
  shafts: TwinShaft[];
  elevators: TwinElevator[];
  staircases: TwinStair[];
  labels: TwinLabel[];
  recognition: {
    overallConfidence: Confidence;
    warnings: ParseWarning[];
  };
}

export interface TwinEntity {
  id: EntityId;
  kind: 'device' | 'incident' | 'log' | 'event';
  floorId?: FloorId;
  parentId?: EntityId;
  geometry?: Point2 | Point2[];
  state?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export type RelationshipType =
  | 'contains'
  | 'locatedAt'
  | 'connects'
  | 'serves'
  | 'hasDoor'
  | 'hasElevator'
  | 'bindsDevice'
  | 'hasIncident'
  | 'hasLog'
  | 'hasEvent'
  | 'adjacentTo'
  | 'references';

export interface TwinRelationship {
  id: string;
  type: RelationshipType;
  fromId: EntityId;
  toId: EntityId;
  confidence?: Confidence;
}

export interface TwinBuilding {
  id: BuildingId;
  name: string;
  parkId?: string;
  parkName?: string;
  floors: TwinFloor[];
  entities: TwinEntity[];
  relationships: TwinRelationship[];
}

export interface TwinDocument {
  schemaVersion: '0.1.0';
  building: TwinBuilding;
}

/* --------------------------------------------------------------------------
 * Parser result contract
 * -------------------------------------------------------------------------- */

export type ParseStatus =
  | 'ok'
  | 'needs_review'
  | 'points_missing'
  | 'recognition_failed'
  | 'unsupported';

export interface ParserSource {
  fileName: string;
  mimeType: string;
  sha256: string;
  widthPx: number;
  heightPx: number;
  kind: 'raster' | 'scan' | 'vector' | 'unknown';
  targetBuildingId?: BuildingId;
  targetFloorId?: FloorId;
}

export interface ParserOutput {
  schemaVersion: '0.1.0';
  parser: { id: string; version: string };
  source: ParserSource;
  status: ParseStatus;
  // A multi-page/multi-floor file can return several drafts. A PNG returns one.
  floorDrafts: TwinFloor[];
  warnings: ParseWarning[];
}

/* --------------------------------------------------------------------------
 * Focus / selection / hover / URL / layer contract
 * -------------------------------------------------------------------------- */

export type ViewMode = 'plan' | '3d';

export type FocusSource =
  | 'search'
  | 'queue'
  | 'list'
  | 'map'
  | 'log'
  | 'analysis'
  | 'import'
  | 'direct-link'
  | 'system';

export type FocusIntent = 'inspect' | 'resolve' | 'review';

export type LayerId =
  | 'structure'
  | 'spaces'
  | 'doors'
  | 'elevators'
  | 'devices'
  | 'alarms'
  | 'labels'
  | 'events';

export interface LayerDefinition {
  id: LayerId;
  label: string;
  defaultVisible: boolean;
}

export const LAYER_CONTRACT: readonly LayerDefinition[] = [
  { id: 'structure', label: '建筑结构', defaultVisible: true },
  { id: 'spaces', label: '房间与走廊', defaultVisible: true },
  { id: 'doors', label: '门洞与梯门', defaultVisible: true },
  { id: 'elevators', label: '电梯井道', defaultVisible: true },
  { id: 'devices', label: '设备', defaultVisible: true },
  { id: 'alarms', label: '告警', defaultVisible: true },
  { id: 'labels', label: '标注', defaultVisible: true },
  { id: 'events', label: '事件', defaultVisible: false }
] as const;

export interface TwinUiState {
  buildingId?: BuildingId;
  floorId?: FloorId;
  mode: ViewMode;
  /** Camera focus target. */
  focusedId?: EntityId;
  /** Inspector target. May differ from focusedId (e.g. linked entity). */
  selectedId?: EntityId;
  /** Transient; must never be persisted in the URL. */
  hoveredId?: EntityId;
  layers: Record<LayerId, boolean>;
  timeRange?: { from?: string; to?: string; preset?: 'now' | 'today' | '7d' };
}

export interface FocusEntityCommand {
  type: 'focusEntity';
  entityId: EntityId;
  source: FocusSource;
  intent?: FocusIntent;
  /**
   * Default true. false keeps the current camera and only highlights.
   * The source still updates the inspector unless select=false.
   */
  animate?: boolean;
  select?: boolean;
}

export interface SelectEntityCommand {
  type: 'selectEntity';
  entityId?: EntityId;
  source: FocusSource;
}

export interface HoverEntityCommand {
  type: 'hoverEntity';
  entityId?: EntityId;
  source: FocusSource;
}

export interface FloorCommand {
  type: 'setFloor';
  floorId: FloorId;
  preserveSelection: boolean;
}

export interface ViewModeCommand {
  type: 'setViewMode';
  mode: ViewMode;
  animated: boolean;
}

export interface LayerCommand {
  type: 'setLayerVisibility';
  layer: LayerId;
  visible: boolean;
}

export type TwinCommand =
  | FocusEntityCommand
  | SelectEntityCommand
  | HoverEntityCommand
  | FloorCommand
  | ViewModeCommand
  | LayerCommand;

/**
 * URL freeze (same route for backward compatibility with the existing app):
 *
 *   #/monitor?building=12&floor=3F&mode=3d&focus=EL-1207&inspect=EL-1207
 *             &layers=structure,doors,elevators,devices,alarms
 *
 * - focus drives the camera; inspect drives the inspector.
 * - when inspect is absent, focus also selects.
 * - hover is never in the URL.
 * - pushState is used for explicit focus/select; replaceState for layer/mode/floor.
 * - users may share/refresh and get the same floor, focus, selection and mode.
 */
export const URL_CONTRACT = {
  route: '#/monitor',
  params: ['building', 'floor', 'mode', 'focus', 'inspect', 'layers', 'time'],
  modeValues: ['plan', '3d'],
  hoverParam: null
} as const;

export const FOCUS_SEMANTICS = {
  search: 'focus + select + inspect',
  queue: 'focus + select + inspect',
  list: 'focus + select + inspect (hover only highlights)',
  map: 'select + inspect; camera eases to the target',
  log: 'focus + select + inspect; optionally apply its time',
  analysis: 'focus + select + inspect; do not reset the active analysis filter',
  import: 'focus + select candidate; review state remains',
  directLink: 'restore focus/inspect/mode without a navigation flash'
} as const;
