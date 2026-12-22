const Governance = (() => {
  'use strict';
  const API_BASE = '/api';
  const FIELDS = {
    defaultFloor: { label: '值班默认楼层', type: 'select', options: [['1F', '1F'], ['2F', '2F'], ['3F', '3F'], ['4F', '4F']] },
    soundEnabled: { label: '告警提示音', type: 'checkbox' },
    reduceMotion: { label: '减少动态效果', type: 'checkbox' },
    autoArchiveHours: { label: '超时自动归档（小时）', type: 'number', min: 1, max: 168 }
  };
  const FLAG_LABELS = { true: '开', false: '关' };
  const state = {
    loading: false,
    loaded: false,
    loadError: null,
    park: null,
    effective: null,
    audit: [],
    drill: { active: false, mode: 'four-level-preview', startedAt: null, stoppedAt: null, startedBy: null },
    form: null,
    saving: false,
    saveError: null,
    saveNotice: null,
    saveKey: null,
    drillBusy: false,
    drillError: null
  };
  let loadSeq = 0;
  let saveSeq = 0;
  let drillSeq = 0;

  function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  function uid(prefix) {
    return prefix + '-' + Math.random().toString(36).slice(2, 10);
  }

  async function api(path, options = {}) {
    const headers = { 'X-Demo-Role': demoRole };
    const request = { method: options.method || 'GET', headers };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      request.body = JSON.stringify(options.body);
    }
    if (options.key) headers['Idempotency-Key'] = options.key;
    let response;
    try {
      response = await fetch(API_BASE + path, request);
    } catch {
      const error = new Error('无法连接本地服务，请确认已运行 node output/S3/product/map-server.cjs。');
      error.code = 'SERVICE_UNAVAILABLE';
      throw error;
    }
    let data = null;
    try { data = await response.json(); } catch { data = null; }
    if (!response.ok) {
      const error = new Error(data?.error?.message || '服务请求失败（HTTP ' + response.status + '）。');
      error.code = data?.error?.code || 'HTTP_' + response.status;
      error.details = data?.error?.details || null;
      error.status = response.status;
      throw error;
    }
    if (!data || typeof data !== 'object') {
      const error = new Error('服务返回了无法解析的内容。');
      error.code = 'BAD_RESPONSE';
      throw error;
    }
    return data;
  }

  function currentForm() {
    return state.form || state.effective || { ...defaultConfig() };
  }

  function defaultConfig() {
    return { defaultFloor: '1F', soundEnabled: true, reduceMotion: false, autoArchiveHours: 24 };
  }

  function formatValue(key, value) {
    if (key === 'soundEnabled' || key === 'reduceMotion') return FLAG_LABELS[String(Boolean(value))];
    if (key === 'autoArchiveHours') return String(value) + ' 小时';
    return String(value ?? '—');
  }

  function formatTime(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN', { hour12: false });
  }

  function actorText(actor, role) {
    if (actor?.actorName) return actor.actorName + ' · ' + (actor.actorRoleLabel || role || '');
    if (actor?.name) return actor.name + ' · ' + (actor.roleLabel || role || '');
    return '—';
  }

  function auditChangeText(entry) {
    const keys = Array.isArray(entry.changedKeys) && entry.changedKeys.length
      ? entry.changedKeys
      : Object.keys(FIELDS).filter(key => entry.before?.[key] !== entry.after?.[key]);
    return keys.map(key =>
      '<span class="config-change"><b>' + esc(FIELDS[key]?.label || key) + '</b> ' +
      esc(formatValue(key, entry.before?.[key])) + ' → ' + esc(formatValue(key, entry.after?.[key])) + '</span>'
    ).join('');
  }

  function renderConfigCard() {
    if (!state.loaded) {
      if (state.loadError) {
        return '<section class="card section" data-settings-load-error><h2>园区默认配置</h2>' +
          '<p>无法读取服务器配置：' + esc(state.loadError.message) + '</p>' +
          '<div class="config-actions">' + action('settings-retry', '重新读取', 'class="primary"') + '</div></section>';
      }
      return '<section class="card section" role="status"><h2>园区默认配置</h2><p>正在读取园区配置…</p></section>';
    }
    const viewer = !canEditSettings();
    const form = currentForm();
    const disabled = viewer ? ' disabled' : '';
    const fields = Object.entries(FIELDS).map(([key, definition]) => {
      if (definition.type === 'select') {
        return '<label class="config-field">' + esc(definition.label) +
          '<select data-setting="' + key + '"' + disabled + '>' +
          definition.options.map(([value, text]) =>
            '<option value="' + value + '"' + (String(form[key]) === value ? ' selected' : '') + '>' + esc(text) + '</option>'
          ).join('') + '</select></label>';
      }
      if (definition.type === 'checkbox') {
        return '<label class="config-check"><input type="checkbox" data-setting="' + key + '"' +
          (form[key] ? ' checked' : '') + disabled + '><span>' + esc(definition.label) + '</span></label>';
      }
      return '<label class="config-field">' + esc(definition.label) +
        '<input type="number" data-setting="' + key + '" min="' + definition.min + '" max="' + definition.max + '" step="1" value="' +
        esc(form[key] ?? '') + '"' + disabled + '></label>';
    }).join('');
    const status = state.saveError
      ? '<div class="config-status error" role="alert" data-settings-error="' + esc(state.saveError.code || '') + '"><b>保存失败</b><p>' + esc(state.saveError.message) + '</p></div>'
      : state.saveNotice
        ? '<p class="config-status" role="status">' + esc(state.saveNotice) + '</p>'
        : '';
    const actions = viewer
      ? '<p class="import-note neutral">只读访客可以查看配置与审计，保存配置需要值班调度或地图管理员。请在权限管理页切换演示身份。</p>'
      : '<div class="config-actions">' +
        action('settings-save', state.saving ? '保存中…' : state.saveError ? '重试保存' : '保存配置',
          'class="primary"' + (state.saving ? ' disabled' : '')) +
        action('settings-cancel', '取消', state.saving ? 'disabled' : '') +
        '</div>';
    return '<section class="card section config-card"><header><b>园区默认配置</b><span class="import-tag">云栖园区</span></header>' +
      '<p>当前操作人 <b>' + esc(currentActor().actor) + '</b>（' + esc(currentActor().label) + '）。' +
      (viewer
        ? '只读访客可查看配置与审计，保存由值班调度或地图管理员执行。'
        : '保存会记录操作人、园区、变更前后与时间。') + '</p>' +
      '<div class="config-grid" role="group" aria-label="园区默认配置">' + fields + '</div>' +
      status + actions + '</section>';
  }

  function renderAuditCard() {
    if (!state.loaded) return '';
    const entries = state.audit || [];
    return '<section class="card section config-audit-card"><header><b>配置变更记录</b><span class="import-tag">服务端</span></header>' +
      '<p>每次有效保存记录操作人、园区、变更前后与时间；取消或保存失败不产生记录。</p>' +
      (entries.length
        ? '<div class="config-audit" role="list">' + entries.map(entry =>
          '<article class="config-audit-item" role="listitem">' +
          '<div class="config-audit-time"><b>' + esc(formatTime(entry.at)) + '</b><small>' + esc(actorText(entry.actor, entry.actorRole)) + '</small></div>' +
          '<div class="config-audit-park"><small>园区</small>' + esc(entry.parkName || entry.park?.name || '—') + '</div>' +
          '<div class="config-audit-change"><small>变更</small>' + auditChangeText(entry) + '</div>' +
          '</article>'
        ).join('') + '</div>'
        : '<p class="import-note neutral">还没有配置保存记录。保存一次园区配置后，这里会显示操作人、园区、变更前后与时间。</p>') +
      '</section>';
  }

  function renderDrillCard() {
    if (!state.loaded) return '';
    const active = Boolean(state.drill?.active);
    const status = active
      ? '<span class="import-tag">演练进行中</span><p>四级告警演练进行中；开始于 ' + esc(formatTime(state.drill.startedAt)) +
        '，由 ' + esc(actorText(state.drill.startedBy, state.drill.startedBy?.role)) + ' 启动。</p>'
      : '<span class="import-tag">未开始</span><p>当前没有进行中的告警演练。</p>';
    const controls = canDrill()
      ? (active
        ? action('drill-stop', '结束演练', 'class="primary"')
        : action('drill-start', '开始演练', 'class="primary"'))
      : '<p class="import-note neutral">只读访客只能查看演练状态，不能启动或结束演练。</p>';
    return '<section class="card section drill-card"><header><b>告警演练</b><span class="import-tag">独立状态</span></header>' +
      status +
      '<p class="import-note neutral">演练状态独立保存，不写入园区配置、配置审计、图档或业务事件；开始/结束不会改变已保存的配置。</p>' +
      '<div class="config-actions">' + controls + '</div></section>';
  }

  function settingsSections() {
    return renderConfigCard() + renderAuditCard() + renderDrillCard();
  }

  function refreshApp() {
    if (typeof window.render === 'function') window.render();
  }

  async function load() {
    const seq = ++loadSeq;
    state.loading = true;
    state.loadError = null;
    try {
      const data = await api('/settings');
      if (seq !== loadSeq) return;
      state.park = data.park;
      state.effective = clone(data.config);
      state.audit = Array.isArray(data.audit) ? data.audit : [];
      state.drill = data.drill || state.drill;
      state.form = clone(data.config);
      state.loaded = true;
      state.loading = false;
      state.saveError = null;
      state.saveNotice = null;
      state.saveKey = null;
    } catch (error) {
      if (seq !== loadSeq) return;
      state.loading = false;
      state.loadError = error;
      state.loaded = Boolean(state.effective);
    }
  }

  function retryLoad() {
    state.loading = true;
    state.loadError = null;
    refreshApp();
    load().then(() => refreshApp());
  }

  function readSettingInput(target) {
    if (!target.matches('[data-setting]')) return;
    const key = target.dataset.setting;
    const definition = FIELDS[key];
    if (!definition) return;
    let value;
    if (definition.type === 'checkbox') value = Boolean(target.checked);
    else if (definition.type === 'number') value = target.value === '' ? null : Number(target.value);
    else value = target.value;
    state.form = { ...currentForm(), [key]: value };
    state.saveKey = null;
    state.saveNotice = null;
  }

  function handleInput(event) {
    if (event.target instanceof HTMLElement) readSettingInput(event.target);
  }

  function handleChange(event) {
    if (event.target instanceof HTMLElement) readSettingInput(event.target);
  }

  function syncFormFromDom() {
    const form = { ...currentForm() };
    document.querySelectorAll('[data-setting]').forEach(element => {
      const key = element.dataset.setting;
      const definition = FIELDS[key];
      if (!definition) return;
      if (definition.type === 'checkbox') form[key] = Boolean(element.checked);
      else if (definition.type === 'number') form[key] = element.value === '' ? null : Number(element.value);
      else form[key] = element.value;
    });
    state.form = form;
  }

  function validateLocal(values) {
    if (!['1F', '2F', '3F', '4F'].includes(values.defaultFloor)) {
      return { code: 'INVALID_SETTINGS', message: '值班默认楼层必须是 1F、2F、3F 或 4F。' };
    }
    if (typeof values.soundEnabled !== 'boolean' || typeof values.reduceMotion !== 'boolean') {
      return { code: 'INVALID_SETTINGS', message: '提示音与减少动态效果必须是开关值。' };
    }
    if (!Number.isInteger(values.autoArchiveHours) || values.autoArchiveHours < 1 || values.autoArchiveHours > 168) {
      return { code: 'INVALID_SETTINGS', message: '超时自动归档必须是 1 到 168 之间的整数小时。' };
    }
    return null;
  }

  function save() {
    if (!canEditSettings() || state.saving || !state.loaded) return;
    syncFormFromDom();
    const values = { ...state.form };
    const invalid = validateLocal(values);
    if (invalid) {
      state.saveError = invalid;
      refreshApp();
      return;
    }
    const key = state.saveKey || uid('settings');
    state.saveKey = key;
    const seq = ++saveSeq;
    state.saving = true;
    state.saveError = null;
    state.saveNotice = null;
    refreshApp();
    api('/settings', { method: 'PUT', body: { values }, key }).then(data => {
      if (seq !== saveSeq) return;
      state.saving = false;
      state.saveKey = null;
      state.park = data.park;
      state.effective = clone(data.config);
      state.audit = Array.isArray(data.audit) ? data.audit : state.audit;
      state.drill = data.drill || state.drill;
      state.form = clone(data.config);
      state.saveError = null;
      state.saveNotice = data.changed ? '配置已保存，变更记录已写入。' : '配置没有变化，未写入变更记录。';
      refreshApp();
    }).catch(error => {
      if (seq !== saveSeq) return;
      state.saving = false;
      state.saveError = { code: error.code || 'SAVE_FAILED', message: error.message || '保存失败。' };
      refreshApp();
    });
  }

  function cancelEdits() {
    if (state.saving) return;
    state.form = clone(state.effective || defaultConfig());
    state.saveError = null;
    state.saveNotice = '已取消未保存的修改，已生效配置保持不变。';
    state.saveKey = null;
    refreshApp();
  }

  function openDrillPanel() {
    if (!state.loaded) {
      showPanel('四级告警演练', '<div class="config-panel">' +
        (state.loadError ? '<p class="import-note neutral">无法读取演练状态：' + esc(state.loadError.message) + '</p>' +
          action('settings-retry', '重新读取', 'class="primary"') : '<p>正在读取演练状态…</p>') + '</div>');
      return;
    }
    const active = Boolean(state.drill?.active);
    const levels = [
      ['关闭需二次确认', '一级强制弹出，关闭前二次确认'],
      ['可直接收起', '二级强制弹出，可直接收起'],
      ['小提示，进入详情后确认', '三级非模态提示，不抢焦点'],
      ['静音小提示', '四级非模态提示，静音且不抢焦点']
    ];
    const body = '<div class="config-panel" data-drill-panel>' +
      '<p><b>当前状态：</b>' + (active ? '演练中（开始于 ' + esc(formatTime(state.drill.startedAt)) + '，由 ' +
        esc(actorText(state.drill.startedBy, state.drill.startedBy?.role)) + ' 启动）' : '未开始') + '</p>' +
      '<div class="drill-levels">' + levels.map(([title, note], index) =>
        '<div class="drill-level">' + level(index + 1) + '<b>' + title + '</b><small>' + note + '</small></div>'
      ).join('') + '</div>' +
      (state.drillError ? '<div class="config-status error" role="alert">' + esc(state.drillError.message) + '</div>' : '') +
      '<p class="import-note neutral">演练状态独立于园区配置、配置审计、图档与业务事件；开始或结束不会改变已保存配置。</p>' +
      '<div class="import-actions">' +
      (canDrill()
        ? (active ? action('drill-stop', '结束演练', 'class="primary"') : action('drill-start', '开始演练', 'class="primary"'))
        : '<p class="import-note neutral">只读访客不能启动或结束演练。</p>') +
      '</div></div>';
    showPanel('四级告警演练', body);
  }

  function drillAction(actionName) {
    if (!canDrill() || state.drillBusy) return;
    const seq = ++drillSeq;
    state.drillBusy = true;
    state.drillError = null;
    api('/drill/' + actionName, { method: 'POST', body: {} }).then(data => {
      if (seq !== drillSeq) return;
      state.drillBusy = false;
      state.drill = data.drill || state.drill;
      state.drillError = null;
      refreshApp();
      openDrillPanel();
    }).catch(error => {
      if (seq !== drillSeq) return;
      state.drillBusy = false;
      state.drillError = { code: error.code || 'DRILL_FAILED', message: error.message || '演练状态更新失败。' };
      openDrillPanel();
    });
  }

  function probePublish() {
    const actor = currentActor();
    fetch('/api/maps/12/3F/publish/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Demo-Role': demoRole },
      body: '{}'
    }).then(async response => {
      let data = null;
      try { data = await response.json(); } catch { data = null; }
      if (response.ok) {
        showPanel('发布权限验证通过', '<div class="config-panel"><p>当前身份 <b>' + esc(actor.actor) + '（' + esc(actor.label) + '）</b>具备发布权限。</p>' +
          '<p>本次仅验证发布守卫，没有执行发布，也没有改变任何数据。</p>' +
          '<p class="import-note neutral">真实发布仍需通过 buildingId、floorId、baseVersion、审批状态与幂等键校验。</p></div>');
      } else {
        const error = data?.error;
        showPanel('需要地图管理员权限', '<div class="config-panel"><p>' + esc(error?.message || '当前身份无权发布。') + '</p>' +
          '<p>当前身份：<b>' + esc(error?.details?.currentActor || actor.actor) + '（' + esc(error?.details?.currentRoleLabel || actor.label) + '）</b>。服务端没有改变地图、草稿或发布数据。</p>' +
          '<p class="import-note neutral">仅验证发布权限；请在「演示身份」中切换为地图管理员后重试。</p></div>');
      }
    }).catch(() => {
      showPanel('发布权限验证失败', '<div class="config-panel"><p>无法连接本地地图服务，请确认已运行 node output/S3/product/map-server.cjs。</p></div>');
    });
  }

  const actions = {
    'settings-retry': () => retryLoad(),
    'settings-save': () => save(),
    'settings-cancel': () => cancelEdits(),
    'drill-start': () => drillAction('start'),
    'drill-stop': () => drillAction('stop'),
    'permissions-publish-probe': () => probePublish()
  };

  return { load, settingsSections, openDrillPanel, probePublish, handleInput, handleChange, actions, state };
})();
