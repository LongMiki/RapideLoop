'use strict';

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { createFixedSampleParser } = require('./map-parser.cjs');
const { createWorkerClient, WorkerUnavailableError, WorkerHttpError } = require('./map-worker-client.cjs');
const { prepareWorkerResult } = require('./map-worker-result.cjs');

const ROOT = path.resolve(__dirname, '../../..');
const MAP_PREFIX = '/api/maps';
const WORKER_SAMPLES = [
  {
    id: 'liwan-house',
    label: 'Liwan 历史扫描',
    hint: '真实黑白平面；结构可识别、没有电梯候选',
    fileName: 'liwan-house.png',
    mimeType: 'image/png',
    file: 'liwan-house.png',
    license: 'Public domain'
  },
  {
    id: 'jewelers-building',
    label: 'Jewelers 扫描',
    hint: '真实扫描件；识别出 4 个电梯井/梯门候选',
    fileName: 'jewelers-building.png',
    mimeType: 'image/png',
    file: 'jewelers-building.png',
    license: 'Public domain'
  },
  {
    id: 'wh2-floor-plan',
    label: 'White House 2F',
    hint: '真实彩色平面；房间与楼梯候选、无电梯',
    fileName: 'wh2-floor-plan.png',
    mimeType: 'image/png',
    file: 'wh2-floor-plan.png',
    license: 'CC BY-SA 3.0'
  },
  {
    id: 'vector-3f-demo',
    label: 'Vector 3F（SVG）',
    hint: '矢量 PDF/SVG 路径；直接解析房间和梯门',
    fileName: 'vector-3f-demo.svg',
    mimeType: 'image/svg+xml',
    file: 'vector-3f-demo.svg',
    license: 'Project fixture'
  },
  {
    id: 'invalid-noise',
    label: '噪声（失败样例）',
    hint: '非平面内容；返回可解释的识别失败',
    fileName: 'invalid-noise.png',
    mimeType: 'image/png',
    file: 'invalid-noise.png',
    license: 'Project fixture'
  }
].map((sample) => ({
  ...sample,
  url: MAP_PREFIX + '/worker/samples/' + sample.id
}));
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const IMAGE_SIGNATURES = {
  png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  pngBytes: Buffer.from('89504e470d0a1a0a', 'hex'),
  jpeg: Buffer.from([0xff, 0xd8, 0xff]),
  pdf: Buffer.from('%PDF-'),
  bmp: Buffer.from('BM'),
  tiffLittle: Buffer.from([0x49, 0x49, 0x2a, 0x00]),
  tiffBig: Buffer.from([0x4d, 0x4d, 0x00, 0x2a]),
  webp: Buffer.from('WEBP'),
  svg: Buffer.from('<svg')
};
const RASTER_MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff'
};
const VECTOR_MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml',
  '.dxf': 'application/dxf',
  '.ifc': 'application/x-step'
};
const ROLE_PROFILES = {
  viewer: { label: '只读访客', actor: '林可' },
  duty: { label: '值班调度', actor: '许知夏' },
  'map-admin': { label: '地图管理员', actor: '周屿' }
};
const ROLE_CAPABILITIES = {
  viewer: { upload: false, analyze: false, editDraft: false, submitApproval: false, approve: false, publish: false, saveSettings: false, drill: false, admin: false },
  duty: { upload: true, analyze: true, editDraft: true, submitApproval: true, approve: false, publish: false, saveSettings: true, drill: true, admin: false },
  'map-admin': { upload: true, analyze: true, editDraft: true, submitApproval: true, approve: true, publish: true, saveSettings: true, drill: true, admin: true }
};
const CAPABILITY_MESSAGES = {
  upload: label => '当前身份（' + label + '）只能查看图档，不能上传或修改图档。',
  analyze: label => '当前身份（' + label + '）只能查看图档，不能执行图档分析。',
  editDraft: label => '当前身份（' + label + '）不能创建或保存地图草稿。',
  submitApproval: label => '当前身份（' + label + '）不能提交地图审批。',
  approve: label => '当前身份（' + label + '）无权审批地图草稿；仅地图管理员可执行审批。',
  publish: label => '当前身份（' + label + '）无权发布地图；仅地图管理员可执行发布。',
  saveSettings: label => '当前身份（' + label + '）只能查看园区配置，不能保存配置。',
  drill: label => '当前身份（' + label + '）不能启动或结束告警演练。',
  admin: label => '当前身份（' + label + '）不能执行该地图管理操作。'
};
const DEFAULT_SETTINGS = {
  defaultFloor: '1F',
  soundEnabled: true,
  reduceMotion: false,
  autoArchiveHours: 24
};
const PARK = { id: 'yunqi', name: '云栖园区' };
const STATE_SCHEMA = 2;
const IMPORT_SIDECAR_DIR = 'imports';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4'
};

class HttpError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function readJsonFile(fileName) {
  return JSON.parse(fs.readFileSync(fileName, 'utf8'));
}

function readContract(root) {
  return readJsonFile(path.join(root, 'output', 'rapide-handoff', 'RapideLoop-contract.json'));
}

function mapKey(buildingId, floorId) {
  return buildingId + '/' + floorId;
}

function normalizedFloorName(floorId) {
  const names = { '1F': '一层', '2F': '二层', '3F': '三层', '4F': '四层' };
  return names[floorId] || floorId;
}

function createInitialState(root) {
  const contract = readContract(root);
  const devices = contract.fixtures.devices;
  const buildingIds = [...new Set(devices.map(device => String(device.building)))];
  const buildings = buildingIds.map(buildingId => {
    const floors = [...new Set(devices.filter(device => String(device.building) === buildingId).map(device => device.floor))]
      .sort();
    return {
      id: buildingId,
      name: '云栖园区 / ' + buildingId + ' 号楼',
      floors: floors.map(floorId => {
        const floorDevices = devices.filter(device => String(device.building) === buildingId && device.floor === floorId);
        return {
          id: floorId,
          name: floorId + ' · ' + normalizedFloorName(floorId),
          deviceIds: floorDevices.map(device => device.id)
        };
      })
    };
  });
  const maps = new Map();
  const drafts = new Map();
  const imports = new Map();
  const idempotency = new Map();
  const now = new Date().toISOString();

  for (const building of buildings) {
    for (const floor of building.floors) {
      const floorDevices = devices.filter(device => String(device.building) === building.id && device.floor === floor.id);
      const publishedAlready = floorDevices.some(device => device.mapPublished);
      const publishedVersion = publishedAlready ? 1 : 0;
      maps.set(mapKey(building.id, floor.id), {
        buildingId: building.id,
        floorId: floor.id,
        publishedVersion,
        published: publishedAlready ? {
          version: 1,
          source: 'figma-fixture',
          sourceLabel: '真实演示图',
          imageVersion: 'figma-' + building.id + '-' + floor.id + '-v1',
          previewUrl: null,
          coordinateSystem: { type: 'normalized', origin: 'top-left', width: 1440, height: 810 },
          shapes: [],
          doors: [],
          navigation: pendingNavigation(),
          publishedAt: now
        } : null,
        history: []
      });
    }
  }

  return {
    root,
    contract,
    buildings,
    maps,
    drafts,
    imports,
    idempotency,
    settings: { ...DEFAULT_SETTINGS },
    configAudit: [],
    drill: { active: false, mode: 'four-level-preview', startedAt: null, stoppedAt: null, startedBy: null }
  };
}

function pendingNavigation() {
  return {
    status: 'pending_verification',
    validRoute: false,
    etaMinutes: null,
    routeConclusion: null,
    reason: '未接入真实路线连通性、设备定位与人员位置；仅展示示意坐标。',
    display: '路线与 ETA 待核验'
  };
}

function roleOf(req) {
  const role = req.headers['x-demo-role'];
  return Object.hasOwn(ROLE_PROFILES, role) ? role : 'viewer';
}

