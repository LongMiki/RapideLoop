'use strict';

// Normalize the Python worker's TwinFloor output for the frontend and map
// OCR lift labels to unconfirmed device candidates.  This module deliberately
// never sets door.deviceId: human confirmation is required before a draft is
// saved/published.

const FLOOR_TO_FLOOR = 3.2;
const DEFAULT_WIDTH_METERS = 39.6;

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function toPoint2(value) {
  if (Array.isArray(value)) {
    return { u: Number(value[0]) || 0, v: Number(value[1]) || 0 };
  }
  if (value && typeof value === 'object') {
    return { u: Number(value.u) || 0, v: Number(value.v) || 0 };
  }
  return { u: 0, v: 0 };
}

function toSourceBox(value) {
  if (!value) return undefined;
  if (Array.isArray(value)) {
    return { u0: Number(value[0]) || 0, v0: Number(value[1]) || 0, u1: Number(value[2]) || 0, v1: Number(value[3]) || 0 };
  }
  if (typeof value === 'object') {
    return {
      u0: Number(value.u0) || 0,
      v0: Number(value.v0) || 0,
      u1: Number(value.u1) || 0,
      v1: Number(value.v1) || 0
    };
  }
  return undefined;
}

function toPointList(list) {
  return Array.isArray(list) ? list.map(toPoint2) : [];
}

function normalizeBox(target, field, source = target) {
  if (source && source[field] !== undefined) target[field] = toSourceBox(source[field]);
}

function normalizeTwinFloor(input, options = {}) {
  const sourceFloor = input && typeof input === 'object' ? input : {};
  const floorId = String(options.floorId || sourceFloor.id || '3F');
  const level = Number.isFinite(Number(options.level)) ? Number(options.level) : Number(sourceFloor.level || 3);
  const source = sourceFloor.coordinateSystem?.source || {};
  const widthPx = isFiniteNumber(Number(source.widthPx)) ? Number(source.widthPx) : 1600;
  const heightPx = isFiniteNumber(Number(source.heightPx)) ? Number(source.heightPx) : 900;
  const metric = { ...(sourceFloor.coordinateSystem?.metric || {}) };
  metric.scaleKnown = Boolean(metric.scaleKnown);
  metric.floorElevationMeters = Math.max(0, level - 1) * (Number(metric.floorToFloorMeters) || FLOOR_TO_FLOOR);
  metric.floorToFloorMeters = Number(metric.floorToFloorMeters) || FLOOR_TO_FLOOR;
  metric.wallHeightMeters = Number(metric.wallHeightMeters) || 3;
  metric.slabThicknessMeters = Number(metric.slabThicknessMeters) || 0.18;
  metric.doorHeightMeters = Number(metric.doorHeightMeters) || 2.2;
  metric.shaftHeightMeters = Number(metric.shaftHeightMeters) || 3.2;
  metric.widthMeters = isFiniteNumber(Number(metric.widthMeters)) && Number(metric.widthMeters) > 0
    ? Number(metric.widthMeters)
    : DEFAULT_WIDTH_METERS;
  metric.depthMeters = isFiniteNumber(Number(metric.depthMeters)) && Number(metric.depthMeters) > 0
    ? Number(metric.depthMeters)
    : Number((metric.widthMeters * (heightPx / Math.max(1, widthPx))).toFixed(2));
  const alignment = sourceFloor.alignment || {};
  let alignmentStatus = alignment.status;
  if (alignmentStatus === 'unconfirmed') alignmentStatus = 'needs_confirmation';
  if (!['base', 'aligned', 'needs_confirmation'].includes(alignmentStatus)) alignmentStatus = 'needs_confirmation';
  const provenanceSource = ['cad', 'vector', 'raster', 'figma', 'manual'].includes(sourceFloor.provenance?.source)
    ? sourceFloor.provenance.source
    : (options.sourceKind === 'vector' ? 'vector' : 'raster');
  const provenance = {
    source: provenanceSource,
    precision: sourceFloor.provenance?.precision || (provenanceSource === 'vector' ? 'vector' : 'approximate'),
    label: provenanceSource === 'vector' ? '通用矢量识别（PDF/SVG）' : '通用 CV/OCR 识别',
    note: '由 Phase 4 通用识别 worker 生成；墙体、房间、门、电梯和楼梯均为待人工校对的近似候选，比例与楼层对齐未确认。'
  };
  const walls = (sourceFloor.walls || []).map((wall, index) => ({
    ...wall,
    id: wall.id || `wall-${index + 1}`,
    kind: wall.kind || 'unknown',
    points: toPointList(wall.points),
    sourceBounds: toSourceBox(wall.sourceBounds)
  }));
  const spaces = (sourceFloor.spaces || []).map((space, index) => ({
    ...space,
    id: space.id || `space-${index + 1}`,
    kind: space.kind || 'room',
    polygon: toPointList(space.polygon),
    sourceBounds: toSourceBox(space.sourceBounds)
  }));
  const doors = (sourceFloor.doors || []).map((door, index) => {
    const copy = {
      ...door,
      id: door.id || `door-${index + 1}`,
      kind: door.kind || 'elevator',
      center: toPoint2(door.center),
      sourceBounds: toSourceBox(door.sourceBounds)
    };
    // Enforce human confirmation for generic workers.
    delete copy.deviceId;
    return copy;
  });
  const shafts = (sourceFloor.shafts || []).map((shaft, index) => ({
    ...shaft,
    id: shaft.id || `shaft-${index + 1}`,
    kind: shaft.kind || 'unknown',
    polygon: toPointList(shaft.polygon),
    sourceBounds: toSourceBox(shaft.sourceBounds)
  }));
  const elevators = (sourceFloor.elevators || []).map((elevator, index) => {
    const copy = {
      ...elevator,
      id: elevator.id || `elev-${index + 1}`,
      kind: elevator.kind || 'unknown',
      doorIds: Array.isArray(elevator.doorIds) ? elevator.doorIds : []
    };
    delete copy.deviceId;
    return copy;
  });
  const staircases = (sourceFloor.staircases || []).map((stair, index) => ({
    ...stair,
    id: stair.id || `stair-${index + 1}`,
    polygon: toPointList(stair.polygon)
  }));
  const labels = (sourceFloor.labels || []).map((label, index) => ({
    ...label,
    id: label.id || `label-${index + 1}`,
    kind: label.kind || 'other',
    center: toPoint2(label.center),
    bbox: toSourceBox(label.bbox)
  }));
  const footprint = sourceFloor.footprint
    ? { ...sourceFloor.footprint, polygon: toPointList(sourceFloor.footprint.polygon), source: provenanceSource }
    : undefined;
  return {
    id: floorId,
    name: sourceFloor.name || options.floorName || floorId,
    level,
    coordinateSystem: {
      normalized: { origin: 'top-left', uAxis: 'right', vAxis: 'down', uRange: [0, 1], vRange: [0, 1] },
      source: { widthPx, heightPx, fileName: source.fileName, page: source.page },
      metric
    },
    footprint,
    alignment: {
      status: alignmentStatus,
      reference: alignment.reference || (alignmentStatus === 'needs_confirmation' ? 'none' : 'source'),
      note: alignmentStatus === 'needs_confirmation'
        ? '未检测到与 1F/2F 共享的公共核、轴网或井道参照，发布前需人工确认“坐标需确认”。'
        : alignment.note
    },
    provenance,
    walls,
    spaces,
    doors,
    shafts,
    elevators,
    staircases,
    labels,
    recognition: sourceFloor.recognition || { overallConfidence: 0.35, warnings: [] }
  };
}

