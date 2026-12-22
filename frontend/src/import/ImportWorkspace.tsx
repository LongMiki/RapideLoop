import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowClockwise,
  CheckCircle,
  CircleNotch,
  Cube,
  FilePdf,
  FloppyDisk,
  MapPin,
  MapTrifold,
  PaperPlaneTilt,
  Plus,
  RocketLaunch,
  ShieldCheck,
  Trash,
  UploadSimple,
  WarningCircle
} from '@phosphor-icons/react';
import { useTwinData } from '@/data/DataProvider';
import { useTwinStore } from '@/stores/useTwinStore';
import { ApiError, apiFetch } from '@/lib/api';
import { can, roleProfile } from '@/lib/roles';
import { ImportPreview } from './ImportPreview';
import type {
  AnalyzeErrorDetails,
  AnalyzeResponse,
  DraftResponse,
  ImportAnalysis,
  ImportApprovalStatus,
  ImportCoordinateSystem,
  ImportDoor,
  ImportDraft,
  ImportSample,
  ImportSamplesPayload,
  ImportShape,
  ImportGeometrySummary,
  ImportWorkerWarning,
  PublishResponse,
  UploadResponse,
  WorkerHealth
} from './types';
import type { TwinFloor } from '@contracts';
import type { RegistryData, RegistryFloor } from '@/types';

type ImportPhase = 'idle' | 'uploading' | 'analyzing' | 'review' | 'error';

interface FileMeta {
  name: string;
  mimeType: string;
}

interface ImportError {
  code?: string;
  message: string;
}

interface ImportWarning {
  code: string;
  message: string;
}

type AnalyzePipeline = 'fixture' | 'worker';

interface ApplyAnalysisExtras {
  twinFloor?: TwinFloor | null;
  bindingRequired?: boolean;
  geometrySummary?: ImportGeometrySummary | null;
  warnings?: ImportWorkerWarning[];
  pipeline?: AnalyzePipeline;
  failureType?: string | null;
}

const FAILURE_TYPE_LABEL: Record<string, string> = {
  unsupported: '不支持',
  recognition_failed: '识别失败',
  structure_missing: '结构缺失',
  points_missing: '点位缺失',
  elevator_candidate_missing: '电梯候选缺失',
  scale_unconfirmed: '坐标/比例未确认',
  no_scale: '坐标/比例未确认'
};

const WORKER_WARNING_TEXT: Record<string, string> = {
  NO_SCALE: '未检测到可靠的比例/尺寸链；米制尺寸为演示默认值，比例未确认。',
  PARSER_FALLBACK_MANUAL: '这是自动识别草稿；墙体、房间、门和电梯候选均需人工校对。',
  LOW_RESOLUTION: '原图分辨率较低，识别置信度可能受影响。',
  ROOM_UNRESOLVED: '部分房间未解析，候选可能不完整。',
  TEXT_UNREADABLE: '部分文字或编号无法可靠识别。',
  ELEVATOR_CANDIDATE_UNCONFIRMED: '电梯候选由符号与 OCR 推断，需人工确认。',
  STAIR_CANDIDATE_UNCONFIRMED: '楼梯候选由 OCR 与几何推断，需人工确认。',
  SKEW_DETECTED: '检测到图面倾斜，已尝试校正。'
};

function workerWarningText(item: ImportWorkerWarning | undefined): string {
  if (!item) return '';
  return WORKER_WARNING_TEXT[item.code] ?? item.message;
}

function failureTypeText(code: string): string {
  const label = FAILURE_TYPE_LABEL[code];
  return label ? `${label} (${code})` : code;
}

function warningTitle(code: string): string {
  switch (code) {
    case 'POINTS_MISSING': return '点位缺失，进入人工校对';
    case 'ELEVATOR_CANDIDATE_MISSING': return '电梯候选缺失，进入人工校对';
    case 'STRUCTURE_MISSING': return '结构缺失，保留原图';
    case 'RECOGNITION_FAILED': return '结构识别失败，保留原图';
    case 'UNSUPPORTED_FILE': return '不支持的文件类型';
    case 'NEEDS_REVIEW': return '待人工确认';
    case 'SCALE_UNCONFIRMED': return '坐标/比例需确认';
    case 'NEEDS_MANUAL_BINDING': return '候选绑定待人工确认';
    default: return '识别完成，请校对';
  }
}

function summaryFromTwinFloor(floor: TwinFloor | null | undefined): ImportGeometrySummary | null {
  if (!floor) return null;
  return {
    walls: floor.walls?.length ?? 0,
    spaces: floor.spaces?.length ?? 0,
    doors: floor.doors?.length ?? 0,
    shafts: floor.shafts?.length ?? 0,
    elevators: floor.elevators?.length ?? 0,
    staircases: floor.staircases?.length ?? 0,
    labels: floor.labels?.length ?? 0
  };
}

const DOOR_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function nextDoorLabel(doors: ImportDoor[]): string {
  const used = new Set(doors.map((door) => door.label));
  for (let index = 0; index < 26; index += 1) {
    const label = `梯门 ${DOOR_LETTERS[index]}`;
    if (!used.has(label)) return label;
  }
  return `梯门 ${doors.length + 1}`;
}

function roundCoordinate(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 10_000) / 10_000;
}

function autoBindDoors(doors: ImportDoor[], devices: Array<{ id: string }>): ImportDoor[] {
  const used = new Set(doors.map((door) => door.deviceId).filter(Boolean));
  const available = devices.filter((device) => !used.has(device.id));
  let index = 0;
  return doors.map((door) => {
    if (door.deviceId) return door;
    const device = available[index];
    index += 1;
    return device ? { ...door, deviceId: device.id } : door;
  });
}

function shapeLabel(kind: string): string {
  switch (kind) {
    case 'passage': return '连廊';
    case 'hall': return '候梯厅';
    case 'room': return '房间';
    case 'lobby': return '门厅';
    case 'stairwell': return '楼梯间';
    case 'service': return '设备间';
    default: return '候选结构';
  }
}

function shapeBounds(shape: ImportShape): { minU: number; maxU: number; minV: number; maxV: number } | null {
  if (!shape.points.length) return null;
  const values = shape.points.map(([u, v]) => [Number(u), Number(v)] as const);
  return {
    minU: Math.min(...values.map(([u]) => u)),
    maxU: Math.max(...values.map(([u]) => u)),
    minV: Math.min(...values.map(([, v]) => v)),
    maxV: Math.max(...values.map(([, v]) => v))
  };
}

function workflowLabel(
  phase: ImportPhase,
  approvalStatus: ImportApprovalStatus | null,
  publishedVersion: number | null
): string {
  if (publishedVersion !== null) return `已发布 v${publishedVersion}`;
  if (approvalStatus === 'approved') return '已批准 · 可发布';
  if (approvalStatus === 'pending') return '待审批';
  if (approvalStatus === 'draft') return '草稿';
  if (phase === 'uploading') return '上传中';
  if (phase === 'analyzing') return '解析中';
  if (phase === 'review') return '待校对';
  if (phase === 'error') return '上传/解析失败';
  return '等待图档';
}