function roleProfile(req) {
  const role = roleOf(req);
  return { role, ...ROLE_PROFILES[role], capabilities: ROLE_CAPABILITIES[role] };
}

function forbidden(req, capability, context = {}) {
  const role = roleOf(req);
  const profile = ROLE_PROFILES[role];
  const message = (CAPABILITY_MESSAGES[capability] || (label => '当前身份（' + label + '）无权执行该动作。'))(profile.label);
  const requiredRoleIds = Object.entries(ROLE_CAPABILITIES)
    .filter(([, capabilities]) => capabilities[capability])
    .map(([id]) => id);
  return new HttpError(403, 'FORBIDDEN', message, {
    action: context.action || capability,
    currentRole: role,
    currentRoleLabel: profile.label,
    currentActor: profile.actor,
    requiredRoleIds,
    requiredRoles: requiredRoleIds.map(id => ROLE_PROFILES[id].label),
    scope: context.scope || null,
    changed: false,
    preserved: true
  });
}

function requireCapability(req, capability, context = {}) {
  const role = roleOf(req);
  if (!ROLE_CAPABILITIES[role][capability]) throw forbidden(req, capability, context);
  return role;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    let failed = false;
    req.on('data', chunk => {
      if (failed) return;
      bytes += chunk.length;
      if (bytes > limit) {
        failed = true;
        reject(new HttpError(413, 'PAYLOAD_TOO_LARGE', '请求体超过演示限制。'));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!failed) resolve(Buffer.concat(chunks));
    });
    req.on('error', error => {
      if (!failed) {
        failed = true;
        reject(error);
      }
    });
  });
}

async function readJson(req) {
  const raw = await readBody(req, MAX_JSON_BYTES);
  try {
    const value = raw.length ? JSON.parse(raw.toString('utf8')) : {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('not an object');
    }
    return value;
  } catch {
    throw new HttpError(400, 'INVALID_JSON', '请求体不是有效的 JSON 对象。');
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

function sendError(res, error) {
  const status = error instanceof HttpError ? error.status : 500;
  const code = error instanceof HttpError ? error.code : 'INTERNAL_ERROR';
  const message = error instanceof HttpError ? error.message : '地图服务内部错误。';
  const details = error instanceof HttpError ? error.details : null;
  sendJson(res, status, { error: { code, message, details } });
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(html);
}

function decodeFileName(req) {
  const raw = req.headers['x-file-name'] || 'upload.bin';
  const value = Array.isArray(raw) ? raw[0] : raw;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function mimeOf(req) {
  return String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
}

function safeReadPath(root, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, 'BAD_PATH', '路径无法解码。');
  }
  const relative = decoded.replace(/^\/+/, '');
  const resolved = path.resolve(root, relative);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new HttpError(403, 'FORBIDDEN', '禁止访问项目目录以外的文件。');
  }
  return resolved;
}

function fileExtension(fileName) {
  return path.extname(String(fileName || '')).toLowerCase();
}

function validateFloorFile(fileName, mimeType, buffer) {
  const ext = fileExtension(fileName);
  const expectedMime = RASTER_MIME_BY_EXT[ext] || VECTOR_MIME_BY_EXT[ext] || null;
  if (!expectedMime) throw new HttpError(415, 'UNSUPPORTED_FILE', '只支持 PNG/JPG/WebP/BMP/TIFF、PDF/SVG/DXF/IFC 图档。');
  if (!buffer.length) throw new HttpError(415, 'UNSUPPORTED_FILE', '图档为空。');
  if (mimeType && mimeType !== expectedMime && mimeType !== 'application/octet-stream' && mimeType !== 'application/zip') {
    throw new HttpError(415, 'UNSUPPORTED_FILE', '文件扩展名与内容类型不一致。');
  }
  const signatureOk = (() => {
    if (ext === '.png') return buffer.subarray(0, 8).equals(IMAGE_SIGNATURES.png);
    if (ext === '.jpg' || ext === '.jpeg') return buffer.subarray(0, 3).equals(IMAGE_SIGNATURES.jpeg);
    if (ext === '.bmp') return buffer.subarray(0, 2).equals(IMAGE_SIGNATURES.bmp);
    if (ext === '.tif' || ext === '.tiff') {
      return buffer.subarray(0, 4).equals(IMAGE_SIGNATURES.tiffLittle) || buffer.subarray(0, 4).equals(IMAGE_SIGNATURES.tiffBig);
    }
    if (ext === '.webp') return buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).equals(IMAGE_SIGNATURES.webp);
    if (ext === '.pdf') return buffer.subarray(0, 5).equals(IMAGE_SIGNATURES.pdf);
    if (ext === '.svg') return /<svg[\s>]/i.test(buffer.subarray(0, Math.min(buffer.length, 4096)).toString('utf8'));
    if (ext === '.dxf') return /SECTION|1380/i.test(buffer.subarray(0, Math.min(buffer.length, 4096)).toString('latin1'));
    if (ext === '.ifc') return buffer.subarray(0, 12).toString('ascii').startsWith('ISO-10303-21');
    return false;
  })();
  if (!signatureOk) throw new HttpError(415, 'UNSUPPORTED_FILE', '图档文件签名与类型不匹配。');
  return { ext, mimeType: expectedMime };
}

function digest(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function idempotencyFingerprint(value) {
  return digest(Buffer.from(JSON.stringify(value)));
}

function replay(record) {
  const copy = JSON.parse(JSON.stringify(record.body));
  if (copy && typeof copy === 'object') copy.replayed = true;
  return { status: record.status, body: copy };
}

function idempotencyLookup(state, scope, key, fingerprint) {
  if (!key) return null;
  const existing = state.idempotency.get(scope + ':' + key);
  if (!existing) return null;
  if (existing.fingerprint !== fingerprint) {
    throw new HttpError(409, 'IDEMPOTENCY_CONFLICT', '同一幂等键被用于不同的请求内容。');
  }
  return existing;
}

function idempotencyStore(state, scope, key, fingerprint, status, body) {
  if (!key) return;
  state.idempotency.set(scope + ':' + key, { fingerprint, status, body });
}

function jsonCopy(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function normalizeSettings(values = {}) {
  return {
    defaultFloor: ['1F', '2F', '3F', '4F'].includes(values.defaultFloor) ? values.defaultFloor : DEFAULT_SETTINGS.defaultFloor,
    soundEnabled: typeof values.soundEnabled === 'boolean' ? values.soundEnabled : DEFAULT_SETTINGS.soundEnabled,
    reduceMotion: typeof values.reduceMotion === 'boolean' ? values.reduceMotion : DEFAULT_SETTINGS.reduceMotion,
    autoArchiveHours: Number.isInteger(values.autoArchiveHours) ? values.autoArchiveHours : DEFAULT_SETTINGS.autoArchiveHours
  };
}

function validateSettingsInput(input, base = DEFAULT_SETTINGS) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, 'INVALID_SETTINGS', '配置内容必须是对象。');
  }
  const allowed = Object.keys(DEFAULT_SETTINGS);
  const keys = Object.keys(input);
  if (keys.some(key => !allowed.includes(key))) {
    throw new HttpError(400, 'INVALID_SETTINGS', '配置包含未知字段。');
  }
  const next = { ...base };
  if (Object.hasOwn(input, 'defaultFloor')) {
    if (!['1F', '2F', '3F', '4F'].includes(input.defaultFloor)) {
      throw new HttpError(422, 'INVALID_SETTINGS', '值班默认楼层必须是 1F、2F、3F 或 4F。');
    }
    next.defaultFloor = input.defaultFloor;
  }
  if (Object.hasOwn(input, 'soundEnabled')) {
    if (typeof input.soundEnabled !== 'boolean') throw new HttpError(422, 'INVALID_SETTINGS', '告警提示音必须是布尔值。');
    next.soundEnabled = input.soundEnabled;
  }
  if (Object.hasOwn(input, 'reduceMotion')) {
    if (typeof input.reduceMotion !== 'boolean') throw new HttpError(422, 'INVALID_SETTINGS', '减少动态效果必须是布尔值。');
    next.reduceMotion = input.reduceMotion;
  }
  if (Object.hasOwn(input, 'autoArchiveHours')) {
    if (!Number.isInteger(input.autoArchiveHours) || input.autoArchiveHours < 1 || input.autoArchiveHours > 168) {
      throw new HttpError(422, 'INVALID_SETTINGS', '超时自动归档必须是 1 到 168 之间的整数小时。');
    }
    next.autoArchiveHours = input.autoArchiveHours;
  }
  return next;
}