function deviceLabelSet(device) {
  return [device.id, device.label, device.location].filter(Boolean).map((value) => String(value).toLowerCase());
}

function extractDigits(value) {
  const matches = String(value || '').match(/\d+/g);
  return matches ? matches.map((part) => String(Number(part))) : [];
}

function scoreCandidate(doorLabel, device) {
  const label = String(doorLabel || '').toLowerCase().replace(/\s+/g, '');
  if (!label) {
    return { score: 0.2, basis: 'OCR 未提供有效梯门标签，按同层设备台账待人工确认' };
  }
  const compact = label.replace(/[^a-z0-9\u4e00-\u9fff]/g, '');
  const idCompact = String(device.id || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const deviceLabelCompact = String(device.label || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '');
  if (idCompact && (compact.includes(idCompact) || idCompact.includes(compact))) {
    return { score: 0.94, basis: `OCR 标签与设备编号 ${device.id} 一致` };
  }
  if (deviceLabelCompact && compact.includes(deviceLabelCompact)) {
    return { score: 0.86, basis: `OCR 标签命中设备名称“${device.label}”` };
  }
  const labelDigits = extractDigits(compact);
  const deviceDigits = extractDigits(`${device.id} ${device.label}`);
  const shared = labelDigits.filter((digit) => deviceDigits.includes(digit));
  if (shared.length) {
    return { score: 0.78, basis: `OCR 标签数字 ${shared.join('、')} 与设备编号/名称一致` };
  }
  return { score: 0.22, basis: `无编号匹配，按同楼层设备台账列为待确认候选` };
}

function mapCandidatesToDevices(twinFloor, devices) {
  const floorDevices = devices
    .filter((device) => String(device.floor) === String(twinFloor.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  const candidates = [];
  for (const door of twinFloor.doors || []) {
    const ranked = floorDevices
      .map((device) => ({ device, ...scoreCandidate(door.label, device) }))
      .sort((a, b) => b.score - a.score || a.device.id.localeCompare(b.device.id));
    const top = ranked.filter((item) => item.score > 0.2).slice(0, 4);
    const chosen = top.length ? top : ranked.slice(0, 4);
    const ids = chosen.map((item) => item.device.id);
    door.deviceCandidateIds = ids;
    door.matchBasis = chosen.map((item) => item.basis);
    delete door.deviceId;
    candidates.push({
      doorId: door.id,
      label: door.label || door.id,
      candidateIds: ids,
      scores: chosen.map((item) => ({ deviceId: item.device.id, score: Number(item.score.toFixed(2)), basis: item.basis })),
      requiresConfirmation: true
    });
  }
  for (const elevator of twinFloor.elevators || []) {
    const related = twinFloor.doors.filter((door) => (elevator.doorIds || []).includes(door.id));
    const ids = Array.from(new Set(related.flatMap((door) => door.deviceCandidateIds || [])));
    elevator.deviceCandidateIds = ids;
    if (related.length && related[0].matchBasis) elevator.matchBasis = related[0].matchBasis;
    delete elevator.deviceId;
  }
  return candidates;
}

function analysisFromTwinFloor(twinFloor, options = {}) {
  const source = twinFloor.coordinateSystem.source;
  const coordinateSystem = {
    type: 'normalized',
    origin: 'top-left',
    width: source.widthPx,
    height: source.heightPx,
    format: 'u,v in [0,1]'
  };
  const shapes = (twinFloor.spaces || []).map((space) => ({
    id: space.id,
    label: space.label || space.kind || '空间候选',
    kind: space.kind || 'room',
    confidence: space.confidence ?? 0,
    points: (space.polygon || []).map((point) => [point.u, point.v])
  }));
  const points = (twinFloor.doors || []).map((door) => ({
    id: door.id,
    label: door.label || door.id,
    kind: door.kind || 'elevator',
    u: door.center.u,
    v: door.center.v,
    deviceId: null,
    deviceCandidateIds: door.deviceCandidateIds || [],
    matchBasis: door.matchBasis || [],
    confidence: door.confidence ?? 0
  }));
  return {
    parser: options.parser || 'rl-floorplan-worker',
    coordinateSystem,
    shapes,
    points,
    previewUrl: options.previewUrl || null,
    bindingRequired: true,
    failureType: options.failureType || null,
    failureTypes: options.failureTypes || [],
    warnings: options.warnings || [],
    geometrySummary: {
      walls: (twinFloor.walls || []).length,
      spaces: (twinFloor.spaces || []).length,
      doors: (twinFloor.doors || []).length,
      shafts: (twinFloor.shafts || []).length,
      elevators: (twinFloor.elevators || []).length,
      staircases: (twinFloor.staircases || []).length,
      labels: (twinFloor.labels || []).length
    }
  };
}

function prepareWorkerResult(workerResult, context = {}) {
  const floorDrafts = Array.isArray(workerResult?.floorDrafts) ? workerResult.floorDrafts : [];
  const selectedIndex = Math.max(0, Number(context.pageIndex) || 0);
  const rawFloor = floorDrafts[selectedIndex] || floorDrafts[0] || null;
  if (!rawFloor) {
    return {
      parser: workerResult?.parser,
      source: workerResult?.source || null,
      status: workerResult?.status || 'recognition_failed',
      failureType: workerResult?.failureType || 'recognition_failed',
      failureTypes: workerResult?.failureTypes || ['recognition_failed'],
      warnings: workerResult?.warnings || [],
      diagnostics: workerResult?.diagnostics || {},
      twinFloor: null,
      analysis: null,
      candidateBindings: []
    };
  }
  const twinFloor = normalizeTwinFloor(rawFloor, context);
  const candidateBindings = mapCandidatesToDevices(twinFloor, context.devices || []);
  const analysis = analysisFromTwinFloor(twinFloor, {
    parser: workerResult?.parser?.id || 'rl-floorplan-worker',
    previewUrl: context.previewUrl || null,
    failureType: workerResult?.failureType || null,
    failureTypes: workerResult?.failureTypes || [],
    warnings: workerResult?.warnings || []
  });
  return {
    parser: workerResult?.parser,
    source: workerResult?.source || null,
    status: workerResult?.status || 'recognition_failed',
    failureType: workerResult?.failureType || null,
    failureTypes: workerResult?.failureTypes || [],
    warnings: workerResult?.warnings || [],
    diagnostics: workerResult?.diagnostics || {},
    geometrySummary: analysis.geometrySummary,
    twinFloor,
    analysis,
    candidateBindings,
    floorDraftCount: floorDrafts.length
  };
}

module.exports = {
  prepareWorkerResult,
  normalizeTwinFloor,
  mapCandidatesToDevices,
  analysisFromTwinFloor,
  toPoint2
};
