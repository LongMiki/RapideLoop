'use strict';

// Controlled Node -> Python worker bridge.  The worker is intentionally a
// separate process: the browser never parses floor plans, and the legacy
// fixed-sample adapter stays available for old regressions.

class WorkerUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'WorkerUnavailableError';
    this.code = 'WORKER_UNAVAILABLE';
    this.status = 503;
  }
}

class WorkerHttpError extends Error {
  constructor(status, code, message, details, failureType) {
    super(message);
    this.name = 'WorkerHttpError';
    this.status = status;
    this.code = code || 'WORKER_ERROR';
    this.details = details || null;
    this.failureType = failureType || null;
  }
}

function createWorkerClient(options = {}) {
  const baseUrl = String(options.url || process.env.RAPIDELOOP_WORKER_URL || 'http://127.0.0.1:8790').replace(/\/+$/, '');
  const timeoutMs = Number(options.timeoutMs || process.env.RAPIDELOOP_WORKER_TIMEOUT_MS || 120000);
  const fetchImpl = options.fetch || globalThis.fetch;

  async function call(pathname, init) {
    if (typeof fetchImpl !== 'function') {
      throw new WorkerUnavailableError('当前 Node 运行时不支持 fetch，无法调用地图识别 worker。');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetchImpl(baseUrl + pathname, { ...init, signal: controller.signal });
    } catch (error) {
      if (error && error.name === 'AbortError') {
        throw new WorkerUnavailableError('地图识别 worker 超时，请检查 worker 是否已启动或临时减小图档尺寸。');
      }
      throw new WorkerUnavailableError('地图识别 worker 不可用，请先启动 worker 服务（默认 127.0.0.1:8790）。');
    } finally {
      clearTimeout(timer);
    }
  }

  async function parseResponse(response) {
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!response.ok) {
      const nested = data && typeof data === 'object' ? (data.error || data) : {};
      const details = nested.details || data?.details || null;
      throw new WorkerHttpError(
        response.status,
        nested.code || data?.code || 'WORKER_ERROR',
        nested.message || data?.message || `识别 worker 返回 HTTP ${response.status}`,
        details,
        data?.failureType || details?.failureType || null
      );
    }
    if (!data || typeof data !== 'object') {
      throw new WorkerHttpError(502, 'WORKER_INVALID_RESPONSE', '识别 worker 返回了无法解析的响应。', null, null);
    }
    return data;
  }

  return {
    id: 'rl-floorplan-worker',
    baseUrl,
    async health() {
      const response = await call('/health', { method: 'GET' });
      return parseResponse(response);
    },
    async recognize(file) {
      const form = new FormData();
      form.append('building_id', String(file.buildingId || '12'));
      form.append('floor_id', String(file.floorId || '3F'));
      form.append('floor_name', String(file.floorName || file.floorId || '3F'));
      form.append('level', String(file.level ?? 3));
      form.append('file', new Blob([file.bytes], { type: file.mimeType || 'application/octet-stream' }), file.fileName || 'upload.bin');
      const response = await call('/recognize', { method: 'POST', body: form });
      return parseResponse(response);
    }
  };
}

module.exports = {
  createWorkerClient,
  WorkerUnavailableError,
  WorkerHttpError
};