function readPersistedState(stateFile) {
  if (!stateFile) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (![1, STATE_SCHEMA].includes(parsed?.schemaVersion) || !parsed.settings || !Array.isArray(parsed.configAudit)) return null;
    return {
      schemaVersion: parsed.schemaVersion,
      settings: normalizeSettings(parsed.settings),
      configAudit: parsed.configAudit.filter(entry => entry && typeof entry === 'object'),
      maps: parsed.maps && typeof parsed.maps === 'object' ? parsed.maps : null,
      drafts: parsed.drafts && typeof parsed.drafts === 'object' ? parsed.drafts : null,
      imports: parsed.imports && typeof parsed.imports === 'object' ? parsed.imports : null,
      idempotency: Array.isArray(parsed.idempotency) ? parsed.idempotency : null
    };
  } catch {
    return null;
  }
}

function persistImportSidecar(target, buffer) {
  if (!buffer || !buffer.length || fs.existsSync(target)) return;
  fs.writeFileSync(target, buffer);
}

function writePersistedState(stateFile, state) {
  if (!stateFile) return;
  const directory = path.dirname(stateFile);
  const importsDirectory = path.join(directory, IMPORT_SIDECAR_DIR);
  const imports = {};
  if (state.imports.size) fs.mkdirSync(importsDirectory, { recursive: true });
  for (const [id, record] of state.imports.entries()) {
    const copy = jsonCopy(record);
    delete copy.bytes;
    delete copy.previewBuffer;
    if (record.bytes && record.bytes.length) {
      const fileName = id + '.bin';
      persistImportSidecar(path.join(importsDirectory, fileName), record.bytes);
      copy.bytesFile = IMPORT_SIDECAR_DIR + '/' + fileName;
    } else {
      copy.bytesFile = null;
    }
    if (record.previewBuffer && record.previewBuffer.length) {
      const fileName = id + '.preview';
      persistImportSidecar(path.join(importsDirectory, fileName), record.previewBuffer);
      copy.previewFile = IMPORT_SIDECAR_DIR + '/' + fileName;
    } else {
      copy.previewFile = null;
    }
    imports[id] = copy;
  }
  const payload = {
    schemaVersion: STATE_SCHEMA,
    updatedAt: new Date().toISOString(),
    persistence: {
      maps: true,
      drafts: true,
      published: true,
      imports: true,
      idempotency: true,
      settings: true,
      configAudit: true,
      drill: false
    },
    settings: state.settings,
    configAudit: state.configAudit,
    maps: Object.fromEntries([...state.maps.entries()].map(([key, map]) => [key, jsonCopy(map)])),
    drafts: Object.fromEntries([...state.drafts.entries()].map(([key, draft]) => [key, jsonCopy(draft)])),
    imports,
    idempotency: [...state.idempotency.entries()].map(([key, value]) => ({ key, ...jsonCopy(value) }))
  };
  fs.mkdirSync(directory, { recursive: true });
  const temp = stateFile + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(temp, stateFile);
}

