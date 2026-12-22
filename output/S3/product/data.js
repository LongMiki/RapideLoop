(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.RapideLoopData = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const PAGE_SIZE = 8;
  const MAP_FLOORS = ['1F', '2F'];
  const QUERY_KINDS = ['devices', 'logs', 'analysis'];

  const includes = (query, fields) => {
    const needle = String(query ?? '').trim().toLowerCase();
    return !needle || fields.some(field => String(field ?? '').toLowerCase().includes(needle));
  };

  // Telemetry can be absent. Never replace it with zero, and an offline asset
  // cannot keep a stale direction or load. The fixture also has no car floor,
  // so an installation floor must never be reused as the car floor.
  function normalizeDevices(devices = []) {
    return devices.map(device => {
      const offline = device.connectivity !== 'online';
      return {
        ...device,
        carFloor: null,
        direction: offline ? null : (device.direction ?? null),
        loadKg: offline ? null : (device.loadKg ?? null)
      };
    });
  }

  function assetMetrics(devices = []) {
    const total = devices.length;
    const online = devices.filter(device => device.connectivity === 'online').length;
    const offline = total - online;
    return { total, online, offline, onlineRate: total ? Math.round(online * 100 / total) : 0 };
  }

  function queryDevices(devices = [], { query = '', connectivity = 'all' } = {}) {
    return devices.filter(device =>
      (connectivity === 'all' || device.connectivity === connectivity) &&
      includes(query, [device.id, device.label, device.floor, device.location, device.building, '12 号楼'])
    );
  }

  function queryEvents(events = [], { query = '', handover = false } = {}) {
    return events.filter(event =>
      (!handover || event.title === '设备接管') &&
      includes(query, [event.id, event.title, event.deviceId, event.status])
    );
  }

  function paginate(items = [], page = 1, pageSize = PAGE_SIZE) {
    const total = items.length;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const current = Math.min(Math.max(1, Math.trunc(Number(page)) || 1), pages);
    const start = (current - 1) * pageSize;
    return {
      items: items.slice(start, start + pageSize),
      page: current,
      pages,
      pageSize,
      total,
      start,
      end: Math.min(start + pageSize, total)
    };
  }

  function severityCounts(devices = []) {
    return [1, 2, 3, 4].map(level => devices.filter(device => device.severity === level).length);
  }

  function analyticsPeriod(fixtures, period) {
    const days = (fixtures?.analytics?.[period] || []).map(day => day.slice());
    const counts = [0, 1, 2, 3].map(index =>
      days.reduce((sum, day) => sum + (Number(day[index]) || 0), 0)
    );
    return { period, days, counts, total: counts.reduce((sum, count) => sum + count, 0) };
  }

  function publishedMapFloors(devices = []) {
    return MAP_FLOORS.filter(floor =>
      devices.some(device => device.floor === floor && device.mapPublished)
    );
  }

  function validateContract(contract) {
    const fixtures = contract?.fixtures;
    if (!fixtures || !Array.isArray(fixtures.devices) ||
      !Array.isArray(fixtures.eventRows) || !fixtures.analytics) {
      throw new Error('契约缺少设备、日志或统计数据');
    }
    return contract;
  }

  async function loadContract() {
    const response = await fetch('../rapide-handoff/RapideLoop-contract.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('契约读取失败');
    return validateContract(await response.json());
  }

  function createSource(fixtures) {
    if (!fixtures || !Array.isArray(fixtures.devices) ||
      !Array.isArray(fixtures.eventRows) || !fixtures.analytics) {
      throw new Error('缺少模拟数据');
    }
    const devices = normalizeDevices(fixtures.devices);
    const events = fixtures.eventRows.map(event => ({ ...event }));
    const metrics = assetMetrics(devices);
    const floors = publishedMapFloors(devices);
    const failures = new Set();
    let delayMs = 140;

    async function read(kind) {
      if (delayMs > 0) await new Promise(resolve => setTimeout(resolve, delayMs));
      if (failures.has(kind)) {
        failures.delete(kind);
        const error = new Error('模拟数据读取失败: ' + kind);
        error.code = 'SIMULATED_READ_FAILURE';
        error.kind = kind;
        throw error;
      }
    }

    return {
      setDelay(ms) {
        delayMs = Math.max(0, Number(ms) || 0);
        return this;
      },
      failNext(kind) {
        if (!QUERY_KINDS.includes(kind)) throw new Error('未知读取类型: ' + kind);
        failures.add(kind);
        return this;
      },
      reset() {
        delayMs = 140;
        failures.clear();
        return this;
      },
      metrics() {
        return { ...metrics };
      },
      publishedFloors() {
        return floors.slice();
      },
      async devices({ query = '', connectivity = 'all', page = 1 } = {}) {
        await read('devices');
        const filtered = queryDevices(devices, { query, connectivity });
        const pageResult = paginate(filtered, page);
        return {
          ...pageResult,
          metrics: { ...metrics },
          severityCounts: severityCounts(devices),
          publishedFloors: floors.slice()
        };
      },
      async logs({ query = '', handover = false, page = 1 } = {}) {
        await read('logs');
        return paginate(queryEvents(events, { query, handover }), page);
      },
      async analysis({ period = 'current' } = {}) {
        await read('analysis');
        return analyticsPeriod(fixtures, period);
      }
    };
  }

  return {
    PAGE_SIZE,
    MAP_FLOORS,
    selectors: {
      normalizeDevices,
      assetMetrics,
      queryDevices,
      queryEvents,
      paginate,
      severityCounts,
      analyticsPeriod,
      publishedMapFloors
    },
    validateContract,
    loadContract,
    createSource
  };
});
