import type { TwinFloor } from '@contracts';

export interface ImportCoordinateSystem {
  type: string;
  origin: string;
  width: number;
  height: number;
  format: string;
}

export interface ImportGeometrySummary {
  walls: number;
  spaces: number;
  doors: number;
  shafts: number;
  elevators: number;
  staircases: number;
  labels: number;
}

export interface ImportWorkerWarning {
  code: string;
  message: string;
  severity?: string;
  confidence?: number;
  entityId?: string;
}

export interface ImportShape {
  id: string;
  label: string;
  kind: string;
  points: number[][];
}

export interface ImportDoor {
  id: string;
  label: string;
  u: number;
  v: number;
  deviceId: string | null;
  kind?: string;
  confidence?: number;
  deviceCandidateIds?: string[];
  matchBasis?: string[];
}

export interface ImportAnalysis {
  parser: string;
  coordinateSystem: ImportCoordinateSystem;
  shapes: ImportShape[];
  points: ImportDoor[];
  previewUrl?: string;
  bindingRequired?: boolean;
  failureType?: string | null;
  failureTypes?: string[];
  warnings?: ImportWorkerWarning[];
  geometrySummary?: ImportGeometrySummary;
}

export interface ImportSample {
  id: string;
  label: string;
  hint: string;
  fileName: string;
  mimeType: string;
  url: string;
  license?: string;
}

export interface ImportSamplesPayload {
  parser: string;
  samples: ImportSample[];
}

export type ImportApprovalStatus = 'draft' | 'pending' | 'approved' | 'published';

export interface ImportDraft {
  id: string;
  buildingId: string;
  floorId: string;
  baseVersion: number;
  importId: string;
  fileName: string;
  mimeType: string;
  imageVersion: string;
  previewUrl: string | null;
  coordinateSystem: ImportCoordinateSystem;
  shapes: ImportShape[];
  doors: ImportDoor[];
  parser?: string;
  twinFloor?: TwinFloor | null;
  approvalStatus: 'draft' | 'pending' | 'approved';
  approvalId: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  savedAt: string;
  savedByRole: string;
}

export interface UploadResponse {
  importId: string;
  imageVersion: string;
  baseVersion: number;
  previewUrl: string;
  status: string;
}

/**
 * Shared response shape for both the legacy fixed-sample `/analyze` route and
 * the generic `/recognize` route.  Worker-only fields are optional so old
 * fixtures keep working.
 */
export interface AnalyzeResponse {
  status: string;
  parser: string;
  importId: string;
  imageVersion: string;
  previewUrl: string;
  analysis: ImportAnalysis;
  twinFloor?: TwinFloor | null;
  failureType?: string | null;
  failureTypes?: string[];
  warnings?: ImportWorkerWarning[];
  geometrySummary?: ImportGeometrySummary | null;
  candidateBindings?: unknown[];
  floorDraftCount?: number;
}

export interface AnalyzeErrorDetails {
  importId: string;
  imageVersion: string;
  previewUrl: string;
  coordinateSystem: ImportCoordinateSystem;
  analysis: ImportAnalysis | null;
  parser: string;
  manualEntry: boolean;
  twinFloor?: TwinFloor | null;
  failureType?: string | null;
  failureTypes?: string[];
  warnings?: ImportWorkerWarning[];
  geometrySummary?: ImportGeometrySummary | null;
}

export interface WorkerHealth {
  ok: boolean;
  url?: string;
  worker?: {
    ok?: boolean;
    parser?: string;
    version?: string;
    features?: Record<string, unknown>;
  } | null;
  error?: string;
}

export interface DraftResponse {
  draft: ImportDraft;
  publishedVersion: number;
}

export interface PublishResponse {
  ok: boolean;
  publishedVersion: number;
  published: { version: number; sourceLabel: string };
}