function createMapServer(options = {}) {
  const root = options.root || ROOT;
  const parser = options.parser || createFixedSampleParser();
  const worker = options.worker || createWorkerClient({ url: options.workerUrl });
  const stateFile = options.stateFile || null;
  let state = createInitialState(root);
  const persisted = readPersistedState(stateFile);
  if (persisted) {
    state.settings = persisted.settings;
    state.configAudit = persisted.configAudit;
    if (persisted.maps) {
      for (const [key, value] of Object.entries(persisted.maps)) {
        const base = state.maps.get(key);
        if (base && value && typeof value === 'object') {
          state.maps.set(key, { ...base, ...jsonCopy(value) });
        }
      }
    }
    if (persisted.drafts) {
      for (const [key, value] of Object.entries(persisted.drafts)) {
        if (value && typeof value === 'object') state.drafts.set(key, jsonCopy(value));
      }
    }
    if (persisted.imports) {
      const stateDirectory = path.dirname(stateFile);
      for (const [id, value] of Object.entries(persisted.imports)) {
        if (!value || typeof value !== 'object') continue;
        const record = jsonCopy(value);
        record.bytes = Buffer.alloc(0);
        if (record.bytesFile) {
          try {
            record.bytes = fs.readFileSync(path.resolve(stateDirectory, record.bytesFile));
          } catch {
            record.restoreWarning = '导入原图文件缺失，上传内容未能恢复。';
          }
        }
        if (record.previewFile) {
          try {
            record.previewBuffer = fs.readFileSync(path.resolve(stateDirectory, record.previewFile));
          } catch {
            delete record.previewBuffer;
          }
        } else {
          delete record.previewBuffer;
        }
        state.imports.set(id, record);
      }
    }
    if (persisted.idempotency) {
      for (const entry of persisted.idempotency) {
        if (entry && entry.key) {
          const { key, ...value } = entry;
          state.idempotency.set(key, value);
        }
      }
    }
  }

  function persistState() {
    writePersistedState(stateFile, state);
  }

  function getMap(buildingId, floorId) {
    const map = state.maps.get(mapKey(buildingId, floorId));
    if (!map) throw new HttpError(404, 'MAP_NOT_FOUND', '未找到对应的楼宇或楼层。');
    return map;
  }

  function settingsPayload(req) {
    const role = roleOf(req);
    const profile = ROLE_PROFILES[role];
    return {
      park: jsonCopy(PARK),
      config: jsonCopy(state.settings),
      audit: jsonCopy(state.configAudit),
      drill: jsonCopy(state.drill),
      actor: { role, name: profile.actor, roleLabel: profile.label },
      permissions: {
        canEditSettings: ROLE_CAPABILITIES[role].saveSettings,
        canDrill: ROLE_CAPABILITIES[role].drill,
        canViewAudit: true
      }
    };
  }

  function settingsAuditEntry(req, before, after) {
    const role = roleOf(req);
    const profile = ROLE_PROFILES[role];
    const changedKeys = Object.keys(DEFAULT_SETTINGS).filter(key => before[key] !== after[key]);
    return {
      id: 'cfg-' + crypto.randomUUID(),
      at: new Date().toISOString(),
      action: 'settings.update',
      actorName: profile.actor,
      actorRole: role,
      actorRoleLabel: profile.label,
      actor: { name: profile.actor, role, roleLabel: profile.label },
      parkId: PARK.id,
      parkName: PARK.name,
      park: jsonCopy(PARK),
      before: jsonCopy(before),
      after: jsonCopy(after),
      changedKeys
    };
  }

  function deviceFor(deviceId) {
    return state.contract.fixtures.devices.find(device => device.id === deviceId) || null;
  }

  function validatePoint(point, index) {
    if (!point || typeof point !== 'object') {
      throw new HttpError(422, 'INVALID_POINT', '第 ' + (index + 1) + ' 个点位格式无效。');
    }
    const u = Number(point.u);
    const v = Number(point.v);
    if (!Number.isFinite(u) || !Number.isFinite(v) || u < 0 || u > 1 || v < 0 || v > 1) {
      throw new HttpError(422, 'INVALID_POINT', '点位坐标必须在归一化楼层坐标 0..1 内。');
    }
  }

  function validateBindings(draft, buildingId, floorId) {
    if (!Array.isArray(draft.doors) || draft.doors.length === 0) {
      throw new HttpError(422, 'POINTS_MISSING', '没有梯门点位，无法保存或发布草稿。');
    }
    if (draft.doors.length > 32) {
      throw new HttpError(422, 'TOO_MANY_POINTS', '演示环境最多保存 32 个梯门点位。');
    }
    const bound = new Set();
    draft.doors.forEach((door, index) => {
      validatePoint(door, index);
      if (!door.deviceId) {
        throw new HttpError(422, 'BINDING_MISSING', '第 ' + (index + 1) + ' 个梯门尚未绑定设备。');
      }
      const device = deviceFor(door.deviceId);
      if (!device || String(device.building) !== String(buildingId) || device.floor !== floorId) {
        throw new HttpError(422, 'BINDING_MISSING', '梯门绑定的设备不属于当前楼宇和楼层。');
      }
      if (bound.has(door.deviceId)) {
        throw new HttpError(422, 'DUPLICATE_BINDING', '同一设备不能被重复绑定到多个梯门点位。');
      }
      bound.add(door.deviceId);
    });
  }

  function publicPublished(published) {
    return jsonCopy(published);
  }

  function registryPayload(req) {
    const canViewDrafts = req ? roleOf(req) !== 'viewer' : true;
    return {
      synthetic: true,
      parser: parser.id,
      generatedAt: new Date().toISOString(),
      buildings: state.buildings.map(building => ({
        id: building.id,
        name: building.name,
        floors: building.floors.map(floor => {
          const map = getMap(building.id, floor.id);
          const draft = state.drafts.get(mapKey(building.id, floor.id));
          return {
            id: floor.id,
            name: floor.name,
            deviceCount: floor.deviceIds.length,
            publishedVersion: map.publishedVersion,
            published: map.published ? publicPublished(map.published) : null,
            draft: draft && canViewDrafts ? jsonCopy(draft) : null
          };
        })
      }))
    };
  }

  async function handleUpload(req, res, buildingId, floorId) {
    requireCapability(req, 'upload', { action: 'upload', scope: { buildingId, floorId } });
    const map = getMap(buildingId, floorId);
    const key = req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : '';
    const buffer = await readBody(req, MAX_UPLOAD_BYTES);
    const fileName = decodeFileName(req);
    const mimeType = mimeOf(req);
    const pipeline = String(req.headers['x-parser-pipeline'] || 'fixture').toLowerCase() === 'worker' ? 'worker' : 'fixture';
    const validated = pipeline === 'worker'
      ? { ext: fileExtension(fileName), mimeType: mimeType || 'application/octet-stream' }
      : validateFloorFile(fileName, mimeType, buffer);
    if (pipeline === 'worker' && !buffer.length) {
      throw new HttpError(415, 'UNSUPPORTED_FILE', '图档为空。');
    }
    const scope = 'POST ' + MAP_PREFIX + '/' + buildingId + '/' + floorId + '/imports';
    const fingerprint = digest(Buffer.concat([buffer, Buffer.from('|' + fileName + '|' + mimeType)]));
    if (key) {
      const replayRecord = idempotencyLookup(state, scope, key, fingerprint);
      if (replayRecord) return sendJson(res, replayRecord.status, { ...replayRecord.body, replayed: true });
    }
    const importId = 'imp-' + crypto.randomUUID();
    const imageVersion = 'img-' + digest(buffer).slice(0, 12);
    const uploadPreview = pipeline === 'worker' || validated.mimeType.startsWith('image/')
      ? MAP_PREFIX + '/imports/' + importId + '/image'
      : null;
    const record = {
      id: importId,
      buildingId,
      floorId,
      fileName,
      mimeType: validated.mimeType,
      pipeline,
      imageVersion,
      bytes: buffer,
      previewUrl: uploadPreview,
      status: 'uploaded',
      uploadedAt: new Date().toISOString(),
      uploadedByRole: roleOf(req),
      analysis: null
    };
    state.imports.set(importId, record);
    const body = {
      importId,
      imageVersion,
      baseVersion: map.publishedVersion,
      previewUrl: uploadPreview,
      status: 'uploaded'
    };
    idempotencyStore(state, scope, key, fingerprint, 201, body);
    persistState();
    sendJson(res, 201, body);
  }

  async function handleAnalyze(req, res, importId) {
    requireCapability(req, 'analyze', { action: 'analyze', scope: { importId } });
    const record = state.imports.get(importId);
    if (!record) throw new HttpError(404, 'IMPORT_NOT_FOUND', '上传记录不存在，请重新上传或使用固定样例。');
    const result = await parser.analyze({
      fileName: record.fileName,
      mimeType: record.mimeType,
      imageVersion: record.imageVersion,
      uploadPreview: record.previewUrl,
      bytes: record.bytes
    });
    record.analysis = result.analysis || null;
    record.status = result.status;
    record.analyzedAt = new Date().toISOString();
    record.previewUrl = result.previewUrl || record.previewUrl || null;
    persistState();
    if (result.status === 'ok') {
      return sendJson(res, 200, {
        status: 'ok',
        parser: parser.id,
        importId,
        imageVersion: record.imageVersion,
        previewUrl: record.previewUrl,
        analysis: result.analysis
      });
    }
    if (result.status === 'points_missing') {
      throw new HttpError(422, 'POINTS_MISSING', result.message || '未识别到梯门点位。', {
        importId,
        imageVersion: record.imageVersion,
        previewUrl: record.previewUrl,
        coordinateSystem: result.analysis?.coordinateSystem || result.coordinateSystem || null,
        analysis: result.analysis,
        parser: parser.id,
        manualEntry: true
      });
    }
    throw new HttpError(422, 'RECOGNITION_FAILED', result.message || '结构识别失败。', {
      importId,
      imageVersion: record.imageVersion,
      previewUrl: record.previewUrl,
      coordinateSystem: result.coordinateSystem || result.analysis?.coordinateSystem || null,
      analysis: null,
      parser: parser.id,
      manualEntry: true
    });
  }

  function workerFailureCode(result) {
    const types = new Set([...(result.failureTypes || []), result.failureType].filter(Boolean));
    if (result.status === 'unsupported' || types.has('unsupported')) return { status: 415, code: 'UNSUPPORTED_FILE' };
    const byPrimary = {
      recognition_failed: 'RECOGNITION_FAILED',
      structure_missing: 'STRUCTURE_MISSING',
      points_missing: 'POINTS_MISSING',
      elevator_candidate_missing: 'ELEVATOR_CANDIDATE_MISSING'
    };
    const primary = byPrimary[String(result.failureType || '')];
    if (primary) return { status: 422, code: primary };
    if (result.status === 'recognition_failed') return { status: 422, code: 'RECOGNITION_FAILED' };
    if (result.status === 'points_missing') return { status: 422, code: 'POINTS_MISSING' };
    return null;
  }

  function workerFailureMessage(code) {
    return {
      POINTS_MISSING: '已识别结构和墙体，但未找到可确认的梯门点位，请人工标记或重新上传。',
      ELEVATOR_CANDIDATE_MISSING: '已识别结构和房间，但未找到候选电梯井/梯门，请人工标记。',
      STRUCTURE_MISSING: '未识别到足够的墙体/房间结构，保留原图并进入手工校对。',
      RECOGNITION_FAILED: '未能识别楼层结构，保留原图并进入手工校对。',
      UNSUPPORTED_FILE: '当前图档类型或内容不受通用识别管线支持。'
    }[code] || '图档识别未完成，请检查原图并手工校对。';
  }

  function workerPreviewFields(workerResult, record) {
    if (workerResult?.source?.mimeType) record.mimeType = workerResult.source.mimeType;
    if (record.mimeType.startsWith('image/') && !record.previewUrl) {
      record.previewUrl = MAP_PREFIX + '/imports/' + record.id + '/image';
    }
    if (record.mimeType.startsWith('image/') && record.previewUrl) return { previewUrl: record.previewUrl };
    const diagnostics = workerResult?.diagnostics || {};
    const previewValue = workerResult?.previewPngBase64
      || diagnostics.previewPngBase64
      || diagnostics.preview?.previewPngBase64
      || diagnostics.preview?.pngBase64
      || null;
    if (typeof previewValue === 'string' && previewValue.length > 0) {
      const base64 = previewValue.includes(',') ? previewValue.split(',').pop() : previewValue;
      try {
        record.previewBuffer = Buffer.from(base64, 'base64');
        record.previewMimeType = 'image/png';
        return { previewUrl: MAP_PREFIX + '/imports/' + record.id + '/preview' };
      } catch {
        return { previewUrl: record.previewUrl || null };
      }
    }
    if (record.pipeline === 'worker') return { previewUrl: null };
    return { previewUrl: record.previewUrl || null };
  }

  async function recognizeWorkerResult(req, record) {
    const floor = state.buildings
      .find((building) => building.id === record.buildingId)?.floors
      .find((item) => item.id === record.floorId);
    const level = Number(String(record.floorId).replace(/[^\d]/g, '')) || 1;
    const raw = await worker.recognize({
      buildingId: record.buildingId,
      floorId: record.floorId,
      floorName: floor?.name || record.floorId,
      level,
      fileName: record.fileName,
      mimeType: record.mimeType,
      bytes: record.bytes
    });
    const preview = workerPreviewFields(raw, record);
    const prepared = prepareWorkerResult(raw, {
      floorId: record.floorId,
      floorName: floor?.name || record.floorId,
      level,
      buildingId: record.buildingId,
      devices: state.contract.fixtures.devices,
      previewUrl: preview.previewUrl
    });
    if (prepared.analysis) prepared.analysis.previewUrl = preview.previewUrl;
    const parserId = raw.parser?.id || 'rl-floorplan-worker';
    const failure = workerFailureCode(raw);
    record.parserId = parserId;
    record.previewUrl = preview.previewUrl;
    record.analysis = prepared.analysis;
    record.twinFloor = prepared.twinFloor;
    record.workerResult = {
      status: raw.status,
      failureType: raw.failureType || prepared.failureType || null,
      failureTypes: raw.failureTypes || prepared.failureTypes || [],
      warnings: raw.warnings || [],
      diagnostics: raw.diagnostics || {},
      geometrySummary: prepared.geometrySummary || null,
      floorDraftCount: prepared.floorDraftCount || 0
    };
    record.status = raw.status || 'recognition_failed';
    record.analyzedAt = new Date().toISOString();
    persistState();
    return { raw, prepared, preview, parserId, failure };
  }

  async function handleRecognize(req, res, importId) {
    requireCapability(req, 'analyze', { action: 'recognize', scope: { importId } });
    const record = state.imports.get(importId);
    if (!record) throw new HttpError(404, 'IMPORT_NOT_FOUND', '上传记录不存在，请重新上传或使用固定样例。');
    let raw;
    let prepared;
    let preview;
    let parserId;
    let failure;
    try {
      ({ raw, prepared, preview, parserId, failure } = await recognizeWorkerResult(req, record));
    } catch (error) {
      if (error instanceof WorkerUnavailableError) {
        throw new HttpError(503, 'WORKER_UNAVAILABLE', error.message, { manualEntry: true });
      }
      if (error instanceof WorkerHttpError) {
        if (error.status === 415) {
          throw new HttpError(415, 'UNSUPPORTED_FILE', workerFailureMessage('UNSUPPORTED_FILE'), {
            ...(error.details || {}),
            workerCode: error.code,
            workerMessage: error.message
          });
        }
        if (error.status === 422) {
          const code = error.code === 'RECOGNITION_FAILED' || error.code === 'POINTS_MISSING'
            ? error.code
            : (error.failureType === 'unsupported' ? 'UNSUPPORTED_FILE' : 'RECOGNITION_FAILED');
          throw new HttpError(422, code, workerFailureMessage(code), {
            ...(error.details || {}),
            workerCode: error.code,
            workerMessage: error.message,
            failureType: error.failureType,
            manualEntry: true
          });
        }
        throw new HttpError(502, 'WORKER_ERROR', '识别 worker 返回了内部错误。', error.details || undefined);
      }
      throw error;
    }
    const common = {
      importId,
      imageVersion: record.imageVersion,
      baseVersion: getMap(record.buildingId, record.floorId).publishedVersion,
      previewUrl: preview.previewUrl,
      parser: parserId,
      status: raw.status || record.status,
      failureType: raw.failureType || prepared.failureType || null,
      failureTypes: raw.failureTypes || prepared.failureTypes || [],
      warnings: raw.warnings || [],
      diagnostics: raw.diagnostics || {},
      geometrySummary: prepared.geometrySummary || null,
      candidateBindings: prepared.candidateBindings || [],
      twinFloor: prepared.twinFloor,
      analysis: prepared.analysis,
      floorDraftCount: prepared.floorDraftCount || 0
    };
    if (failure) {
      const message = workerFailureMessage(failure.code);
      record.failure = { code: failure.code, message };
      throw new HttpError(failure.status, failure.code, message, {
        ...common,
        manualEntry: true,
        failureType: raw.failureType || prepared.failureType || failure.code.toLowerCase()
      });
    }
    return sendJson(res, 200, common);
  }

  async function handleWorkerHealth(req, res) {
    try {
      const health = await worker.health();
      return sendJson(res, 200, { ok: true, worker: health, url: worker.baseUrl });
    } catch (error) {
      if (error instanceof WorkerUnavailableError || error instanceof WorkerHttpError) {
        return sendJson(res, 200, { ok: false, worker: null, url: worker.baseUrl, error: error.message });
      }
      throw error;
    }
  }

  function syncTwinFloorBindings(twinFloor, doors) {
    const copy = jsonCopy(twinFloor);
    const byId = new Map((doors || []).map(door => [door.id, door]));
    copy.doors = (copy.doors || []).map(door => {
      const confirmed = byId.get(door.id);
      if (!confirmed) return door;
      return {
        ...door,
        deviceId: confirmed.deviceId,
        deviceCandidateIds: Array.isArray(confirmed.deviceCandidateIds) ? confirmed.deviceCandidateIds : door.deviceCandidateIds,
        matchBasis: Array.isArray(confirmed.matchBasis) ? confirmed.matchBasis : door.matchBasis
      };
    });
    const doorById = new Map((copy.doors || []).map(door => [door.id, door]));
    copy.elevators = (copy.elevators || []).map(elevator => {
      const related = (elevator.doorIds || []).map(id => doorById.get(id)).filter(Boolean);
      const confirmedIds = [...new Set(related.map(door => door.deviceId).filter(Boolean))];
      const candidateIds = [...new Set(related.flatMap(door => door.deviceCandidateIds || []))];
      if (confirmedIds.length === 1) elevator.deviceId = confirmedIds[0];
      else delete elevator.deviceId;
      if (candidateIds.length) elevator.deviceCandidateIds = candidateIds;
      return elevator;
    });
    return copy;
  }

  function saveDraft(req, buildingId, floorId, body) {
    requireCapability(req, 'editDraft', { action: 'saveDraft', scope: { buildingId, floorId } });
    const map = getMap(buildingId, floorId);
    if (!Number.isInteger(Number(body.baseVersion)) || Number(body.baseVersion) < 0) {
      throw new HttpError(400, 'INVALID_BASE_VERSION', 'baseVersion 必须是非负整数。');
    }
    const importRecord = state.imports.get(body.importId);
    if (!importRecord) throw new HttpError(409, 'IMPORT_REQUIRED', '保存草稿需要仍可访问的上传记录，请重新上传图档。');
    if (importRecord.buildingId !== buildingId || importRecord.floorId !== floorId) {
      throw new HttpError(409, 'SCOPE_MISMATCH', '图档上传范围与当前楼宇/楼层不一致。');
    }
    if (body.imageVersion && body.imageVersion !== importRecord.imageVersion) {
      throw new HttpError(409, 'IMAGE_VERSION_MISMATCH', '原图版本与上传记录不一致。');
    }
    if (!body.coordinateSystem || body.coordinateSystem.type !== 'normalized') {
      throw new HttpError(422, 'COORDINATES_REQUIRED', '草稿缺少归一化楼层坐标配置。');
    }
    if (body.twinFloor && (typeof body.twinFloor !== 'object' || String(body.twinFloor.id || '') !== floorId)) {
      throw new HttpError(422, 'INVALID_TWIN_FLOOR', '通用识别草稿的楼层标识与目标楼层不一致。');
    }
    validateBindings(body, buildingId, floorId);
    const existing = state.drafts.get(mapKey(buildingId, floorId));
    const twinFloor = body.twinFloor ? syncTwinFloorBindings(body.twinFloor, body.doors) : null;
    const draft = {
      id: existing?.id || 'draft-' + crypto.randomUUID(),
      buildingId,
      floorId,
      baseVersion: Number(body.baseVersion),
      importId: importRecord.id,
      fileName: importRecord.fileName,
      mimeType: importRecord.mimeType,
      imageVersion: importRecord.imageVersion,
      previewUrl: importRecord.previewUrl,
      coordinateSystem: jsonCopy(body.coordinateSystem),
      shapes: Array.isArray(body.shapes) ? jsonCopy(body.shapes) : [],
      doors: body.doors.map(door => ({ ...door, u: Number(door.u), v: Number(door.v) })),
      parser: importRecord.parserId || parser.id,
      twinFloor,
      navigation: pendingNavigation(),
      approvalStatus: 'draft',
      approvalId: null,
      submittedAt: null,
      approvedAt: null,
      savedAt: new Date().toISOString(),
      savedByRole: roleOf(req),
      publishedVersionAtSave: map.publishedVersion
    };
    state.drafts.set(mapKey(buildingId, floorId), draft);
    persistState();
    return draft;
  }

  function draftPayload(draft) {
    return {
      draft: jsonCopy(draft),
      publishedVersion: getMap(draft.buildingId, draft.floorId).publishedVersion
    };
  }

  async function handleSettingsUpdate(req, res) {
    requireCapability(req, 'saveSettings', { action: 'saveSettings', scope: { parkId: PARK.id } });
    const body = await readJson(req);
    const key = req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : '';
    const values = body.values;
    const fingerprint = idempotencyFingerprint({ values: values ?? null });
    const scope = 'PUT /api/settings';
    if (key) {
      const replayRecord = idempotencyLookup(state, scope, key, fingerprint);
      if (replayRecord) return sendJson(res, replayRecord.status, { ...replayRecord.body, replayed: true });
    }
    if (!values || typeof values !== 'object' || Array.isArray(values)) {
      throw new HttpError(400, 'INVALID_SETTINGS', '请求需要提供 values 配置对象。');
    }
    const next = validateSettingsInput(values, state.settings);
    const before = jsonCopy(state.settings);
    const changedKeys = Object.keys(DEFAULT_SETTINGS).filter(field => before[field] !== next[field]);
    if (!changedKeys.length) {
      const response = { ...settingsPayload(req), changed: false, auditEntry: null };
      idempotencyStore(state, scope, key, fingerprint, 200, response);
      persistState();
      return sendJson(res, 200, response);
    }
    const auditEntry = settingsAuditEntry(req, before, next);
    const previousSettings = jsonCopy(state.settings);
    const previousAudit = jsonCopy(state.configAudit);
    state.settings = next;
    state.configAudit = [auditEntry, ...state.configAudit].slice(0, 50);
    try {
      persistState();
    } catch {
      state.settings = previousSettings;
      state.configAudit = previousAudit;
      throw new HttpError(500, 'GOVERNANCE_STORAGE_FAILED', '配置未能写入本地存储，已保留原配置。');
    }
    const response = { ...settingsPayload(req), changed: true, auditEntry: jsonCopy(auditEntry) };
    idempotencyStore(state, scope, key, fingerprint, 200, response);
    persistState();
    sendJson(res, 200, response);
  }

  function handleDrill(req, res, start) {
    requireCapability(req, 'drill', { action: start ? 'drill-start' : 'drill-stop', scope: { drill: 'four-level-preview' } });
    const role = roleOf(req);
    const profile = ROLE_PROFILES[role];
    if (start) {
      if (!state.drill.active) {
        state.drill = {
          active: true,
          mode: 'four-level-preview',
          startedAt: new Date().toISOString(),
          startedBy: { name: profile.actor, role, roleLabel: profile.label },
          stoppedAt: null,
          stoppedBy: null
        };
      }
    } else if (state.drill.active) {
      state.drill = {
        ...state.drill,
        active: false,
        stoppedAt: new Date().toISOString(),
        stoppedBy: { name: profile.actor, role, roleLabel: profile.label }
      };
    }
    sendJson(res, 200, { drill: jsonCopy(state.drill) });
  }

  function handlePublishCheck(req, res, buildingId, floorId) {
    const role = requireCapability(req, 'publish', { action: 'publish', scope: { buildingId, floorId } });
    const profile = ROLE_PROFILES[role];
    sendJson(res, 200, {
      allowed: true,
      action: 'publish',
      currentRole: role,
      currentRoleLabel: profile.label,
      currentActor: profile.actor,
      requiredRoleIds: ['map-admin'],
      requiredRoles: [ROLE_PROFILES['map-admin'].label],
      scope: { buildingId, floorId },
      changed: false
    });
  }

  async function handlePublish(req, res, buildingId, floorId, body) {
    requireCapability(req, 'publish', { action: 'publish', scope: { buildingId, floorId } });
    const map = getMap(buildingId, floorId);
    const key = req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : '';
    if (!key) throw new HttpError(400, 'IDEMPOTENCY_KEY_REQUIRED', '发布请求必须携带 Idempotency-Key。');
    const fingerprint = idempotencyFingerprint({ buildingId, floorId, baseVersion: body.baseVersion });
    const scope = 'POST ' + MAP_PREFIX + '/' + buildingId + '/' + floorId + '/publish';
    const replayRecord = idempotencyLookup(state, scope, key, fingerprint);
    if (replayRecord) return sendJson(res, replayRecord.status, { ...replayRecord.body, replayed: true });
    const draft = state.drafts.get(mapKey(buildingId, floorId));
    if (!draft) throw new HttpError(409, 'DRAFT_REQUIRED', '没有可发布的草稿。');
    const requestedBase = Number(body.baseVersion);
    if (!Number.isInteger(requestedBase) || requestedBase < 0) {
      throw new HttpError(400, 'INVALID_BASE_VERSION', 'baseVersion 必须是非负整数。');
    }
    if (map.publishedVersion !== requestedBase) {
      throw new HttpError(409, 'VERSION_CONFLICT', '发布版本已变化，请复核草稿后重试。', {
        currentVersion: map.publishedVersion,
        requestedBaseVersion: requestedBase,
        draftBaseVersion: draft.baseVersion,
        draftPreserved: true
      });
    }
    if (draft.baseVersion !== requestedBase) {
      throw new HttpError(409, 'VERSION_CONFLICT', '草稿基于的版本已过期，请复核草稿后重试。', {
        currentVersion: map.publishedVersion,
        requestedBaseVersion: requestedBase,
        draftBaseVersion: draft.baseVersion,
        draftPreserved: true
      });
    }
    if (draft.approvalStatus !== 'approved') {
      throw new HttpError(409, 'APPROVAL_REQUIRED', '草稿尚未通过地图管理员审批。', { draftPreserved: true });
    }
    if (!draft.coordinateSystem || draft.coordinateSystem.type !== 'normalized' || !draft.imageVersion) {
      throw new HttpError(422, 'COORDINATES_REQUIRED', '发布前需要楼层坐标配置和原图版本。');
    }
    validateBindings(draft, buildingId, floorId);
    const version = map.publishedVersion + 1;
    const published = {
      version,
      buildingId,
      floorId,
      baseVersion: requestedBase,
      source: 'import',
      sourceLabel: draft.twinFloor ? '通用识别导入' : '固定样例导入',
      parser: draft.parser || parser.id,
      imageVersion: draft.imageVersion,
      previewUrl: draft.previewUrl,
      coordinateSystem: jsonCopy(draft.coordinateSystem),
      shapes: jsonCopy(draft.shapes),
      doors: jsonCopy(draft.doors),
      twinFloor: draft.twinFloor ? jsonCopy(draft.twinFloor) : null,
      navigation: pendingNavigation(),
      approvalId: draft.approvalId,
      approvalStatus: 'approved',
      fileName: draft.fileName,
      mimeType: draft.mimeType,
      publishedAt: new Date().toISOString(),
      publishedByRole: 'map-admin'
    };
    if (map.published) map.history.push(jsonCopy(map.published));
    map.published = published;
    map.publishedVersion = version;
    state.drafts.delete(mapKey(buildingId, floorId));
    persistState();
    const response = {
      ok: true,
      buildingId,
      floorId,
      publishedVersion: version,
      published: jsonCopy(published),
      requestedBaseVersion: requestedBase
    };
    idempotencyStore(state, scope, key, fingerprint, 200, response);
    persistState();
    sendJson(res, 200, response);
  }

  function handleSimulatePublish(req, res, buildingId, floorId) {
    requireCapability(req, 'admin', { action: 'simulate-publish', scope: { buildingId, floorId } });
    const map = getMap(buildingId, floorId);
    const version = map.publishedVersion + 1;
    const previous = map.published;
    if (previous) map.history.push(jsonCopy(previous));
    map.published = {
      version,
      buildingId,
      floorId,
      baseVersion: map.publishedVersion,
      source: 'simulated-concurrent',
      sourceLabel: '演示并发发布',
      parser: previous?.parser || null,
      imageVersion: previous?.imageVersion || 'simulated-concurrent-v' + version,
      previewUrl: previous?.previewUrl || null,
      coordinateSystem: previous?.coordinateSystem || null,
      shapes: previous?.shapes || [],
      doors: previous?.doors || [],
      twinFloor: previous?.twinFloor || null,
      navigation: pendingNavigation(),
      approvalId: null,
      approvalStatus: 'approved',
      publishedAt: new Date().toISOString(),
      publishedByRole: 'map-admin',
      simulated: true
    };
    map.publishedVersion = version;
    persistState();
    sendJson(res, 200, {
      ok: true,
      buildingId,
      floorId,
      publishedVersion: version,
      published: jsonCopy(map.published),
      simulatedConcurrent: true
    });
  }

  async function handleApi(req, res, pathname) {
    const segments = pathname.split('/').filter(Boolean).map(segment => {
      try { return decodeURIComponent(segment); } catch { return segment; }
    });
    if (segments[0] !== 'api') {
      throw new HttpError(404, 'API_NOT_FOUND', '未找到接口。');
    }
    if (segments[1] === 'settings') {
      if (req.method === 'GET' && segments.length === 2) return sendJson(res, 200, settingsPayload(req));
      if (req.method === 'PUT' && segments.length === 2) return handleSettingsUpdate(req, res);
      throw new HttpError(404, 'API_NOT_FOUND', '未找到设置接口。');
    }
    if (segments[1] === 'drill') {
      if (req.method === 'GET' && segments.length === 2) return sendJson(res, 200, { drill: jsonCopy(state.drill) });
      if (req.method === 'POST' && segments.length === 3 && segments[2] === 'start') return handleDrill(req, res, true);
      if (req.method === 'POST' && segments.length === 3 && segments[2] === 'stop') return handleDrill(req, res, false);
      throw new HttpError(404, 'API_NOT_FOUND', '未找到演练接口。');
    }
    if (segments[1] !== 'maps') {
      throw new HttpError(404, 'API_NOT_FOUND', '未找到接口。');
    }
    const rest = segments.slice(2);
    if (req.method === 'GET' && rest.length === 1 && rest[0] === 'registry') {
      return sendJson(res, 200, registryPayload(req));
    }
    if (req.method === 'GET' && rest.length === 1 && rest[0] === 'samples') {
      return sendJson(res, 200, { parser: parser.id, samples: parser.samples });
    }
    if (req.method === 'GET' && rest.length === 2 && rest[0] === 'worker' && rest[1] === 'health') {
      return handleWorkerHealth(req, res);
    }
    if (req.method === 'GET' && rest.length === 2 && rest[0] === 'worker' && rest[1] === 'samples') {
      return sendJson(res, 200, {
        parser: worker.id,
        samples: WORKER_SAMPLES.map(({ file, ...sample }) => ({ ...sample }))
      });
    }
    if (req.method === 'GET' && rest.length === 3 && rest[0] === 'worker' && rest[1] === 'samples') {
      const sample = WORKER_SAMPLES.find((item) => item.id === rest[2]);
      if (!sample) throw new HttpError(404, 'SAMPLE_NOT_FOUND', '未找到通用识别样例。');
      let bytes;
      try {
        bytes = await fsp.readFile(path.join(root, 'spikes', 'parser', 'samples', sample.file));
      } catch {
        throw new HttpError(404, 'SAMPLE_NOT_FOUND', '通用识别样例文件不存在。');
      }
      res.writeHead(200, {
        'Content-Type': sample.mimeType,
        'Content-Length': bytes.length,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      return res.end(bytes);
    }
    if (req.method === 'POST' && rest.length === 1 && rest[0] === 'reset') {
      requireCapability(req, 'admin', { action: 'reset-maps' });
      const governance = {
        settings: jsonCopy(state.settings),
        configAudit: jsonCopy(state.configAudit),
        drill: jsonCopy(state.drill)
      };
      state = createInitialState(root);
      state.settings = governance.settings;
      state.configAudit = governance.configAudit;
      state.drill = governance.drill;
      persistState();
      return sendJson(res, 200, { ok: true, registry: registryPayload(req) });
    }
    if (req.method === 'GET' && rest.length === 3 && rest[0] === 'imports') {
      const record = state.imports.get(rest[1]);
      if (!record) throw new HttpError(404, 'IMPORT_NOT_FOUND', '图档记录不存在。');
      if (rest[2] === 'image') {
        res.writeHead(200, {
          'Content-Type': record.mimeType,
          'Content-Length': record.bytes.length,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        });
        return res.end(record.bytes);
      }
      if (rest[2] === 'preview' && record.previewBuffer) {
        res.writeHead(200, {
          'Content-Type': record.previewMimeType || 'image/png',
          'Content-Length': record.previewBuffer.length,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        });
        return res.end(record.previewBuffer);
      }
      throw new HttpError(404, 'API_NOT_FOUND', '未找到图档接口。');
    }
    if (req.method === 'POST' && rest.length === 3 && rest[0] === 'imports' && rest[2] === 'analyze') {
      return handleAnalyze(req, res, rest[1]);
    }
    if (req.method === 'POST' && rest.length === 3 && rest[0] === 'imports' && rest[2] === 'recognize') {
      return handleRecognize(req, res, rest[1]);
    }
    if (rest.length >= 3) {
      const [buildingId, floorId, action, sub] = rest;
      if (req.method === 'POST' && action === 'imports' && rest.length === 3) {
        return handleUpload(req, res, buildingId, floorId);
      }
      if (req.method === 'PUT' && action === 'draft' && rest.length === 3) {
        const body = await readJson(req);
        return sendJson(res, 200, draftPayload(saveDraft(req, buildingId, floorId, body)));
      }
      if (req.method === 'POST' && action === 'draft' && rest.length === 4 && sub === 'submit') {
        requireCapability(req, 'submitApproval', { action: 'submit-approval', scope: { buildingId, floorId } });
        const body = await readJson(req);
        const draft = state.drafts.get(mapKey(buildingId, floorId));
        if (!draft) throw new HttpError(409, 'DRAFT_REQUIRED', '没有可提交审批的草稿。');
        validateBindings(draft, buildingId, floorId);
        draft.approvalStatus = 'pending';
        draft.approvalId = null;
        draft.approvedAt = null;
        draft.submittedAt = new Date().toISOString();
        if (!draft.coordinateSystem || draft.coordinateSystem.type !== 'normalized') {
          throw new HttpError(422, 'COORDINATES_REQUIRED', '草稿缺少归一化楼层坐标配置。');
        }
        persistState();
        return sendJson(res, 200, draftPayload(draft));
      }
      if (req.method === 'POST' && action === 'draft' && rest.length === 4 && sub === 'approve') {
        requireCapability(req, 'approve', { action: 'approve', scope: { buildingId, floorId } });
        const draft = state.drafts.get(mapKey(buildingId, floorId));
        if (!draft) throw new HttpError(409, 'DRAFT_REQUIRED', '没有可审批的草稿。');
        if (draft.approvalStatus === 'draft') {
          throw new HttpError(409, 'APPROVAL_REQUIRED', '草稿尚未提交审批。', { draftPreserved: true });
        }
        if (draft.approvalStatus === 'pending') {
          draft.approvalStatus = 'approved';
          draft.approvalId = 'approval-' + crypto.randomUUID();
          draft.approvedAt = new Date().toISOString();
        }
        persistState();
        return sendJson(res, 200, draftPayload(draft));
      }
      if (req.method === 'POST' && action === 'publish' && rest.length === 4 && sub === 'check') {
        return handlePublishCheck(req, res, buildingId, floorId);
      }
      if (req.method === 'POST' && action === 'publish' && rest.length === 3) {
        const body = await readJson(req);
        return handlePublish(req, res, buildingId, floorId, body);
      }
      if (req.method === 'POST' && action === 'simulate-publish' && rest.length === 3) {
        return handleSimulatePublish(req, res, buildingId, floorId);
      }
      if (req.method === 'GET' && action === 'export' && rest.length === 3) {
        const map = getMap(buildingId, floorId);
        if (!map.published) throw new HttpError(404, 'NOT_PUBLISHED', '该楼层尚无已发布地图。');
        return sendJson(res, 200, {
          schemaVersion: 1,
          synthetic: true,
          buildingId,
          floorId,
          version: map.published.version,
          imageVersion: map.published.imageVersion,
          coordinateSystem: jsonCopy(map.published.coordinateSystem),
          shapes: jsonCopy(map.published.shapes),
          doors: jsonCopy(map.published.doors),
          twinFloor: map.published.twinFloor ? jsonCopy(map.published.twinFloor) : null,
          parser: map.published.parser || parser.id,
          navigation: jsonCopy(map.published.navigation),
          approvalId: map.published.approvalId,
          imagePath: map.published.previewUrl,
          source: map.published.source,
          exportedAt: new Date().toISOString()
        });
      }
    }
    throw new HttpError(404, 'API_NOT_FOUND', '未找到地图接口。');
  }

  async function handleAppStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', '该静态资源只支持 GET 或 HEAD。');
    }
    if (pathname === '/app') {
      res.writeHead(302, { Location: '/app/', 'Cache-Control': 'no-store' });
      return res.end();
    }
    const appRoot = path.resolve(root, 'frontend', 'dist');
    const relative = pathname.replace(/^\/app\/?/, '') || 'index.html';
    let target = safeReadPath(appRoot, relative);
    let stat;
    try {
      stat = await fsp.stat(target);
    } catch {
      throw new HttpError(404, 'NOT_FOUND', 'Phase 1 前端尚未构建。请先运行 cd frontend && npm run build。');
    }
    if (stat.isDirectory()) {
      target = path.join(target, 'index.html');
      try {
        await fsp.access(target);
      } catch {
        throw new HttpError(404, 'NOT_FOUND', 'Phase 1 前端入口不存在。请先构建 frontend/dist。');
      }
    }
    const body = await fsp.readFile(target);
    const ext = path.extname(target).toLowerCase();
    const isHashedAsset = relative.startsWith('assets/');
    res.writeHead(200, {
      'Content-Type': CONTENT_TYPES[ext] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  async function handleStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      throw new HttpError(405, 'METHOD_NOT_ALLOWED', '该静态资源只支持 GET 或 HEAD。');
    }
    let target = safeReadPath(root, pathname);
    let stat;
    try {
      stat = await fsp.stat(target);
    } catch {
      throw new HttpError(404, 'NOT_FOUND', '页面或资源不存在。');
    }
    if (stat.isDirectory()) {
      if (!pathname.endsWith('/')) {
        res.writeHead(302, { Location: pathname + '/', 'Cache-Control': 'no-store' });
        return res.end();
      }
      target = path.join(target, 'index.html');
      try {
        await fsp.access(target);
      } catch {
        throw new HttpError(404, 'NOT_FOUND', '页面不存在。');
      }
    }
    const body = await fsp.readFile(target);
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': CONTENT_TYPES[ext] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  return http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
      if (pathname === '/') {
        res.writeHead(302, { Location: '/app/', 'Cache-Control': 'no-store' });
        return res.end();
      }
      if (pathname === '/legacy' || pathname === '/legacy/') {
        res.writeHead(302, { Location: '/output/S3/', 'Cache-Control': 'no-store' });
        return res.end();
      }
      if (pathname === '/app' || pathname.startsWith('/app/')) {
        await handleAppStatic(req, res, pathname);
        return;
      }
      if (pathname.startsWith('/api/') || pathname === '/api') {
        await handleApi(req, res, pathname);
        return;
      }
      await handleStatic(req, res, pathname);
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
      } else {
        sendError(res, error);
      }
    }
  });
}