function workflowKey(
  phase: ImportPhase,
  approvalStatus: ImportApprovalStatus | null,
  publishedVersion: number | null
): string {
  if (publishedVersion !== null) return 'published';
  if (approvalStatus) return approvalStatus;
  return phase;
}

export function ImportWorkspace() {
  const data = useTwinData();
  const role = useTwinStore((state) => state.role);
  const setRole = useTwinStore((state) => state.setRole);
  const queryClient = useQueryClient();
  const [targetFloor, setTargetFloor] = useState('3F');
  const [phase, setPhase] = useState<ImportPhase>('idle');
  const [fileMeta, setFileMeta] = useState<FileMeta | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [importId, setImportId] = useState<string | null>(null);
  const [imageVersion, setImageVersion] = useState<string | null>(null);
  const [baseVersion, setBaseVersion] = useState(0);
  const [publishedVersion, setPublishedVersion] = useState<number | null>(null);
  const [coordinateSystem, setCoordinateSystem] = useState<ImportCoordinateSystem | null>(null);
  const [shapes, setShapes] = useState<ImportShape[]>([]);
  const [doors, setDoors] = useState<ImportDoor[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [approvalStatus, setApprovalStatus] = useState<ImportApprovalStatus | null>(null);
  const [draft, setDraft] = useState<ImportDraft | null>(null);
  const [markMode, setMarkMode] = useState(false);
  const [error, setError] = useState<ImportError | null>(null);
  const [warning, setWarning] = useState<ImportWarning | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ImportError | null>(null);
  const [actionPending, setActionPending] = useState(false);
  const [twinFloor, setTwinFloor] = useState<TwinFloor | null>(null);
  const [bindingRequired, setBindingRequired] = useState(false);
  const [geometrySummary, setGeometrySummary] = useState<ImportGeometrySummary | null>(null);
  const [workerWarnings, setWorkerWarnings] = useState<ImportWorkerWarning[]>([]);
  const [failureType, setFailureType] = useState<string | null>(null);
  const [pipeline, setPipeline] = useState<AnalyzePipeline>('fixture');
  const [activeParser, setActiveParser] = useState<string | null>(null);
  const runRef = useRef(0);
  const objectUrlRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const registryQuery = useQuery({
    queryKey: ['rapideloop', 'import-registry', role],
    queryFn: () => apiFetch<RegistryData>('/api/maps/registry', { role }),
    staleTime: 5_000,
    retry: 1
  });
  const samplesQuery = useQuery({
    queryKey: ['rapideloop', 'import-samples'],
    queryFn: () => apiFetch<ImportSamplesPayload>('/api/maps/samples', { role }),
    staleTime: 60_000,
    retry: 1
  });
  const workerHealthQuery = useQuery({
    queryKey: ['rapideloop', 'worker-health'],
    queryFn: () => apiFetch<WorkerHealth>('/api/maps/worker/health', { role }),
    staleTime: 15_000,
    retry: 0
  });
  const workerSamplesQuery = useQuery({
    queryKey: ['rapideloop', 'worker-samples'],
    queryFn: () => apiFetch<ImportSamplesPayload>('/api/maps/worker/samples', { role }),
    staleTime: 60_000,
    retry: 1
  });

  const canImport = can(role, 'upload') && can(role, 'analyze');
  const canEditDraft = can(role, 'editDraft');
  const canSubmitApproval = can(role, 'submitApproval');
  const canApprove = can(role, 'approve');
  const canPublish = can(role, 'publish');
  const profile = roleProfile(role);

  const registryBuilding = (registryQuery.data?.buildings ?? data.registry.buildings)
    .find((building) => building.id === '12') ?? (registryQuery.data?.buildings ?? data.registry.buildings)[0];
  const registryFloors = registryBuilding?.floors ?? [];
  const registryFloor = registryFloors.find((floor) => floor.id === targetFloor) as RegistryFloor | undefined;
  const existingDraft = (registryFloor?.draft as ImportDraft | null) ?? null;
  const currentPublishedVersion = registryFloor?.publishedVersion ?? 0;

  const floorDevices = useMemo(
    () => data.devices
      .filter((device) => String(device.floor) === targetFloor)
      .sort((a, b) => a.id.localeCompare(b.id)),
    [data.devices, targetFloor]
  );

  const busy = phase === 'uploading' || phase === 'analyzing';
  const locked = approvalStatus === 'pending' || approvalStatus === 'approved' || publishedVersion !== null;
  const editable = phase === 'review' && !locked && canEditDraft;
  const selectedShape = shapes.find((shape) => shape.id === selectedId) ?? null;
  const selectedDoor = doors.find((door) => door.id === selectedId) ?? null;
  const candidateOrder = new Map((selectedDoor?.deviceCandidateIds ?? []).map((id, index) => [id, index]));
  const orderedDoorDevices = [...floorDevices].sort((a, b) => {
    const left = candidateOrder.get(a.id) ?? 99;
    const right = candidateOrder.get(b.id) ?? 99;
    return left - right || a.id.localeCompare(b.id);
  });
  const overlayAspect = coordinateSystem ? `${coordinateSystem.width} / ${coordinateSystem.height}` : '16 / 9';
  const hasAnalysis = shapes.length > 0 || doors.length > 0;
  const currentStatus = workflowLabel(phase, approvalStatus, publishedVersion);

  const clearObjectUrl = () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  };

  const resetImport = () => {
    runRef.current += 1;
    clearObjectUrl();
    setPhase('idle');
    setFileMeta(null);
    setPreviewUrl(null);
    setImportId(null);
    setImageVersion(null);
    setBaseVersion(0);
    setPublishedVersion(null);
    setCoordinateSystem(null);
    setShapes([]);
    setDoors([]);
    setSelectedId(null);
    setApprovalStatus(null);
    setDraft(null);
    setMarkMode(false);
    setError(null);
    setWarning(null);
    setNotice(null);
    setActionError(null);
    setActionPending(false);
    setTwinFloor(null);
    setBindingRequired(false);
    setGeometrySummary(null);
    setWorkerWarnings([]);
    setFailureType(null);
    setPipeline('fixture');
    setActiveParser(null);
  };

  useEffect(() => {
    resetImport();
    // resetImport is intentionally tied to the floor selector only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetFloor]);

  useEffect(() => () => clearObjectUrl(), []);

  const beginNewFile = (meta: FileMeta, preview: string | null, objectUrl: string | null = null, nextPipeline: AnalyzePipeline = 'fixture') => {
    runRef.current += 1;
    if (objectUrlRef.current && objectUrlRef.current !== objectUrl) {
      URL.revokeObjectURL(objectUrlRef.current);
    }
    objectUrlRef.current = objectUrl;
    setPhase('uploading');
    setFileMeta(meta);
    setPreviewUrl(preview);
    setImportId(null);
    setImageVersion(null);
    setBaseVersion(0);
    setPublishedVersion(null);
    setCoordinateSystem(null);
    setShapes([]);
    setDoors([]);
    setSelectedId(null);
    setApprovalStatus(null);
    setDraft(null);
    setMarkMode(false);
    setError(null);
    setWarning(null);
    setNotice(null);
    setActionError(null);
    setActionPending(false);
    setTwinFloor(null);
    setBindingRequired(false);
    setGeometrySummary(null);
    setWorkerWarnings([]);
    setFailureType(null);
    setActiveParser(nextPipeline === 'worker' ? 'rl-floorplan-worker' : (samplesQuery.data?.parser ?? null));
    setPipeline(nextPipeline);
    return runRef.current;
  };

  const applyAnalysis = (
    analysis: ImportAnalysis,
    nextPreviewUrl: string | null,
    nextWarning: ImportWarning | null,
    startMarking: boolean,
    extras: ApplyAnalysisExtras = {}
  ) => {
    const requiresConfirmation = extras.bindingRequired ?? Boolean(analysis.bindingRequired);
    const nextShapes: ImportShape[] = analysis.shapes.map((shape) => ({
      ...shape,
      points: shape.points.map((point) => [Number(point[0]), Number(point[1])])
    }));
    const rawDoors = analysis.points.map((point) => ({
      id: point.id,
      label: point.label,
      u: Number(point.u),
      v: Number(point.v),
      deviceId: point.deviceId,
      kind: point.kind,
      confidence: point.confidence,
      deviceCandidateIds: point.deviceCandidateIds,
      matchBasis: point.matchBasis
    }));
    const nextDoors = requiresConfirmation ? rawDoors : autoBindDoors(rawDoors, floorDevices);
    const nextSummary = extras.geometrySummary ?? analysis.geometrySummary ?? summaryFromTwinFloor(extras.twinFloor ?? null);
    setShapes(nextShapes);
    setDoors(nextDoors);
    setCoordinateSystem(analysis.coordinateSystem);
    setTwinFloor(extras.twinFloor ?? null);
    setBindingRequired(requiresConfirmation);
    setGeometrySummary(nextSummary);
    setWorkerWarnings(extras.warnings ?? analysis.warnings ?? []);
    setFailureType(extras.failureType ?? analysis.failureType ?? null);
    setPipeline(extras.pipeline ?? (requiresConfirmation ? 'worker' : 'fixture'));
    setActiveParser(analysis.parser);
    if (nextPreviewUrl) setPreviewUrl(nextPreviewUrl);
    setPhase('review');
    setApprovalStatus(null);
    setPublishedVersion(null);
    setDraft(null);
    setWarning(nextWarning);
    setError(null);
    setMarkMode(startMarking);
    setSelectedId(nextDoors[0]?.id ?? nextShapes[0]?.id ?? null);
    if (nextWarning) {
      setNotice(null);
    } else {
      const counts = nextSummary
        ? `${nextSummary.walls} 墙段、${nextSummary.spaces} 个空间、${nextSummary.doors} 个梯门候选`
        : `${nextShapes.length} 个结构、${nextDoors.length} 个梯门`;
      setNotice(`识别到 ${counts}${requiresConfirmation ? '；设备绑定需人工确认。' : '。'}`);
    }
  };

  const uploadFile = async (run: number, blob: Blob, name: string, mimeType: string, nextPipeline: AnalyzePipeline) => {
    try {
      const upload = await apiFetch<UploadResponse>(`/api/maps/12/${targetFloor}/imports`, {
        role,
        method: 'POST',
        body: blob,
        headers: {
          'Content-Type': mimeType,
          'X-File-Name': encodeURIComponent(name),
          'Idempotency-Key': crypto.randomUUID(),
          ...(nextPipeline === 'worker' ? { 'X-Parser-Pipeline': 'worker' } : {})
        }
      });
      if (run !== runRef.current) return;
      setImportId(upload.importId);
      setImageVersion(upload.imageVersion);
      setBaseVersion(upload.baseVersion);
      if (upload.previewUrl) setPreviewUrl(upload.previewUrl);
      setPipeline(nextPipeline);
      setPhase('analyzing');

      if (nextPipeline === 'worker') {
        try {
          const result = await apiFetch<AnalyzeResponse>(`/api/maps/imports/${upload.importId}/recognize`, {
            role,
            method: 'POST',
            body: {}
          });
          if (run !== runRef.current) return;
          setImportId(result.importId);
          setImageVersion(result.imageVersion);
          setPreviewUrl(result.previewUrl);
          const warningCode = result.status === 'needs_review'
            ? (result.failureType || 'NEEDS_REVIEW').toUpperCase()
            : (result.failureType
              ? result.failureType.toUpperCase()
              : (result.failureTypes?.includes('scale_unconfirmed') ? 'SCALE_UNCONFIRMED' : null));
          const firstWarning = workerWarningText(result.warnings?.[0]);
          const nextWarning: ImportWarning | null = warningCode
            ? { code: warningCode, message: firstWarning || '识别完成，但存在需要人工确认的候选或坐标。' }
            : null;
          const failureCodes = new Set(['POINTS_MISSING', 'ELEVATOR_CANDIDATE_MISSING', 'STRUCTURE_MISSING', 'RECOGNITION_FAILED']);
          const shouldMark = (result.analysis?.points?.length ?? 0) === 0
            || failureCodes.has(String(result.failureType ?? '').toUpperCase());
          applyAnalysis(result.analysis, result.previewUrl, nextWarning, shouldMark, {
            twinFloor: result.twinFloor ?? null,
            bindingRequired: true,
            geometrySummary: result.geometrySummary ?? null,
            warnings: result.warnings ?? [],
            pipeline: 'worker',
            failureType: result.failureType ?? null
          });
        } catch (failure) {
          if (run !== runRef.current) return;
          const manualCodes = new Set([
            'POINTS_MISSING',
            'ELEVATOR_CANDIDATE_MISSING',
            'STRUCTURE_MISSING',
            'RECOGNITION_FAILED'
          ]);
          if (failure instanceof ApiError && manualCodes.has(failure.code)) {
            const details = failure.details as unknown as AnalyzeErrorDetails;
            if (details.analysis) {
              applyAnalysis(
                details.analysis,
                details.previewUrl,
                { code: failure.code, message: failure.message },
                true,
                {
                  twinFloor: details.twinFloor ?? null,
                  bindingRequired: true,
                  geometrySummary: details.geometrySummary ?? null,
                  warnings: details.warnings ?? [],
                  pipeline: 'worker',
                  failureType: details.failureType ?? failure.code.toLowerCase()
                }
              );
              return;
            }
            setCoordinateSystem(details.coordinateSystem);
            setShapes([]);
            setDoors([]);
            setSelectedId(null);
            setPreviewUrl(details.previewUrl);
            setPhase('review');
            setWarning({ code: failure.code, message: failure.message });
            setNotice(null);
            setError(null);
            setMarkMode(true);
            setTwinFloor(details.twinFloor ?? null);
            setBindingRequired(true);
            setGeometrySummary(details.geometrySummary ?? summaryFromTwinFloor(details.twinFloor));
            setWorkerWarnings(details.warnings ?? []);
            setFailureType(details.failureType ?? failure.code.toLowerCase());
            setPipeline('worker');
            setActiveParser(details.parser ?? null);
            return;
          }
          throw failure;
        }
      } else {
        try {
          const result = await apiFetch<AnalyzeResponse>(`/api/maps/imports/${upload.importId}/analyze`, {
            role,
            method: 'POST',
            body: {}
          });
          if (run !== runRef.current) return;
          setImportId(result.importId);
          setImageVersion(result.imageVersion);
          setPreviewUrl(result.previewUrl);
          applyAnalysis(result.analysis, result.previewUrl, null, false);
        } catch (failure) {
          if (run !== runRef.current) return;
          if (failure instanceof ApiError && failure.code === 'POINTS_MISSING') {
            const details = failure.details as unknown as AnalyzeErrorDetails;
            if (details.analysis) {
              applyAnalysis(
                details.analysis,
                details.previewUrl,
                { code: 'POINTS_MISSING', message: failure.message },
                true
              );
              return;
            }
          }
          if (failure instanceof ApiError && failure.code === 'RECOGNITION_FAILED') {
            const details = failure.details as unknown as AnalyzeErrorDetails;
            setCoordinateSystem(details.coordinateSystem);
            setShapes([]);
            setDoors([]);
            setSelectedId(null);
            setPreviewUrl(details.previewUrl);
            setPhase('review');
            setWarning({ code: 'RECOGNITION_FAILED', message: failure.message });
            setNotice(null);
            setError(null);
            setMarkMode(true);
            return;
          }
          throw failure;
        }
      }
    } catch (failure) {
      if (run !== runRef.current) return;
      const apiError = failure instanceof ApiError ? failure : new ApiError('图档上传或分析失败。', 0, 'IMPORT_FAILED');
      setPhase('error');
      setError({ code: apiError.code, message: apiError.message });
      setNotice(null);
      if (nextPipeline === 'worker' && !mimeType.startsWith('image/')) setPreviewUrl(null);
    }
  };

  const startSample = async (sample: ImportSample) => {
    if (!canImport) {
      setError({ code: 'FORBIDDEN', message: `当前身份（${profile.label}）不能上传或分析图档。` });
      return;
    }
    const preview = sample.mimeType.startsWith('image/') ? sample.url : null;
    const run = beginNewFile({ name: sample.fileName, mimeType: sample.mimeType }, preview, null, 'fixture');
    try {
      const response = await fetch(sample.url, { cache: 'no-store' });
      if (!response.ok) throw new Error(`样例图档读取失败（${response.status}）`);
      const blob = await response.blob();
      if (run !== runRef.current) return;
      await uploadFile(run, blob, sample.fileName, sample.mimeType, 'fixture');
    } catch (failure) {
      if (run !== runRef.current) return;
      setPhase('error');
      setError({ message: failure instanceof Error ? failure.message : '样例读取失败。' });
    }
  };

  const startRecognizerSample = async (sample: ImportSample) => {
    if (!canImport) {
      setError({ code: 'FORBIDDEN', message: `当前身份（${profile.label}）不能上传或分析图档。` });
      return;
    }
    const preview = sample.mimeType.startsWith('image/') ? sample.url : null;
    const run = beginNewFile({ name: sample.fileName, mimeType: sample.mimeType }, preview, null, 'worker');
    try {
      const response = await fetch(sample.url, { cache: 'no-store' });
      if (!response.ok) throw new Error(`真实样例读取失败（${response.status}）`);
      const blob = await response.blob();
      if (run !== runRef.current) return;
      await uploadFile(run, blob, sample.fileName, sample.mimeType, 'worker');
    } catch (failure) {
      if (run !== runRef.current) return;
      setPhase('error');
      setError({ message: failure instanceof Error ? failure.message : '真实样例读取失败。' });
    }
  };

  const startLocalFile = async (file: File) => {
    if (!canImport) {
      setError({ code: 'FORBIDDEN', message: `当前身份（${profile.label}）不能上传或分析图档。` });
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError({ code: 'FILE_TOO_LARGE', message: '图档超过 20 MB，请压缩后重试。' });
      return;
    }
    const objectUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
    const run = beginNewFile(
      { name: file.name, mimeType: file.type || 'application/octet-stream' },
      objectUrl,
      objectUrl,
      'worker'
    );
    await uploadFile(run, file, file.name, file.type || 'application/octet-stream', 'worker');
  };

  const reloadRegistry = () => {
    void queryClient.invalidateQueries({ queryKey: ['rapideloop', 'import-registry', role] });
    // The main map consumes the published worker floor geometry from its own
    // registry query; invalidate it so a newly published 3F appears immediately.
    void queryClient.invalidateQueries({ queryKey: ['rapideloop', 'map-registry'] });
  };

  const loadDraft = (source: ImportDraft) => {
    runRef.current += 1;
    clearObjectUrl();
    setPhase('review');
    setFileMeta({ name: source.fileName, mimeType: source.mimeType });
    setPreviewUrl(source.previewUrl);
    setImportId(source.importId);
    setImageVersion(source.imageVersion);
    setBaseVersion(source.baseVersion);
    setPublishedVersion(null);
    setCoordinateSystem(source.coordinateSystem);
    setShapes(source.shapes);
    setDoors(source.doors);
    setApprovalStatus(source.approvalStatus);
    setDraft(source);
    setMarkMode(false);
    setSelectedId(source.doors[0]?.id ?? source.shapes[0]?.id ?? null);
    setTwinFloor(source.twinFloor ?? null);
    setBindingRequired(Boolean(source.twinFloor));
    setGeometrySummary(summaryFromTwinFloor(source.twinFloor));
    setWorkerWarnings([]);
    setFailureType(null);
    setPipeline(source.twinFloor ? 'worker' : 'fixture');
    setActiveParser(source.parser ?? null);
    setError(null);
    setWarning(null);
    setNotice(`已载入草稿（${workflowLabel('review', source.approvalStatus, null)}）。`);
    setActionError(null);
  };

  const addDoorAt = (u: number, v: number) => {
    if (!editable || !coordinateSystem) return;
    const id = `door-manual-${Date.now().toString(36)}-${doors.length}`;
    const door: ImportDoor = {
      id,
      label: nextDoorLabel(doors),
      u: roundCoordinate(u),
      v: roundCoordinate(v),
      deviceId: null
    };
    setDoors(bindingRequired ? [...doors, door] : autoBindDoors([...doors, door], floorDevices));
    setSelectedId(id);
    setMarkMode(false);
    setWarning((current) => current?.code === 'POINTS_MISSING' ? null : current);
    setNotice('已新增梯门点位，请核对设备绑定。');
    setActionError(null);
  };

  const deleteSelectedDoor = () => {
    if (!selectedDoor || !editable) return;
    const next = doors.filter((door) => door.id !== selectedDoor.id);
    setDoors(next);
    setSelectedId(next[0]?.id ?? shapes[0]?.id ?? null);
    setNotice('已移除梯门点位。');
    setActionError(null);
  };

  const saveDraft = async () => {
    if (!canEditDraft || !importId || !coordinateSystem) return;
    if (!doors.length || doors.some((door) => !door.deviceId)) {
      setActionError({
        code: doors.length ? 'BINDING_MISSING' : 'POINTS_MISSING',
        message: doors.length ? '仍有梯门未绑定同层设备。' : '至少需要一个梯门点位才能保存草稿。'
      });
      return;
    }
    setActionPending(true);
    setActionError(null);
    setNotice(null);
    try {
      const result = await apiFetch<DraftResponse>(`/api/maps/12/${targetFloor}/draft`, {
        role,
        method: 'PUT',
        body: {
          baseVersion,
          importId,
          imageVersion,
          coordinateSystem,
          shapes,
          doors,
          twinFloor
        }
      });
      setDraft(result.draft);
      setApprovalStatus(result.draft.approvalStatus);
      setNotice('草稿已保存，等待提交审批。');
      reloadRegistry();
    } catch (failure) {
      const apiError = failure instanceof ApiError ? failure : new ApiError('保存草稿失败。', 0, 'DRAFT_FAILED');
      setActionError({ code: apiError.code, message: apiError.message });
    } finally {
      setActionPending(false);
    }
  };

  const submitDraft = async () => {
    if (!canSubmitApproval) return;
    setActionPending(true);
    setActionError(null);
    setNotice(null);
    try {
      const result = await apiFetch<DraftResponse>(`/api/maps/12/${targetFloor}/draft/submit`, {
        role,
        method: 'POST',
        body: {}
      });
      setDraft(result.draft);
      setApprovalStatus(result.draft.approvalStatus);
      setNotice('草稿已提交审批。');
      reloadRegistry();
    } catch (failure) {
      const apiError = failure instanceof ApiError ? failure : new ApiError('提交审批失败。', 0, 'SUBMIT_FAILED');
      setActionError({ code: apiError.code, message: apiError.message });
    } finally {
      setActionPending(false);
    }
  };

  const approveDraft = async () => {
    if (!canApprove) return;
    setActionPending(true);
    setActionError(null);
    setNotice(null);
    try {
      const result = await apiFetch<DraftResponse>(`/api/maps/12/${targetFloor}/draft/approve`, {
        role,
        method: 'POST',
        body: {}
      });
      setDraft(result.draft);
      setApprovalStatus(result.draft.approvalStatus);
      setNotice('地图管理员已审批通过，可以发布。');
      reloadRegistry();
    } catch (failure) {
      const apiError = failure instanceof ApiError ? failure : new ApiError('审批失败。', 0, 'APPROVE_FAILED');
      setActionError({ code: apiError.code, message: apiError.message });
    } finally {
      setActionPending(false);
    }
  };

  const publishDraft = async () => {
    if (!canPublish) return;
    setActionPending(true);
    setActionError(null);
    setNotice(null);
    try {
      const result = await apiFetch<PublishResponse>(`/api/maps/12/${targetFloor}/publish`, {
        role,
        method: 'POST',
        body: { baseVersion },
        headers: { 'Idempotency-Key': crypto.randomUUID() }
      });
      setPublishedVersion(result.publishedVersion);
      setApprovalStatus(null);
      setDraft(null);
      setNotice(null);
      reloadRegistry();
    } catch (failure) {
      const apiError = failure instanceof ApiError ? failure : new ApiError('发布失败。', 0, 'PUBLISH_FAILED');
      setActionError({ code: apiError.code, message: apiError.message });
    } finally {
      setActionPending(false);
    }
  };

  const reloadPage = () => {
    void registryQuery.refetch();
    void samplesQuery.refetch();
    void workerHealthQuery.refetch();
    void workerSamplesQuery.refetch();
  };

  const samples = samplesQuery.data?.samples ?? [];
  const workerSamples = workerSamplesQuery.data?.samples ?? [];
  const queryFailed = registryQuery.isError || samplesQuery.isError;
  const workerOnline = workerHealthQuery.data?.ok === true;

  return (
    <section
      className="import-workspace"
      data-import-phase={phase}
      data-workflow={workflowKey(phase, approvalStatus, publishedVersion)}
      data-analysis-pipeline={pipeline}
      data-binding-required={bindingRequired ? 'true' : 'false'}
      data-worker-online={workerOnline ? 'true' : 'false'}
      aria-label="地图导入工作区"
    >
      <header className="import-toolbar">
        <div className="import-target">
          <span className="import-target__label"><MapTrifold size={14} /> 目标</span>
          <div className="import-floor-switch" role="group" aria-label="导入目标楼层">
            {(registryFloors.length ? registryFloors : [{ id: '3F', name: '3F', publishedVersion: 0 } as RegistryFloor]).map((floor) => (
              <button
                key={floor.id}
                type="button"
                className={targetFloor === floor.id ? 'is-active' : ''}
                onClick={() => setTargetFloor(floor.id)}
                aria-pressed={targetFloor === floor.id}
              >
                {floor.id}
              </button>
            ))}
          </div>
          <span className="import-target__meta">
            12 号楼 · 当前发布 v{currentPublishedVersion}
            {busy ? ' · 处理中' : ''}
          </span>
        </div>
        <div className="import-samples" role="group" aria-label="固定样例与通用识别">
          <span
            className={`import-worker-state${workerOnline ? ' is-online' : ' is-offline'}`}
            title={workerOnline ? '通用 PNG/扫描件识别 worker 在线' : '通用识别 worker 离线；固定回归样例仍可读取'}
          >
            <i /> 通用识别 {workerOnline ? '在线' : workerHealthQuery.isPending ? '检查中' : '离线'}
          </span>
          {samplesQuery.isPending && <span className="import-samples__loading"><CircleNotch size={14} className="spin" /> 读取样例…</span>}
          {samplesQuery.isError && (
            <button type="button" className="panel-action panel-action--small" onClick={() => void samplesQuery.refetch()}>
              重新读取样例
            </button>
          )}
          <select
            className="import-regression-select"
            aria-label="固定回归样例（固定解析器）"
            value=""
            disabled={!canImport || busy || !samples.length}
            title={samplesQuery.data?.parser ? `固定回归样例 · ${samplesQuery.data.parser}` : '固定回归样例'}
            onChange={(event) => {
              const sample = samples.find((item) => item.id === event.target.value);
              if (sample) void startSample(sample);
            }}
          >
            <option value="">回归样例…</option>
            {samples.map((sample) => (
              <option key={sample.id} value={sample.id} title={sample.hint}>{sample.label}</option>
            ))}
          </select>
          <select
            className="import-real-sample-select"
            aria-label="真实图档样例（走通用识别 worker）"
            value=""
            disabled={!canImport || busy || !workerOnline || !workerSamples.length}
            title={workerSamples.map((sample) => `${sample.label}：${sample.hint}`).join('\n') || '真实图档样例（走通用识别 worker）'}
            onChange={(event) => {
              const sample = workerSamples.find((item) => item.id === event.target.value);
              if (sample) void startRecognizerSample(sample);
            }}
          >
            <option value="">真实图档…</option>
            {workerSamples.map((sample) => (
              <option key={sample.id} value={sample.id}>{sample.label}</option>
            ))}
          </select>
          <label className={`import-file-button${!canImport || busy ? ' is-disabled' : ''}`}>
            <UploadSimple size={14} /> 上传图档
            <input
              ref={fileInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff,.pdf,.svg,.dxf,.ifc,image/*,application/pdf,application/dxf,application/x-step"
              disabled={!canImport || busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.currentTarget.value = '';
                if (file) void startLocalFile(file);
              }}
            />
          </label>
        </div>
      </header>

      {queryFailed && (
        <div className="import-inline-alert is-error" role="alert">
          <WarningCircle size={15} />
          <span>
            {registryQuery.isError ? '地图注册表读取失败' : '固定样例读取失败'}
            {' · '}
            {registryQuery.error instanceof Error ? registryQuery.error.message : samplesQuery.error instanceof Error ? samplesQuery.error.message : '请检查本地地图服务。'}
          </span>
          <button type="button" className="panel-action panel-action--small" onClick={reloadPage}>重试</button>
        </div>
      )}
      {workerHealthQuery.data?.ok === false && (
        <div className="import-inline-alert is-warning" role="status">
          <WarningCircle size={15} />
          <span>
            通用识别 worker 未就绪；本地 PNG/扫描件/PDF/SVG 需要 worker。固定回归样例仍可读取。
            {' '}
            <code>{workerHealthQuery.data.error || 'http://127.0.0.1:8790'}</code>
          </span>
          <button type="button" className="panel-action panel-action--small" onClick={() => void workerHealthQuery.refetch()}>重新检测</button>
        </div>
      )}
      {!canImport && (
        <div className="import-inline-alert is-permission" role="status">
          <ShieldCheck size={15} />
          <span>当前身份（{profile.label}）只能查看已发布图档，不能上传或分析。</span>
          <button type="button" className="panel-action panel-action--small" onClick={() => setRole('duty')}>切换为值班调度</button>
        </div>
      )}

      <div className="import-grid">
        <section className="import-source-panel">
          <header className="import-pane-header">
            <div>
              <h2>{fileMeta ? fileMeta.name : '选择一张楼层图'}</h2>
            </div>
            <span className="import-count">
              {geometrySummary
                ? `${geometrySummary.walls} 墙段 · ${geometrySummary.spaces} 空间 · ${geometrySummary.doors} 梯门`
                : `${shapes.length} 结构 · ${doors.length} 梯门`}
            </span>
          </header>

          {existingDraft && phase === 'idle' && (
            <div className="import-draft-banner">
              <div>
                <strong>检测到已保存草稿</strong>
                <span>{workflowLabel('review', existingDraft.approvalStatus, null)} · 保存于 {new Date(existingDraft.savedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              <button type="button" className="panel-action panel-action--small" onClick={() => loadDraft(existingDraft)}>
                载入草稿
              </button>
            </div>
          )}

          <div className="import-image-frame" style={{ aspectRatio: overlayAspect }}>
            {previewUrl ? (
              <img src={previewUrl} alt={fileMeta ? `${fileMeta.name} 原图` : '楼层原图'} draggable={false} />
            ) : (
              <div className="import-image-placeholder">
                {fileMeta?.mimeType === 'application/pdf' ? <FilePdf size={38} /> : <MapTrifold size={38} />}
                <strong>{fileMeta ? fileMeta.name : '原图预览'}</strong>
                <span>{fileMeta ? '上传解析后显示可校对原图' : '选择固定样例或上传本地 PNG/PDF'}</span>
              </div>
            )}
            {previewUrl && coordinateSystem && (shapes.length > 0 || doors.length > 0) && (
              <svg
                className={`import-overlay${markMode ? ' is-marking' : ''}`}
                viewBox={`0 0 ${coordinateSystem.width} ${coordinateSystem.height}`}
                aria-label="候选结构覆盖层"
              >
                {shapes.map((shape) => {
                  const selected = selectedId === shape.id;
                  const points = shape.points.map(([u, v]) => `${u * coordinateSystem.width},${v * coordinateSystem.height}`).join(' ');
                  const bounds = shapeBounds(shape);
                  return (
                    <g key={shape.id} className={`import-overlay__shape${selected ? ' is-selected' : ''}`}>
                      <polygon
                        points={points}
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedId(shape.id);
                        }}
                      />
                      {bounds && (
                        <text
                          x={((bounds.minU + bounds.maxU) / 2) * coordinateSystem.width}
                          y={((bounds.minV + bounds.maxV) / 2) * coordinateSystem.height}
                        >
                          {shape.label}
                        </text>
                      )}
                    </g>
                  );
                })}
                {doors.map((door) => (
                  <g
                    key={door.id}
                    className={`import-overlay__door${selectedId === door.id ? ' is-selected' : ''}`}
                    transform={`translate(${door.u * coordinateSystem.width} ${door.v * coordinateSystem.height})`}
                    onClick={(event) => {
                      event.stopPropagation();
                      setSelectedId(door.id);
                    }}
                  >
                    <circle r="13" />
                    <circle r="5" />
                    <text x="18" y="4">{door.label}</text>
                  </g>
                ))}
              </svg>
            )}
            {markMode && editable && coordinateSystem && previewUrl && (
              <div
                className="import-mark-layer"
                role="application"
                aria-label="点击原图添加梯门"
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  const u = (event.clientX - rect.left) / rect.width;
                  const v = (event.clientY - rect.top) / rect.height;
                  addDoorAt(u, v);
                }}
              >
                <span><Plus size={14} /> 点击原图添加梯门</span>
              </div>
            )}
            {busy && (
              <div className="import-image-busy" role="status">
                <CircleNotch size={22} className="spin" />
                <strong>{phase === 'uploading' ? '正在上传图档…' : '正在分析结构与梯门…'}</strong>
              </div>
            )}
          </div>

          {error && (
            <div className="import-inline-alert is-error" role="alert">
              <WarningCircle size={15} />
              <div>
                <strong>{error.code === 'UNSUPPORTED_FILE' ? '不支持的文件类型' : '图档处理失败'}</strong>
                <p>{error.message}</p>
                {error.code && <code>{error.code}</code>}
              </div>
            </div>
          )}
          {warning && (
            <div className="import-inline-alert is-warning" role="status">
              <WarningCircle size={15} />
              <div>
                <strong>{warningTitle(warning.code)}</strong>
                <p>{warning.message}</p>
              </div>
            </div>
          )}
          {twinFloor?.alignment?.status === 'needs_confirmation' && (
            <div className="import-inline-alert is-warning" role="status" data-alignment="needs_confirmation">
              <WarningCircle size={15} />
              <div>
                <strong>坐标需确认</strong>
                <p>{twinFloor.alignment.note || '没有与 1F/2F 共享的公共核、轴网或井道参照，发布前需人工确认。'}</p>
              </div>
            </div>
          )}

          <div className="import-candidates">
            <div className="import-candidates__head">
              <span>候选实体</span>
              {editable && (
                <button
                  type="button"
                  className={`panel-action panel-action--small${markMode ? ' is-active' : ''}`}
                  onClick={() => setMarkMode((value) => !value)}
                  aria-pressed={markMode}
                  disabled={!coordinateSystem}
                >
                  <Plus size={12} /> {markMode ? '结束标记' : '标记梯门'}
                </button>
              )}
            </div>
            <div className="import-candidate-list">
              {shapes.map((shape) => (
                <button
                  key={shape.id}
                  type="button"
                  className={`import-candidate${selectedId === shape.id ? ' is-active' : ''}`}
                  onClick={() => setSelectedId(shape.id)}
                >
                  <span className="import-candidate__icon import-candidate__icon--shape"><MapTrifold size={15} /></span>
                  <span className="import-candidate__body">
                    <strong>{shape.label}</strong>
                    <em>{shapeLabel(shape.kind)} · {shape.points.length} 个顶点</em>
                  </span>
                </button>
              ))}
              {doors.map((door) => {
                const device = door.deviceId ? data.deviceById.get(door.deviceId) : null;
                return (
                  <button
                    key={door.id}
                    type="button"
                    className={`import-candidate${selectedId === door.id ? ' is-active' : ''}${door.deviceId ? '' : ' is-unbound'}`}
                    onClick={() => setSelectedId(door.id)}
                  >
                    <span className="import-candidate__icon import-candidate__icon--door"><MapPin size={15} /></span>
                    <span className="import-candidate__body">
                      <strong>{door.label}</strong>
                      <em>{device ? `${device.id} · ${device.label}` : '未绑定设备'}</em>
                    </span>
                  </button>
                );
              })}
              {!shapes.length && !doors.length && (
                <div className="panel-empty">
                  {phase === 'idle' ? '上传并解析图档后，候选实体显示在这里' : '当前图档没有可展示的候选实体'}
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="import-preview-panel">
          <header className="import-pane-header">
            <div>
              <h2>{selectedShape ? selectedShape.label : selectedDoor ? selectedDoor.label : '候选结构立体预览'}</h2>
            </div>
            <span className="import-preview-mode"><Cube size={14} /> 局部坐标</span>
          </header>
          <div className="import-preview-stage">
            {coordinateSystem && hasAnalysis ? (
              <ImportPreview
                shapes={shapes}
                doors={doors}
                selectedId={selectedId}
                coordinateSystem={coordinateSystem}
                twinFloor={twinFloor}
              />
            ) : (
              <div className="import-preview-empty">
                <Cube size={40} />
                <strong>等待候选几何</strong>
                <p>选择样例并完成解析后，在这里查看结构与梯门的立体预览。</p>
              </div>
            )}
          </div>
          <footer className="import-preview-footer">
            <span>原图坐标 {coordinateSystem ? `${coordinateSystem.width} × ${coordinateSystem.height}` : '—'} · 归一化 u/v</span>
            <span>
              {geometrySummary
                ? `${geometrySummary.walls} 墙 · ${geometrySummary.spaces} 空间 · ${geometrySummary.elevators} 电梯 · ${geometrySummary.staircases} 楼梯`
                : `${shapes.length} 结构 · ${doors.length} 梯门`}
            </span>
          </footer>
        </section>

        <aside className="import-inspector" aria-label="导入检查器">
          <header className="import-inspector__header">
            <div>
              <h2>{selectedShape ? '候选结构' : selectedDoor ? '梯门与设备绑定' : '导入概览'}</h2>
            </div>
            <span className={`import-status-chip workflow-${workflowKey(phase, approvalStatus, publishedVersion)}`}>{currentStatus}</span>
          </header>
          <div className="import-inspector__scroll">
            {selectedShape && (
              <div className="import-candidate-detail">
                <h3>{selectedShape.label}</h3>
                <div className="status-row">
                  <span className="status-pill neutral">{shapeLabel(selectedShape.kind)}</span>
                  <span className="status-pill neutral">原图候选</span>
                </div>
                <div className="detail-list">
                  <div><span>结构编号</span><strong><code>{selectedShape.id}</code></strong></div>
                  <div><span>顶点数</span><strong>{selectedShape.points.length}</strong></div>
                  <div>
                    <span>归一化范围</span>
                    <strong>
                      {shapeBounds(selectedShape)
                        ? `${shapeBounds(selectedShape)!.minU.toFixed(2)}–${shapeBounds(selectedShape)!.maxU.toFixed(2)} / ${shapeBounds(selectedShape)!.minV.toFixed(2)}–${shapeBounds(selectedShape)!.maxV.toFixed(2)}`
                        : '—'}
                    </strong>
                  </div>
                </div>
                <p className="import-inspector__hint">结构来自当前图档解析候选；点击原图或左侧候选可切换检查对象。</p>
              </div>
            )}
            {selectedDoor && (
              <div className="import-candidate-detail">
                <h3>{selectedDoor.label}</h3>
                <div className="status-row">
                  <span className="status-pill neutral">梯门点位</span>
                  <span className={`status-pill ${selectedDoor.deviceId ? 'online' : 'warn'}`}>{selectedDoor.deviceId ? '已绑定' : '待绑定'}</span>
                </div>
                <div className="detail-list">
                  <div><span>门区编号</span><strong><code>{selectedDoor.id}</code></strong></div>
                  <div><span>归一化坐标</span><strong>{selectedDoor.u.toFixed(4)}, {selectedDoor.v.toFixed(4)}</strong></div>
                  <div>
                    <span>原图像素</span>
                    <strong>
                      {coordinateSystem ? `${Math.round(selectedDoor.u * coordinateSystem.width)}, ${Math.round(selectedDoor.v * coordinateSystem.height)}` : '—'}
                    </strong>
                  </div>
                </div>
                <label className="import-binding-field">
                  <span>绑定设备</span>
                  <select
                    value={selectedDoor.deviceId ?? ''}
                    disabled={!editable}
                    onChange={(event) => {
                      const deviceId = event.target.value || null;
                      setDoors((current) => current.map((door) => door.id === selectedDoor.id ? { ...door, deviceId } : door));
                      setNotice('梯门绑定已更新，保存草稿后写入服务端。');
                      setActionError(null);
                    }}
                  >
                    <option value="">未绑定</option>
                    {orderedDoorDevices.map((device) => {
                      const usedByOther = doors.some((door) => door.id !== selectedDoor.id && door.deviceId === device.id);
                      const candidate = candidateOrder.has(device.id);
                      return (
                        <option key={device.id} value={device.id} disabled={usedByOther}>
                          {device.id} · {device.label}{candidate ? '（候选）' : ''}{usedByOther ? '（已被绑定）' : ''}
                        </option>
                      );
                    })}
                  </select>
                </label>
                {selectedDoor.deviceCandidateIds?.length ? (
                  <div className="import-binding-candidates" data-binding-status={selectedDoor.deviceId ? 'confirmed' : 'pending'}>
                    <div className="import-binding-candidates__head">
                      <span>候选绑定</span>
                      <em>{selectedDoor.deviceId ? '已人工确认' : '待确认'}</em>
                    </div>
                    <ul>
                      {selectedDoor.deviceCandidateIds.map((deviceId, index) => {
                        const device = data.deviceById.get(deviceId);
                        return (
                          <li key={deviceId}>
                            <strong>{deviceId}</strong>
                            <span>{device?.label ?? '同层设备'}</span>
                            {selectedDoor.matchBasis?.[index] && <em>{selectedDoor.matchBasis[index]}</em>}
                          </li>
                        );
                      })}
                    </ul>
                    <p className="import-inspector__hint">
                      候选来自 OCR 标签与设备台账的匹配；必须在上方确认绑定并保存草稿后才会写入服务端。
                    </p>
                  </div>
                ) : null}
                {editable && (
                  <button type="button" className="panel-action panel-action--small import-delete-door" onClick={deleteSelectedDoor}>
                    <Trash size={12} /> 移除点位
                  </button>
                )}
                {!editable && locked && (
                  <p className="import-inspector__hint">
                    {publishedVersion !== null ? '图档已发布，点位与绑定已锁定。' : '草稿已提交，点位与绑定暂时锁定。'}
                  </p>
                )}
                {!canEditDraft && <p className="import-inspector__hint">当前身份（{profile.label}）不能编辑草稿。</p>}
              </div>
            )}
            {!selectedShape && !selectedDoor && (
              <div className="import-candidate-detail">
                <h3>{phase === 'idle' ? '等待一张楼层图' : currentStatus}</h3>
                <div className="inspector-entity__meta">
                  <span>导入编号</span>
                  <code>{importId ? importId.slice(0, 14) : 'new'}</code>
                </div>
                <div className="detail-list">
                  <div><span>目标楼层</span><strong>12 号楼 · {targetFloor}</strong></div>
                  <div><span>图档</span><strong>{fileMeta?.name ?? '—'}</strong></div>
                  <div><span>识别管线</span><strong>{pipeline === 'worker' ? '通用 CV/OCR worker' : '固定回归样例'}</strong></div>
                  <div><span>解析器</span><strong>{activeParser ?? samplesQuery.data?.parser ?? 'fixed-sample-v1'}</strong></div>
                  <div><span>坐标系统</span><strong>{coordinateSystem ? `${coordinateSystem.type} · ${coordinateSystem.width}×${coordinateSystem.height}` : '—'}</strong></div>
                  {failureType && <div><span>失败分类</span><strong>{failureTypeText(failureType)}</strong></div>}
                  {twinFloor?.alignment && (
                    <div>
                      <span>坐标对齐</span>
                      <strong>{twinFloor.alignment.status === 'needs_confirmation' ? '坐标需确认' : twinFloor.alignment.status === 'aligned' ? '已对齐' : '源基准'}</strong>
                    </div>
                  )}
                  <div><span>当前版本</span><strong>v{currentPublishedVersion}</strong></div>
                  <div><span>草稿保存</span><strong>{draft ? new Date(draft.savedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}</strong></div>
                </div>
                <p className="import-inspector__hint">
                  原图、候选实体与三维预览保持同屏。选择候选查看坐标或绑定，确认后按状态保存草稿、提交审批、审批和发布。
                </p>
              </div>
            )}

            {workerWarnings.length > 0 && (
              <section className="import-worker-warnings">
                <div className="settings-section-head">
                  <span>识别警告</span>
                  <em>{workerWarnings.length}</em>
                </div>
                <ul>
                  {workerWarnings.slice(0, 5).map((item, index) => (
                    <li key={`${item.code}-${index}`}>
                      <strong>{item.code}</strong>
                      <span>{workerWarningText(item)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="import-workflow">
              <div className="settings-section-head">
                <span>流转</span>
                <em>{currentStatus}</em>
              </div>
              {phase === 'uploading' && <p className="import-workflow__hint">正在把图档传给本地 Node 服务。</p>}
              {phase === 'analyzing' && (
                <p className="import-workflow__hint">
                  正在调用{pipeline === 'worker' ? '通用识别 worker' : '固定样例解析器'}识别结构与梯门。
                </p>
              )}
              {approvalStatus === 'pending' && !canApprove && (
                <p className="import-workflow__hint">草稿待审批。切换到地图管理员后可执行审批。</p>
              )}
              {approvalStatus === 'approved' && !canPublish && (
                <p className="import-workflow__hint">草稿已批准。仅地图管理员可发布。</p>
              )}
              {phase === 'review' && !canEditDraft && (
                <p className="import-workflow__hint">当前身份（{profile.label}）是只读图档角色。</p>
              )}
              {doors.length > 0 && doors.some((door) => !door.deviceId) && phase === 'review' && (
                <p className="import-workflow__hint is-warning">还有 {doors.filter((door) => !door.deviceId).length} 个梯门未绑定同层设备。</p>
              )}
              {queryFailed && <p className="import-workflow__hint is-warning">地图注册表暂不可读，保存后以服务端结果为准。</p>}

              <div className="import-workflow__actions">
                {(approvalStatus === null || approvalStatus === 'draft') && phase === 'review' && publishedVersion === null && (
                  <button
                    type="button"
                    className="panel-action panel-action--small"
                    onClick={() => void saveDraft()}
                    disabled={actionPending || !canEditDraft || !doors.length || doors.some((door) => !door.deviceId) || !importId || locked}
                  >
                    <FloppyDisk size={13} /> 保存草稿
                  </button>
                )}
                {approvalStatus === 'draft' && (
                  <button
                    type="button"
                    className="panel-action panel-action--small"
                    onClick={() => void submitDraft()}
                    disabled={actionPending || !canSubmitApproval}
                  >
                    <PaperPlaneTilt size={13} /> 提交审批
                  </button>
                )}
                {approvalStatus === 'pending' && (
                  <button
                    type="button"
                    className="panel-action panel-action--small"
                    onClick={() => void approveDraft()}
                    disabled={actionPending || !canApprove}
                  >
                    <CheckCircle size={13} /> 审批通过
                  </button>
                )}
                {approvalStatus === 'approved' && (
                  <button
                    type="button"
                    className="panel-action panel-action--primary"
                    onClick={() => void publishDraft()}
                    disabled={actionPending || !canPublish}
                  >
                    <RocketLaunch size={13} /> 发布地图
                  </button>
                )}
                {publishedVersion !== null && (
                  <button type="button" className="panel-action panel-action--small" onClick={resetImport}>
                    <ArrowClockwise size={13} /> 继续导入新版本
                  </button>
                )}
              </div>
              {actionError && (
                <div className="import-action-error" role="alert">
                  <strong>{actionError.code ?? '请求失败'}</strong>
                  <p>{actionError.message}</p>
                </div>
              )}
              {notice && <div className="import-notice" role="status">{notice}</div>}
              {publishedVersion !== null && (
                <div className="import-published" data-main-scene-linked={twinFloor ? 'true' : 'false'}>
                  <CheckCircle size={15} />
                  <span>
                    {twinFloor
                      ? `当前图档已发布为 v${publishedVersion}；主监控已接入该楼层几何，仍会显示“坐标需确认”提示。`
                      : `当前图档已发布为 v${publishedVersion}；主监控地图仍显示现有 1F/2F 真实演示图。`}
                  </span>
                  {twinFloor && (
                    <a
                      className="panel-action panel-action--small"
                      href={`#/monitor?building=12&floor=${targetFloor}&mode=3d`}
                    >
                      在主地图查看 {targetFloor}
                    </a>
                  )}
                </div>
              )}
            </section>
          </div>
        </aside>
      </div>
    </section>
  );
}