function startFromCli() {
  const args = process.argv.slice(2);
  const portArgIndex = args.indexOf('--port');
  const hostArgIndex = args.indexOf('--host');
  const stateArgIndex = args.indexOf('--state');
  const port = Number(portArgIndex >= 0 ? args[portArgIndex + 1] : (process.env.PORT || 4173));
  const host = hostArgIndex >= 0 ? args[hostArgIndex + 1] : (process.env.RAPIDELOOP_HOST || '127.0.0.1');
  const stateFile = args.includes('--no-persist')
    ? null
    : (stateArgIndex >= 0
      ? path.resolve(args[stateArgIndex + 1])
      : (process.env.RAPIDELOOP_STATE || path.join(ROOT, 'output', 'S3', '.runtime', 'governance.json')));
  const server = createMapServer({ stateFile });
  const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  server.listen(port, host, () => {
    console.log('RapideLoop 地图服务运行在 http://' + displayHost + ':' + port + '/app/');
    console.log('旧版前端保留在 http://' + displayHost + ':' + port + '/output/S3/');
    console.log('图档解析：固定样例回归（fixed-sample-v1）+ 通用识别 worker（' + (process.env.RAPIDELOOP_WORKER_URL || 'http://127.0.0.1:8790') + '）。');
    console.log('本地演示身份经 X-Demo-Role 传递；上传通用图档时经 Node 受控接口调用 worker。');
    console.log('演示状态（图档/草稿/发布/导入/幂等/配置/审计）：' + (stateFile || '仅进程内（--no-persist）'));
    console.log('演练状态：仅进程内，不写入状态文件（重启后回到未开始）。');
  });
}

if (require.main === module) startFromCli();

module.exports = { createMapServer, HttpError, pendingNavigation, createInitialState };
