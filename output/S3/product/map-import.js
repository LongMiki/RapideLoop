const MapImport = (() => {
  'use strict';
  const API_BASE = '/api/maps';
  const STEPS = ['范围', '上传', '分析', '校对', '审批', '发布'];
  const MAX_FILE_BYTES = 20 * 1024 * 1024;
  const STATUS_LABELS = { draft: '草稿', pending: '待审批', approved: '已批准' };
  const STAGE_TITLES = {
    scope: '楼宇地图与导入',
    file: '选择楼层图档',
    invalid_file: '图档校验失败',
    uploading: '上传图档',
    upload_failed: '上传未完成',
    analyzing: '分析图档',
    recognition_failed: '结构识别失败',
    points_missing: '梯门点位缺失',
    analyze_failed: '分析请求失败',
    review: '人工校对与梯门绑定',
    draft: '草稿与审批',
    publish_permission_required: '发布受限',
    publish_confirm: '发布确认',
    publish_conflict: '发布版本冲突',
    published: '已发布图档',
    export_preview: '导出预览'
  };
  const STAGE_STEP = {
    scope: 0, file: 0, invalid_file: 0,
    uploading: 1, upload_failed: 1,
    analyzing: 2, recognition_failed: 2, points_missing: 2, analyze_failed: 2,
    review: 3,
    draft: 4,
    publish_permission_required: 4,
    publish_confirm: 5, publish_conflict: 5, published: 5, export_preview: 5
  };

  let s = createState();
  let opener = null;
  let openSeq = 0;
  let uploadSeq = 0;
  let analyzeSeq = 0;
  let uploadTimer = null;
  let uploadController = null;

  function createState() {
    return {
      role: 'duty',
      registry: null,
      samples: [],
      loading: false,
      loadError: null,
      buildingId: null,
      floorId: null,
      stage: 'scope',
      file: null,
      failedFile: null,
      progress: 0,
      uploadError: null,
      importId: null,
      imageVersion: null,
      baseVersion: null,
      currentVersion: 0,
      previewUrl: null,
      analysis: null,
      coordinateSystem: null,
      shapes: [],
      doors: [],
      draft: null,
      approvalStatus: null,
      latestPublished: null,
      published: null,
      exportData: null,
      conflict: null,
      error: null,
      inlineError: null,
      notice: null,
      mode: 'plan',
      selectedDoorId: null,
      movingDoorId: null,
      publishKey: null,
      focusSelector: null
    };
  }

  function uid(prefix) {
    return prefix + '-' + Math.random().toString(36).slice(2, 10);
  }

  function wait(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function currentBuilding() {
    return s.registry?.buildings.find(building => building.id === s.buildingId) || null;
  }

  function currentFloor() {
    return currentBuilding()?.floors.find(floor => floor.id === s.floorId) || null;
  }

  function floorDevices() {
    if (!assets) return [];
    return assets
      .filter(device => String(device.building) === String(s.buildingId) && device.floor === s.floorId)
      .slice()
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return Math.round(bytes / 102.4) / 10 + ' KB';
    return Math.round(bytes / 104857.6) / 10 + ' MB';
  }

  function fileKindLabel(file) {
    if (file?.mimeType === 'application/pdf') return 'PDF';
    if (file?.mimeType === 'image/png') return 'PNG';
    return '文件';
  }

  function roleSelect() {
    return '<label class="import-role">演示身份<select id="import-role" aria-label="演示身份">' +
      roleProfiles.map(profile =>
        '<option value="' + profile.id + '" ' + (s.role === profile.id ? 'selected' : '') + '>' + esc(profile.label) + '</option>'
      ).join('') + '</select></label>';
  }

  function targetLabel() {
    const floor = currentFloor();
    const building = currentBuilding();
    if (!floor || !building) return '未选择范围';
    return '<b>' + esc(building.name) + '</b><span> / ' + esc(floor.id) + '</span>';
  }

  function stepBar() {
    const activeIndex = STAGE_STEP[s.stage] ?? 0;
    return '<ol class="import-steps" aria-label="图档导入步骤">' + STEPS.map((label, index) => {
      const className = index < activeIndex ? 'done' : index === activeIndex ? 'active' : '';
      return '<li class="' + className + '"' + (index === activeIndex ? ' aria-current="step"' : '') + '>' +
        '<span>' + (index + 1) + '</span>' + label + '</li>';
    }).join('') + '</ol>';
  }

  function metaBar() {
    const floor = currentFloor();
    if (!s.registry || !floor) return '';
    const parsed = s.registry.parser ? '解析器 ' + s.registry.parser : '';
    return '<div class="import-meta"><div class="import-target">' + targetLabel() +
      '<small>' + (floor.publishedVersion ? '已发布 v' + floor.publishedVersion : '待发布') +
      (parsed ? ' · ' + esc(parsed) : '') + '</small></div>' + roleSelect() + '</div>';
  }

  function routeNote() {
    return '<p class="import-note neutral"><b>路线与 ETA 待核验</b>　未接入真实路线连通性、设备定位与人员位置，当前只展示楼层示意坐标，不输出有效路线结论或 ETA。</p>';
  }

  function statusTag(status) {
    return '<span class="import-tag">' + esc(STATUS_LABELS[status] || status) + '</span>';
  }

  function noticeMarkup() {
    if (!s.notice) return '';
    return '<p class="import-notice" role="status">' + esc(s.notice) + '</p>';
  }

  function inlineErrorMarkup() {
    if (!s.inlineError) return '';
    return '<div class="import-inline-error" role="alert" data-import-error="' + esc(s.inlineError.code || '') + '">' +
      '<b>' + esc(s.inlineError.title || '无法继续') + '</b><p>' + esc(s.inlineError.message || '') + '</p></div>';
  }

  function errorBlock(title, message, actions, code) {
    return '<section class="import-alert" role="alert" data-import-error="' + esc(code || '') + '">' +
      '<span class="state-mark" aria-hidden="true">!</span><h2>' + esc(title) + '</h2><p>' + esc(message) + '</p>' +
      (actions ? '<div class="state-actions">' + actions + '</div>' : '') + '</section>';
  }

  function loadingBlock(title, message) {
    return '<section class="import-loading-block" role="status" aria-live="polite" data-import-loading>' +
      '<span class="state-mark" aria-hidden="true">…</span><h2>' + esc(title) + '</h2><p>' + esc(message) + '</p></section>';
  }

  function targetInfoLine() {
    const floor = currentFloor();
    if (!floor) return '';
    return '<p class="import-scope-line">' + targetLabel() + '<span> · ' + floor.deviceCount + ' 台设备 · ' +
      (floor.publishedVersion ? '已发布 v' + floor.publishedVersion : '未发布') + '</span></p>';
  }

  function retainedDraftAction() {
    const draft = currentFloor()?.draft;
    if (!draft) return '';
    return action('import-open-draft', '打开已保存草稿');
  }

  function existingDraftNote() {
    const draft = currentFloor()?.draft;
    if (!draft) return '';
    return '<p class="import-note neutral">已有草稿已保留：基于 v' + draft.baseVersion + '，审批状态「' +
      esc(STATUS_LABELS[draft.approvalStatus] || draft.approvalStatus) + '」。新上传失败不会覆盖它。</p>';
  }

  function publishedSummary(floor) {
    if (!floor?.published) return '<p class="import-note neutral">该楼层尚未发布图档。</p>';
    const published = floor.published;
    return '<div class="import-published-mini"><div><b>已发布 v' + published.version + '</b><small>' +
      esc(published.sourceLabel || published.source) + ' · 原图 ' + esc(published.imageVersion) + '</small></div>' +
      (published.source === 'import' ? action('import-view-published', '查看已发布') : '') + '</div>';
  }

  function scopeBody() {
    const building = currentBuilding();
    const floor = currentFloor();
    if (!building || !floor) return errorBlock('没有可用楼宇', '地图注册表为空。', action('import-retry-load', '重新读取'), 'NO_MAP');
    const buildingOptions = s.registry.buildings.map(item =>
      '<option value="' + esc(item.id) + '" ' + (item.id === s.buildingId ? 'selected' : '') + '>' + esc(item.name) + '</option>'
    ).join('');
    const floorOptions = building.floors.map(item =>
      '<option value="' + esc(item.id) + '" ' + (item.id === s.floorId ? 'selected' : '') + '>' +
      esc(item.name) + '（' + (item.publishedVersion ? '已发布 v' + item.publishedVersion : '未发布') + '）</option>'
    ).join('');
    const readOnly = s.role === 'viewer';
    const draft = floor.draft;
    const draftActions = readOnly ? '' : draft
      ? action('import-open-draft', '继续已有草稿', 'class="primary"') + action('import-new-import', '新建导入')
      : action('import-new-import', '下一步：选择图档', 'class="primary"');
    const sampleNote = s.floorId !== '3F'
      ? '<p class="import-note neutral">固定样例按 12 号楼 3F 制作；选择其他楼层时仍可演示上传、审批和版本校验，图面与设备绑定需人工核对。</p>'
      : '';
    const importCard = readOnly
      ? '<section class="import-card"><header><b>只读访客</b><span class="import-tag">只读</span></header>' +
        '<p>只读访客只能查看已发布图档、发布版本与导出记录，不能上传、保存草稿、审批、发布或启动演练。可在上方「演示身份」中切换到值班调度或地图管理员。</p></section>'
      : draft
        ? '<section class="import-card import-draft-card"><header><b>已有草稿</b>' + statusTag(draft.approvalStatus) + '</header>' +
          '<p>基于版本 v' + draft.baseVersion + '，原图版本 ' + esc(draft.imageVersion) + '，' + draft.doors.length + ' 个梯门点位。' +
          (draft.baseVersion !== floor.publishedVersion ? '当前发布版已是 v' + floor.publishedVersion + '，发布前需复核。' : '') + '</p>' +
          '<div class="import-actions">' + draftActions + '</div></section>'
        : '<section class="import-card"><header><b>导入新图档</b><span class="import-tag">固定样例可用</span></header>' +
          '<p>校验 PDF/PNG，上传后可分析结构、人工校对、绑定梯门并保存草稿。' +
          (floor.publishedVersion ? '新版本仍基于当前 v' + floor.publishedVersion + '。' : '') + '</p>' +
          '<div class="import-actions">' + draftActions + '</div></section>';
    return '<section class="import-card"><h2>选择楼宇与楼层</h2>' +
      '<div class="import-fields"><label>楼宇<select id="import-building" aria-label="楼宇">' + buildingOptions + '</select></label>' +
      '<label>楼层<select id="import-floor" aria-label="楼层">' + floorOptions + '</select></label></div>' +
      '<p class="import-scope-line">' + floor.deviceCount + ' 台设备可绑定；当前发布版本 v' + floor.publishedVersion + '。' +
      '发布校验使用 buildingId、floorId、baseVersion，并带幂等键提交。</p>' + sampleNote + '</section>' +
      importCard +
      '<section class="import-card"><header><b>当前发布</b></header>' + publishedSummary(floor) +
      '<p class="import-scope-line">主监控仍只挂真实 1F/2F 演示图；本轮发布的固定样例用于验证图档版本与导出链路。</p></section>' +
      routeNote();
  }

  function scopeCompact() {
    return '<div class="import-scope-compact">' + targetInfoLine() + '</div>';
  }

  function sampleButtons() {
    if (!s.samples.length) return '<p class="import-note">未读取到固定样例清单。</p>';
    return '<div class="import-samples" role="group" aria-label="固定样例">' + s.samples.map(sample =>
      '<button type="button" class="import-sample" data-act="import-use-sample" data-sample="' + esc(sample.id) + '">' +
      '<b>' + esc(sample.label) + '</b><small>' + esc(sample.hint) + '</small></button>'
    ).join('') + '</div>';
  }

  function fileDetails(file, verified = true) {
    return '<div class="import-file-card"><div class="import-file-glyph" aria-hidden="true">' + fileKindLabel(file) + '</div>' +
      '<div class="import-file-copy"><b>' + esc(file.name) + '</b><small>' + fileKindLabel(file) + ' · ' +
      formatBytes(file.size) + (file.label ? ' · ' + esc(file.label) : '') + '</small></div>' +
      '<span class="import-tag">' + (verified ? '已校验' : '待处理') + '</span></div>';
  }

  function fileBody() {
    const file = s.file;
    const samples = sampleButtons();
    const picker = '<label class="import-file-pick">选择本地 PDF/PNG<input id="import-file" type="file" accept=".png,.pdf,image/png,application/pdf"></label>';
    if (file) {
      return scopeCompact() + fileDetails(file) +
        '<p class="import-note neutral">文件已通过扩展名、内容类型和文件签名校验。上传进度为本地适配器模拟，可中断后重试。</p>' +
        existingDraftNote() +
        '<div class="import-actions">' + action('import-start-upload', '开始上传', 'class="primary"') +
        action('import-replace-file', '更换图档') + action('import-back-scope', '更改范围') + '</div>' +
        '<section class="import-card import-samples-card"><h2>或选择固定样例</h2>' + samples + picker + '</section>';
    }
    return scopeCompact() + '<section class="import-card"><h2>选择 PDF/PNG 图档</h2>' +
      '<p>先确认楼宇与楼层，再确认图档。固定样例解析器会返回预设结构与点位；其他文件会进入手工校对入口。</p>' +
      samples + picker + '</section>' + existingDraftNote() +
      '<div class="import-actions">' + action('import-back-scope', '更改范围') + '</div>';
  }

  function invalidFileBody() {
    const file = s.failedFile || s.file;
    return scopeCompact() +
      (file ? fileDetails(file, false) : '') +
      errorBlock('不支持的文件', s.error?.message || '仅支持有效的 PDF 或 PNG 楼层图。',
        action('import-repick-file', '重新选择图档', 'class="primary"') + action('import-back-scope', '更改范围'), 'UNSUPPORTED_FILE') +
      existingDraftNote();
  }

  function progressMarkup() {
    const value = Math.max(0, Math.min(100, s.progress));
    return '<div class="import-progress" id="import-progress">' +
      '<div class="import-progress-head"><b>上传中</b><span id="import-progress-text" aria-live="polite">' + value + '%</span></div>' +
      '<div class="import-progress-track" role="progressbar" aria-label="上传进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + value + '">' +
      '<i id="import-progress-bar" style="width:' + value + '%"></i></div>' +
      '<small>上传完成后自动进入结构分析；中断后可使用同一样例重试。</small></div>';
  }

  function uploadingBody() {
    return scopeCompact() + fileDetails(s.file) + progressMarkup() + existingDraftNote() +
      '<div class="import-actions">' + action('import-abort-upload', '中断上传') + '</div>';
  }

  function uploadFailedBody() {
    const file = s.file || s.failedFile;
    return scopeCompact() + (file ? fileDetails(file, false) : '') +
      errorBlock(s.uploadError?.title || '上传已中断', s.uploadError?.message || '上传未完成，图档、范围与草稿均保留。',
        action('import-retry-upload', '重试上传', 'class="primary"') + action('import-replace-file', '更换图档') +
        retainedDraftAction() + action('import-back-scope', '更改范围'), s.uploadError?.code || 'UPLOAD_INTERRUPTED') +
      existingDraftNote();
  }

  function analyzingBody() {
    return scopeCompact() + (s.file ? fileDetails(s.file) : '') +
      loadingBlock('正在分析结构与梯门点位', '已接收图档，正在识别轮廓、连廊与梯门点位。') + existingDraftNote();
  }

  function analysisErrorBody(title, code, retryAction) {
    const actions = action('import-manual-review', '手工校对', 'class="primary"') +
      action('import-retry-analyze', retryAction || '重新分析') +
      action('import-replace-file', '更换图档') + retainedDraftAction() + action('import-back-scope', '更改范围');
    return scopeCompact() + fileDetails(s.file, false) +
      errorBlock(title, s.error?.message || '图档分析未完成，可手工校对或重新分析。', actions, code) +
      existingDraftNote();
  }

  function recognitionFailedBody() {
    return analysisErrorBody('结构识别失败', 'RECOGNITION_FAILED', '重新分析');
  }

  function pointsMissingBody() {
    return analysisErrorBody('未识别到梯门点位', 'POINTS_MISSING', '重新分析');
  }

  function analyzeFailedBody() {
    return analysisErrorBody('分析请求失败', 'ANALYZE_FAILED', '重试分析');
  }

  function doorCoordinatesText(door) {
    return 'u ' + Number(door.u).toFixed(3) + ' · v ' + Number(door.v).toFixed(3);
  }

  function deviceName(deviceId) {
    return assets.find(device => device.id === deviceId)?.label || '未绑定';
  }

  function mapStage({ interactive = true, mode = s.mode, doors = s.doors, shapes = s.shapes, coordinateSystem = s.coordinateSystem, previewUrl = s.previewUrl, selectedDoorId = s.selectedDoorId } = {}) {
    const width = Number(coordinateSystem?.width) || 1600;
    const height = Number(coordinateSystem?.height) || 900;
    const shapesMarkup = shapes.length
      ? '<svg class="import-shapes" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">' +
        shapes.map(shape => '<polygon points="' + shape.points.map(point => (Number(point[0]) * 100).toFixed(2) + ',' + (Number(point[1]) * 100).toFixed(2)).join(' ') + '"></polygon>').join('') + '</svg>'
      : '';
    const markers = doors.map(door => {
      const selected = door.id === selectedDoorId;
      const style = 'left:' + (Number(door.u) * 100).toFixed(2) + '%;top:' + (Number(door.v) * 100).toFixed(2) + '%';
      const label = esc(door.label + (door.deviceId ? ' · ' + deviceName(door.deviceId) : ' · 未绑定'));
      if (!interactive) {
        return '<span class="import-point static' + (selected ? ' selected' : '') + '" data-u="' + Number(door.u) + '" data-v="' + Number(door.v) + '" style="' + style + '">' +
          '<span class="import-point-dot"></span><span class="import-point-label">' + esc(door.label) + '</span></span>';
      }
      return '<button type="button" class="import-point' + (selected ? ' selected' : '') + '" data-act="import-select-door" data-id="' + esc(door.id) + '" data-u="' + Number(door.u) + '" data-v="' + Number(door.v) + '" style="' + style + '" aria-pressed="' + selected + '" aria-label="' + label + '">' +
        '<span class="import-point-dot"></span><span class="import-point-label">' + esc(door.label) + '</span></button>';
    }).join('');
    const image = previewUrl
      ? '<img class="import-image" src="' + esc(previewUrl) + '" alt="楼层示意底图" draggable="false">'
      : '<div class="import-no-image">图档预览不可用</div>';
    const clickAttr = interactive ? ' data-act="import-map-click"' : '';
    const hint = interactive && mode === 'mark'
      ? '<span class="import-mark-hint">' + (s.movingDoorId ? '点击图面重新定位所选梯门' : '点击图面添加梯门点位') + '</span>'
      : '';
    return '<div class="import-map-frame"><div class="import-stage mode-' + mode + '"' + clickAttr +
      ' data-coordinate-system="normalized" style="aspect-ratio:' + width + ' / ' + height + '">' +
      image + shapesMarkup + markers + hint + '</div></div>';
  }

  function mapModeTabs() {
    return '<div class="import-map-tools" role="group" aria-label="楼层图视图">' +
      [['plan', '平面'], ['stereo', '示意立体'], ['mark', '标记']].map(([value, label]) =>
        action('import-mode', label, 'data-value="' + value + '" aria-pressed="' + (s.mode === value) + '"')
      ).join('') +
      '<small>同一组归一化坐标用于平面、示意立体和点位标记</small></div>';
  }

  function deviceOptions(door) {
    const devices = floorDevices();
    if (!devices.length) return '<option value="">本楼层暂无设备</option>';
    const usedByOthers = new Set(s.doors.filter(other => other.id !== door.id && other.deviceId).map(other => other.deviceId));
    return '<option value="">未绑定</option>' + devices.map(device =>
      '<option value="' + esc(device.id) + '" ' + (door.deviceId === device.id ? 'selected' : '') +
      (usedByOthers.has(device.id) ? ' disabled' : '') + '>' + esc(device.label) + ' · ' + esc(device.id) + '</option>'
    ).join('');
  }

  function doorRows() {
    if (!s.doors.length) {
      return '<p class="import-empty-points">暂无梯门点位。切换到「标记」后点击图面添加，或重新分析。</p>';
    }
    return s.doors.map(door => {
      const selected = door.id === s.selectedDoorId;
      return '<div class="import-door-row' + (selected ? ' selected' : '') + '" data-door-row="' + esc(door.id) + '">' +
        '<div class="import-door-head"><b>' + esc(door.label) + '</b><small>' + doorCoordinatesText(door) + '</small></div>' +
        '<label class="import-door-binding">绑定设备<select data-bind-door="' + esc(door.id) + '" aria-label="绑定' + esc(door.label) + '的设备">' +
        deviceOptions(door) + '</select></label>' +
        '<div class="import-coordinate-inputs"><label>u<input type="number" inputmode="decimal" min="0" max="1" step="0.001" data-door-u="' + esc(door.id) + '" value="' + Number(door.u).toFixed(3) + '"></label>' +
        '<label>v<input type="number" inputmode="decimal" min="0" max="1" step="0.001" data-door-v="' + esc(door.id) + '" value="' + Number(door.v).toFixed(3) + '"></label></div>' +
        '<div class="import-door-actions">' + action('import-select-door', '选中', 'data-id="' + esc(door.id) + '"') +
        action('import-move-door', '重新定位', 'data-id="' + esc(door.id) + '"') +
        action('import-delete-door', '删除', 'data-id="' + esc(door.id) + '"') + '</div></div>';
    }).join('');
  }

  function reviewBody() {
    const unbound = s.doors.filter(door => !door.deviceId).length;
    return '<section class="import-card import-editor-card"><header><b>人工校对</b><span class="import-tag">' +
      (s.analysis ? '固定样例解析' : '手工录入') + '</span></header>' +
      '<p class="import-meta-line">原图版本 <code>' + esc(s.imageVersion) + '</code> · 归一化坐标 ' +
      (s.coordinateSystem ? s.coordinateSystem.width + '×' + s.coordinateSystem.height + '，左上原点' : '待配置') +
      ' · 基础发布版本 v' + s.baseVersion + '</p>' + mapModeTabs() +
      '<p class="import-map-hint">' + (s.mode === 'stereo' ? '示意立体仅用于查看；切换平面或标记后进行点位校对。' :
        s.mode === 'mark' ? '标记模式：点击图面空白处新增梯门；拖动不作为本轮操作，使用「重新定位」或 u/v 输入校准。' :
          '平面模式：点击点位可选中；可切换到标记新增点位。') + '</p>' +
      mapStage({ interactive: true, mode: s.mode }) + routeNote() +
      '<div class="import-points-head"><b>梯门点位</b><small>' + s.doors.length + ' 个点位 · ' + (s.doors.length - unbound) + ' 个已绑定</small></div>' +
      inlineErrorMarkup() + '<div class="import-doors">' + doorRows() + '</div>' +
      (unbound && floorDevices().length ? '<div class="import-inline-actions">' + action('import-bind-auto', '顺序绑定同层设备', 'class="end"') + '</div>' : '') +
      existingDraftNote() +
      '<div class="import-actions">' + action('import-save-draft', '保存草稿', 'class="primary"') +
      action('import-replace-file', '更换图档') + action('import-back-scope', '返回范围') + '</div></section>';
  }

  function draftBody() {
    const floor = currentFloor();
    const status = s.approvalStatus || 'draft';
    const conflictOld = floor && s.baseVersion !== floor.publishedVersion;
    let primary = '';
    if (status === 'draft') primary = action('import-submit-approval', '提交审批', 'class="primary"');
    else if (status === 'pending') primary = s.role === 'map-admin' ? action('import-approve', '审批通过', 'class="primary"') : '';
    else if (status === 'approved') primary = action('import-publish', '发布', 'class="primary"');
    const roleHint = status === 'pending' && s.role !== 'map-admin'
      ? '<p class="import-note neutral">等待地图管理员复核；可在上方「演示身份」中切换。</p>'
      : status === 'approved' && s.role !== 'map-admin'
        ? '<p class="import-note neutral">当前是' + esc(currentActor().label) + '身份。点击「发布」将由服务端返回权限不足；切换为地图管理员后可重试。</p>'
        : '';
    const simulate = s.role === 'map-admin'
      ? action('import-simulate-publish', '演示：模拟他人发布新版本')
      : '';
    return '<section class="import-card import-editor-card"><header><b>草稿</b>' + statusTag(status) + '</header>' +
      '<p class="import-meta-line">' + targetLabel() + ' · 基于版本 v' + s.baseVersion + ' · 原图版本 <code>' + esc(s.imageVersion) + '</code>' +
      ' · ' + s.doors.length + ' 个梯门点位</p>' +
      (conflictOld ? '<p class="import-note warning">当前发布版已更新为 v' + floor.publishedVersion + '，草稿仍基于 v' + s.baseVersion + '；请复核后再发布。</p>' : '') +
      mapStage({ interactive: false, mode: 'plan' }) + routeNote() +
      inlineErrorMarkup() +
      '<div class="import-summary-grid"><span>坐标系统<strong>' + (s.coordinateSystem ? '归一化 · 左上原点' : '缺失') + '</strong></span>' +
      '<span>原图尺寸<strong>' + (s.coordinateSystem ? s.coordinateSystem.width + ' × ' + s.coordinateSystem.height : '缺失') + '</strong></span>' +
      '<span>审批状态<strong>' + esc(STATUS_LABELS[status] || status) + '</strong></span></div>' +
      roleHint +
      '<div class="import-actions">' + primary + action('import-continue-edit', '继续编辑') +
      (floor?.published?.source === 'import' ? action('import-view-published', '查看已发布') : '') +
      simulate + action('import-back-scope', '返回范围') + '</div></section>';
  }

  function permissionBody() {
    return errorBlock('需要地图管理员权限', s.error?.message || '当前演示身份无权发布地图；草稿和当前发布版本保持不变。',
        action('import-return-draft', '返回草稿', 'class="primary"') + retainedDraftAction(), 'FORBIDDEN') +
      routeNote();
  }

  function publishSummaryCard() {
    const floor = currentFloor();
    return '<section class="import-card"><h2>确认发布</h2>' +
      '<dl class="import-summary"><dt>范围</dt><dd>' + targetLabel() + '</dd>' +
      '<dt>当前发布版本</dt><dd>v' + (floor?.publishedVersion ?? s.currentVersion) + '</dd>' +
      '<dt>新发布版本</dt><dd>v' + ((floor?.publishedVersion ?? s.currentVersion) + 1) + '</dd>' +
      '<dt>草稿基础版本</dt><dd>v' + s.baseVersion + '</dd>' +
      '<dt>原图版本</dt><dd><code>' + esc(s.imageVersion) + '</code></dd>' +
      '<dt>坐标系统</dt><dd>归一化 · 左上原点' + (s.coordinateSystem ? ' · ' + s.coordinateSystem.width + '×' + s.coordinateSystem.height : '') + '</dd>' +
      '<dt>梯门绑定</dt><dd>' + s.doors.length + ' 个点位 / ' + s.doors.filter(door => door.deviceId).length + ' 个设备</dd></dl></section>';
  }

  function publishConfirmBody() {
    return publishSummaryCard() +
      '<p class="import-note neutral">发布将携带 buildingId、floorId、baseVersion 与幂等键；服务端会再次校验身份与版本。</p>' +
      inlineErrorMarkup() + routeNote() +
      '<div class="import-actions">' + action('import-confirm-publish', '确认发布', 'class="primary"') +
      action('import-cancel-publish', '取消') + '</div>';
  }

  function publishConflictBody() {
    const details = s.conflict || {};
    return errorBlock('发布版本冲突',
      '当前已发布版本为 v' + (details.currentVersion ?? s.currentVersion) + '，草稿基于 v' + (details.draftBaseVersion ?? s.baseVersion) +
      '。发布已拒绝；已发布版本和草稿均已保留，请复核草稿后再试。',
      action('import-review-conflict', '复核草稿', 'class="primary"') +
      action('import-return-draft', '返回草稿') +
      action('import-done', '关闭'), 'VERSION_CONFLICT') +
      existingDraftNote() + routeNote();
  }

  function publishedBody() {
    const published = s.published || currentFloor()?.published;
    if (!published) return errorBlock('没有已发布图档', '请先完成发布。', action('import-back-scope', '返回范围'), 'NOT_PUBLISHED');
    return '<section class="import-card import-published-card"><header><div><b>已发布 v' + published.version + '</b>' +
      '<small>' + esc(published.sourceLabel || published.source) + ' · 原图 ' + esc(published.imageVersion) + '</small></div>' +
      '<span class="import-tag">已发布</span></header>' +
      '<p class="import-scope-line">' + published.doors.length + ' 个梯门点位 · ' + published.doors.filter(door => door.deviceId).length + ' 个绑定设备' +
      ' · 审批 ' + esc(published.approvalId || '—') + '</p>' +
      mapStage({ interactive: false, mode: 'plan', doors: published.doors, shapes: published.shapes, coordinateSystem: published.coordinateSystem, previewUrl: published.previewUrl }) +
      routeNote() + '</section>' +
      '<div class="import-actions">' + action('import-export-preview', '导出预览', 'class="primary"') +
      action('import-back-scope', '返回范围') + action('import-done', '完成') + '</div>';
  }

  function exportPreviewBody() {
    const data = s.exportData;
    if (!data) return errorBlock('导出数据不可用', '请重新请求导出。', action('import-export-preview', '重新读取'), 'EXPORT_MISSING');
    return '<section class="import-card"><header><b>导出预览</b><span class="import-tag">JSON v1</span></header>' +
      '<p class="import-scope-line">' + targetLabel() + ' · 已发布 v' + data.version + ' · 原图 ' + esc(data.imageVersion) + '</p>' +
      mapStage({ interactive: false, mode: 'plan', doors: data.doors || [], shapes: data.shapes || [], coordinateSystem: data.coordinateSystem, previewUrl: data.imagePath }) +
      '<p class="import-note neutral">导出包含楼层坐标、原图版本、点位与设备绑定；路线状态固定为待核验，ETA 为 null。</p>' +
      '<pre class="import-export-json">' + esc(JSON.stringify({
        buildingId: data.buildingId, floorId: data.floorId, version: data.version, imageVersion: data.imageVersion,
        coordinateSystem: data.coordinateSystem, navigation: data.navigation
      }, null, 2)) + '</pre></section>' +
      '<div class="import-actions">' + action('import-download-export', '下载地图包', 'class="primary"') +
      action('import-back-published', '返回已发布') + action('import-done', '完成') + '</div>';
  }

  function bodyForStage() {
    switch (s.stage) {
      case 'scope': return scopeBody();
      case 'file': return fileBody();
      case 'invalid_file': return invalidFileBody();
      case 'uploading': return uploadingBody();
      case 'upload_failed': return uploadFailedBody();
      case 'analyzing': return analyzingBody();
      case 'recognition_failed': return recognitionFailedBody();
      case 'points_missing': return pointsMissingBody();
      case 'analyze_failed': return analyzeFailedBody();
      case 'review': return reviewBody();
      case 'draft': return draftBody();
      case 'publish_permission_required': return permissionBody();
      case 'publish_confirm': return publishConfirmBody();
      case 'publish_conflict': return publishConflictBody();
      case 'published': return publishedBody();
      case 'export_preview': return exportPreviewBody();
      default: return scopeBody();
    }
  }

  function render() {
    if (s.loading) {
      showPanel('楼宇地图与导入', '<div class="map-import" data-import-stage="loading">' + loadingBlock('正在读取地图注册表', '等待本地地图服务返回楼宇、楼层与发布版本。') + '</div>', 'map-panel');
      return;
    }
    if (s.loadError) {
      showPanel('地图服务不可用', '<div class="map-import" data-import-stage="load_error">' +
        errorBlock('无法连接地图服务', '请使用 node output/S3/product/map-server.cjs 启动本地地图服务后重试。' + (s.loadError.code ? '（' + s.loadError.code + '）' : ''),
          action('import-retry-load', '重新读取', 'class="primary"'), s.loadError.code || 'SERVICE_UNAVAILABLE') + '</div>', 'map-panel');
      return;
    }
    const title = STAGE_TITLES[s.stage] || '楼宇地图与导入';
    const html = '<div class="map-import" data-import-stage="' + esc(s.stage) + '" data-import-target="' + esc((s.buildingId || '') + '/' + (s.floorId || '')) + '">' +
      stepBar() + metaBar() + noticeMarkup() + bodyForStage() + '</div>';
    showPanel(title, html, 'map-panel');
    if (s.focusSelector) {
      const selector = s.focusSelector;
      s.focusSelector = null;
      panel.querySelector(selector)?.focus({ preventScroll: true });
    }
  }

  function errorMessage(error, fallback) {
    return error?.message || fallback || '请求未完成。';
  }

  async function api(path, options = {}) {
    const headers = { 'X-Demo-Role': s.role, ...(options.headers || {}) };
    const request = { method: options.method || 'GET', headers };
    if (options.rawBody !== undefined) {
      request.body = options.rawBody;
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      request.body = JSON.stringify(options.body);
    }
    let response;
    try {
      response = await fetch(API_BASE + path, request);
    } catch (error) {
      const failure = new Error('无法连接地图服务，请使用 node output/S3/product/map-server.cjs 启动。');
      failure.code = 'SERVICE_UNAVAILABLE';
      throw failure;
    }
    let data = null;
    try { data = await response.json(); } catch { data = null; }
    if (!response.ok) {
      const failure = new Error(data?.error?.message || '地图服务请求失败（HTTP ' + response.status + '）。');
      failure.code = data?.error?.code || 'HTTP_' + response.status;
      failure.details = data?.error?.details || null;
      failure.status = response.status;
      throw failure;
    }
    if (!data || typeof data !== 'object') {
      const failure = new Error('地图服务返回了无法解析的内容。');
      failure.code = 'BAD_RESPONSE';
      throw failure;
    }
    return data;
  }

  function chooseDefaultTarget() {
    if (!s.registry?.buildings?.length) {
      s.buildingId = null;
      s.floorId = null;
      return;
    }
    const building = s.registry.buildings.find(item => item.id === s.buildingId) || s.registry.buildings[0];
    s.buildingId = building.id;
    const floor = building.floors.find(item => item.draft) ||
      building.floors.find(item => !item.publishedVersion) || building.floors[0];
    s.floorId = floor?.id || null;
    syncTarget();
  }

  function syncTarget() {
    const floor = currentFloor();
    if (!floor) return;
    s.currentVersion = floor.publishedVersion;
    s.latestPublished = floor.published;
    s.draft = floor.draft || null;
    s.approvalStatus = floor.draft?.approvalStatus || null;
    if (floor.draft) s.baseVersion = floor.draft.baseVersion;
    else s.baseVersion = floor.publishedVersion;
  }

  function resetWorkState() {
    s.stage = 'file';
    s.file = null;
    s.failedFile = null;
    s.progress = 0;
    s.uploadError = null;
    s.importId = null;
    s.imageVersion = null;
    s.previewUrl = null;
    s.analysis = null;
    s.coordinateSystem = null;
    s.shapes = [];
    s.doors = [];
    s.error = null;
    s.inlineError = null;
    s.notice = null;
    s.conflict = null;
    s.mode = 'plan';
    s.selectedDoorId = null;
    s.movingDoorId = null;
    s.publishKey = null;
    s.exportData = null;
    s.baseVersion = s.currentVersion;
  }

  function loadInitial() {
    const seq = ++openSeq;
    s.loading = true;
    s.loadError = null;
    render();
    Promise.all([api('/registry'), api('/samples')]).then(([registry, samples]) => {
      if (seq !== openSeq) return;
      s.registry = registry;
      s.samples = samples.samples || [];
      s.loading = false;
      s.loadError = null;
      chooseDefaultTarget();
      render();
    }).catch(error => {
      if (seq !== openSeq) return;
      s.loading = false;
      s.loadError = error;
      render();
    });
  }

  function disposeOperations() {
    openSeq += 1;
    uploadSeq += 1;
    analyzeSeq += 1;
    if (uploadTimer) {
      clearTimeout(uploadTimer);
      uploadTimer = null;
    }
    if (uploadController) {
      uploadController.abort();
      uploadController = null;
    }
  }

  function open() {
    disposeOperations();
    s = createState();
    s.role = demoRole;
    opener = document.activeElement;
    render();
    loadInitial();
  }

  function onClose() {
    disposeOperations();
    if (opener && document.contains(opener)) {
      const target = opener;
      opener = null;
      setTimeout(() => target.focus?.({ preventScroll: true }), 0);
    } else {
      opener = null;
    }
  }

  async function inspectFile(file) {
    if (!file) return { ok: false, message: '没有选择文件。' };
    if (file.size > MAX_FILE_BYTES) return { ok: false, message: '文件超过 20 MB 演示限制。' };
    const name = String(file.name || '');
    const ext = name.toLowerCase().split('.').pop();
    const head = new Uint8Array(await file.slice(0, Math.min(8, file.size)).arrayBuffer());
    const isPng = ext === 'png' && head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 && head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a;
    const isPdf = ext === 'pdf' && head.length >= 5 && String.fromCharCode(...head.slice(0, 5)) === '%PDF-';
    if (!isPng && !isPdf) return { ok: false, message: '仅支持内容有效的 PDF 或 PNG 文件。' };
    const data = await file.arrayBuffer();
    return { ok: true, data, mimeType: isPng ? 'image/png' : 'application/pdf' };
  }

  async function selectFile(file, label) {
    if (!file) return;
    try {
      const checked = await inspectFile(file);
      if (!checked.ok) {
        s.failedFile = { name: file.name, size: file.size, mimeType: '未知', label: label || '本地文件' };
        s.file = null;
        s.error = { code: 'UNSUPPORTED_FILE', message: checked.message };
        s.stage = 'invalid_file';
        s.focusSelector = '[data-act="import-repick-file"]';
        render();
        return;
      }
      s.file = {
        name: file.name,
        size: file.size,
        mimeType: checked.mimeType,
        label: label || '本地文件',
        data: checked.data,
        uploadKey: uid('upload')
      };
      s.failedFile = null;
      s.error = null;
      s.inlineError = null;
      s.stage = 'file';
      s.focusSelector = '[data-act="import-start-upload"]';
      render();
    } catch (error) {
      s.error = { code: 'FILE_READ_FAILED', message: errorMessage(error, '无法读取文件。') };
      s.stage = 'invalid_file';
      render();
    }
  }

  async function useSample(sampleId) {
    const sample = s.samples.find(item => item.id === sampleId);
    if (!sample) return;
    try {
      const response = await fetch(sample.url);
      if (!response.ok) throw new Error('样例文件读取失败。');
      const blob = await response.blob();
      const file = new File([blob], sample.fileName, { type: sample.mimeType });
      await selectFile(file, sample.label);
    } catch (error) {
      s.error = { code: 'SAMPLE_READ_FAILED', message: errorMessage(error, '固定样例读取失败。') };
      s.stage = 'file';
      render();
    }
  }

  function clearUploadTimer() {
    if (uploadTimer) {
      clearTimeout(uploadTimer);
      uploadTimer = null;
    }
  }

  function updateProgressUi() {
    const text = panel.querySelector('#import-progress-text');
    const bar = panel.querySelector('#import-progress-bar');
    const track = panel.querySelector('[role="progressbar"]');
    if (text) text.textContent = s.progress + '%';
    if (bar) bar.style.width = s.progress + '%';
    if (track) track.setAttribute('aria-valuenow', String(s.progress));
  }

  function beginUpload() {
    if (!s.file) return;
    const token = ++uploadSeq;
    s.stage = 'uploading';
    s.progress = 0;
    s.uploadError = null;
    s.error = null;
    s.notice = null;
    render();
    const started = Date.now();
    const duration = 1100;
    const tick = () => {
      if (token !== uploadSeq) return;
      const percent = Math.min(90, Math.round((Date.now() - started) / duration * 90));
      s.progress = percent;
      updateProgressUi();
      if (percent < 90) {
        uploadTimer = setTimeout(tick, 110);
      } else {
        uploadTimer = null;
        sendUpload(token);
      }
    };
    uploadTimer = setTimeout(tick, 90);
  }

  async function sendUpload(token) {
    if (token !== uploadSeq || !s.file) return;
    const file = s.file;
    const controller = new AbortController();
    uploadController = controller;
    try {
      const response = await fetch(API_BASE + '/' + encodeURIComponent(s.buildingId) + '/' + encodeURIComponent(s.floorId) + '/imports', {
        method: 'POST',
        headers: {
          'Content-Type': file.mimeType,
          'X-File-Name': encodeURIComponent(file.name),
          'X-Demo-Role': s.role,
          'Idempotency-Key': file.uploadKey
        },
        body: file.data,
        signal: controller.signal
      });
      let data = null;
      try { data = await response.json(); } catch {}
      if (token !== uploadSeq) return;
      if (!response.ok) {
        const failure = new Error(data?.error?.message || '上传失败。');
        failure.code = data?.error?.code || 'HTTP_' + response.status;
        throw failure;
      }
      uploadController = null;
      s.progress = 100;
      updateProgressUi();
      s.importId = data.importId;
      s.imageVersion = data.imageVersion;
      s.baseVersion = data.baseVersion;
      s.previewUrl = data.previewUrl;
      s.currentVersion = data.baseVersion;
      await wait(220);
      if (token !== uploadSeq) return;
      analyzeImport();
    } catch (error) {
      if (token !== uploadSeq) return;
      if (error?.name === 'AbortError') return;
      uploadController = null;
      clearUploadTimer();
      if (error.code === 'UNSUPPORTED_FILE') {
        s.failedFile = { ...file, mimeType: file.mimeType };
        s.stage = 'invalid_file';
        s.error = { code: error.code, message: error.message };
        render();
        return;
      }
      s.uploadError = { code: error.code || 'UPLOAD_FAILED', title: '上传未完成', message: error.message || '上传失败。' };
      s.stage = 'upload_failed';
      s.focusSelector = '[data-act="import-retry-upload"]';
      render();
    }
  }

  async function analyzeImport() {
    if (!s.importId) return;
    const token = ++analyzeSeq;
    s.stage = 'analyzing';
    s.error = null;
    s.inlineError = null;
    render();
    try {
      const [data] = await Promise.all([
        api('/imports/' + encodeURIComponent(s.importId) + '/analyze', { method: 'POST' }),
        wait(420)
      ]);
      if (token !== analyzeSeq) return;
      const analysis = data.analysis;
      s.analysis = analysis;
      s.imageVersion = data.imageVersion || s.imageVersion;
      s.previewUrl = data.previewUrl || s.previewUrl;
      s.coordinateSystem = analysis?.coordinateSystem || s.coordinateSystem;
      s.shapes = Array.isArray(analysis?.shapes) ? analysis.shapes.map(shape => ({ ...shape, points: shape.points.map(point => point.slice()) })) : [];
      s.doors = Array.isArray(analysis?.points) ? analysis.points.map(point => ({
        id: point.id || uid('door'),
        label: point.label || '梯门',
        u: Number(point.u),
        v: Number(point.v),
        deviceId: point.deviceId || null
      })) : [];
      s.mode = 'plan';
      s.stage = 'review';
      s.selectedDoorId = null;
      s.movingDoorId = null;
      s.error = null;
      s.inlineError = null;
      render();
    } catch (error) {
      if (token !== analyzeSeq) return;
      const details = error.details || {};
      s.previewUrl = details.previewUrl || s.previewUrl;
      s.coordinateSystem = details.coordinateSystem || s.coordinateSystem;
      s.importId = details.importId || s.importId;
      s.imageVersion = details.imageVersion || s.imageVersion;
      s.analysis = details.analysis || null;
      s.shapes = Array.isArray(details.analysis?.shapes) ? details.analysis.shapes.map(shape => ({ ...shape, points: shape.points.map(point => point.slice()) })) : [];
      s.doors = [];
      s.error = { code: error.code || 'ANALYZE_FAILED', message: error.message };
      s.stage = error.code === 'POINTS_MISSING' ? 'points_missing' : error.code === 'RECOGNITION_FAILED' ? 'recognition_failed' : 'analyze_failed';
      s.focusSelector = '[data-act="import-manual-review"]';
      render();
    }
  }

  function enterManualReview() {
    if (!s.importId) return;
    s.stage = 'review';
    s.mode = 'mark';
    s.selectedDoorId = null;
    s.movingDoorId = null;
    s.error = null;
    s.inlineError = null;
    s.notice = '已进入手工校对：可切换「标记」点击图面新增梯门，再绑定设备。';
    render();
  }

  function openExistingDraft() {
    const draft = currentFloor()?.draft || s.draft;
    if (!draft) return;
    s.importId = draft.importId;
    s.imageVersion = draft.imageVersion;
    s.previewUrl = draft.previewUrl;
    s.coordinateSystem = draft.coordinateSystem;
    s.shapes = Array.isArray(draft.shapes) ? draft.shapes.map(shape => ({ ...shape, points: shape.points.slice() })) : [];
    s.doors = Array.isArray(draft.doors) ? draft.doors.map(door => ({ ...door })) : [];
    s.baseVersion = draft.baseVersion;
    s.currentVersion = currentFloor()?.publishedVersion ?? s.baseVersion;
    s.latestPublished = currentFloor()?.published || null;
    s.draft = draft;
    s.approvalStatus = draft.approvalStatus;
    s.analysis = null;
    s.file = null;
    s.stage = 'draft';
    s.error = null;
    s.inlineError = null;
    s.notice = draft.baseVersion !== s.currentVersion ? '当前已发布版本已更新为 v' + s.currentVersion + '，草稿仍基于 v' + draft.baseVersion + '。' : null;
    s.mode = 'plan';
    s.movingDoorId = null;
    s.selectedDoorId = null;
    render();
  }

  function setMode(mode) {
    s.mode = mode;
    if (mode === 'stereo') s.movingDoorId = null;
    s.focusSelector = '[data-act="import-mode"][data-value="' + mode + '"]';
    render();
  }

  function mapClick(event) {
    if (!event || s.mode === 'stereo' || !event.target.closest('.import-stage')) return;
    const stage = panel.querySelector('.import-stage');
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const u = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const v = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    if (s.mode !== 'mark') {
      if (s.selectedDoorId) {
        s.selectedDoorId = null;
        render();
      }
      return;
    }
    if (s.movingDoorId) {
      const door = s.doors.find(item => item.id === s.movingDoorId);
      if (door) {
        door.u = u;
        door.v = v;
        s.selectedDoorId = door.id;
        s.inlineError = null;
      }
      s.movingDoorId = null;
    } else {
      const label = nextDoorLabel();
      const door = { id: uid('door'), label, u, v, deviceId: null };
      s.doors.push(door);
      s.selectedDoorId = door.id;
      s.inlineError = null;
    }
    render();
  }

  function nextDoorLabel() {
    const used = new Set(s.doors.map(door => door.label));
    for (let i = 0; i < 26; i++) {
      const label = '梯门 ' + String.fromCharCode(65 + i);
      if (!used.has(label)) return label;
    }
    return '梯门 ' + (s.doors.length + 1);
  }

  function selectDoor(id) {
    s.selectedDoorId = id;
    s.focusSelector = '[data-act="import-select-door"][data-id="' + id + '"]';
    render();
  }

  function startMoveDoor(id) {
    if (!s.doors.some(door => door.id === id)) return;
    s.movingDoorId = id;
    s.selectedDoorId = id;
    s.mode = 'mark';
    s.inlineError = null;
    render();
  }

  function deleteDoor(id) {
    s.doors = s.doors.filter(door => door.id !== id);
    if (s.selectedDoorId === id) s.selectedDoorId = null;
    if (s.movingDoorId === id) s.movingDoorId = null;
    render();
  }

  function autoBindDoors() {
    const devices = floorDevices();
    const used = new Set(s.doors.map(door => door.deviceId).filter(Boolean));
    const available = devices.filter(device => !used.has(device.id));
    let index = 0;
    for (const door of s.doors) {
      if (door.deviceId) continue;
      if (!available[index]) break;
      door.deviceId = available[index].id;
      index += 1;
    }
    s.inlineError = null;
    render();
  }

  function saveDraft() {
    if (!s.importId || !s.coordinateSystem) {
      s.inlineError = { code: 'COORDINATES_REQUIRED', title: '缺少坐标配置', message: '请重新分析或手工校对以获取归一化楼层坐标。' };
      render();
      return;
    }
    if (!s.doors.length) {
      s.inlineError = { code: 'POINTS_MISSING', title: '缺少梯门点位', message: '至少需要标记一个梯门点位，才能保存草稿。' };
      render();
      return;
    }
    const unbound = s.doors.filter(door => !door.deviceId);
    if (unbound.length) {
      s.inlineError = { code: 'BINDING_MISSING', title: '仍有梯门未绑定设备', message: '请为每个梯门点位选择一个同楼层设备；未绑定 ' + unbound.length + ' 个。' };
      render();
      return;
    }
    api('/' + encodeURIComponent(s.buildingId) + '/' + encodeURIComponent(s.floorId) + '/draft', {
      method: 'PUT',
      body: {
        baseVersion: s.baseVersion,
        importId: s.importId,
        imageVersion: s.imageVersion,
        coordinateSystem: s.coordinateSystem,
        shapes: s.shapes,
        doors: s.doors.map(door => ({ id: door.id, label: door.label, u: door.u, v: door.v, deviceId: door.deviceId }))
      }
    }).then(data => {
      s.draft = data.draft;
      s.approvalStatus = data.draft.approvalStatus;
      s.currentVersion = data.publishedVersion;
      const floor = currentFloor();
      if (floor) floor.draft = data.draft;
      s.stage = 'draft';
      s.error = null;
      s.inlineError = null;
      s.notice = null;
      render();
    }).catch(error => {
      s.inlineError = { code: error.code, title: '保存草稿失败', message: error.message };
      s.error = error;
      render();
    });
  }

  function submitApproval() {
    api('/' + encodeURIComponent(s.buildingId) + '/' + encodeURIComponent(s.floorId) + '/draft/submit', {
      method: 'POST', body: {}
    }).then(data => {
      s.draft = data.draft;
      s.approvalStatus = data.draft.approvalStatus;
      const floor = currentFloor();
      if (floor) floor.draft = data.draft;
      s.inlineError = null;
      s.notice = '草稿已提交审批。';
      render();
    }).catch(error => {
      s.inlineError = { code: error.code, title: '提交审批失败', message: error.message };
      render();
    });
  }

  function approveDraft() {
    api('/' + encodeURIComponent(s.buildingId) + '/' + encodeURIComponent(s.floorId) + '/draft/approve', {
      method: 'POST', body: {}
    }).then(data => {
      s.draft = data.draft;
      s.approvalStatus = data.draft.approvalStatus;
      const floor = currentFloor();
      if (floor) floor.draft = data.draft;
      s.inlineError = null;
      s.notice = '地图管理员已审批通过。';
      render();
    }).catch(error => {
      s.inlineError = { code: error.code, title: '审批失败', message: error.message };
      render();
    });
  }

  function startPublish() {
    if (s.approvalStatus !== 'approved') return;
    if (s.role !== 'map-admin') {
      s.publishKey = uid('publish');
      api('/' + encodeURIComponent(s.buildingId) + '/' + encodeURIComponent(s.floorId) + '/publish', {
        method: 'POST',
        headers: { 'Idempotency-Key': s.publishKey },
        body: { baseVersion: s.baseVersion }
      }).catch(error => {
        if (error.code === 'FORBIDDEN') {
          s.error = { code: error.code, message: error.message };
          s.stage = 'publish_permission_required';
          s.focusSelector = '[data-act="import-return-draft"]';
          render();
        } else {
          handlePublishFailure(error);
        }
      });
      return;
    }
    s.publishKey = uid('publish');
    s.error = null;
    s.inlineError = null;
    s.stage = 'publish_confirm';
    render();
  }

  function handlePublishFailure(error) {
    if (error.code === 'VERSION_CONFLICT') {
      const details = error.details || {};
      s.conflict = details;
      s.currentVersion = details.currentVersion ?? s.currentVersion;
      s.stage = 'publish_conflict';
      s.error = null;
      s.focusSelector = '[data-act="import-review-conflict"]';
      render();
      return;
    }
    if (error.code === 'FORBIDDEN') {
      s.error = { code: error.code, message: error.message };
      s.stage = 'publish_permission_required';
      render();
      return;
    }
    if (error.code === 'APPROVAL_REQUIRED') {
      s.stage = 'draft';
      s.inlineError = { code: error.code, title: '需要审批', message: error.message };
      render();
      return;
    }
    s.inlineError = { code: error.code, title: '发布失败', message: error.message };
    render();
  }

  function confirmPublish() {
    if (!s.publishKey) s.publishKey = uid('publish');
    api('/' + encodeURIComponent(s.buildingId) + '/' + encodeURIComponent(s.floorId) + '/publish', {
      method: 'POST',
      headers: { 'Idempotency-Key': s.publishKey },
      body: { baseVersion: s.baseVersion }
    }).then(data => {
      const floor = currentFloor();
      s.published = data.published;
      s.currentVersion = data.publishedVersion;
      s.baseVersion = data.publishedVersion;
      s.draft = null;
      s.approvalStatus = null;
      s.stage = 'published';
      s.error = null;
      s.inlineError = null;
      s.notice = null;
      s.conflict = null;
      if (floor) {
        floor.publishedVersion = data.publishedVersion;
        floor.published = data.published;
        floor.draft = null;
      }
      render();
    }).catch(handlePublishFailure);
  }

  function reviewConflict() {
    const details = s.conflict || {};
    s.currentVersion = details.currentVersion ?? s.currentVersion;
    s.baseVersion = s.currentVersion;
    s.approvalStatus = 'draft';
    if (s.draft) {
      s.draft.baseVersion = s.baseVersion;
      s.draft.approvalStatus = 'draft';
    }
    s.conflict = null;
    s.error = null;
    s.inlineError = null;
    s.notice = '已以最新发布版本 v' + s.currentVersion + ' 作为草稿基础，请复核后重新保存并审批。';
    s.stage = 'review';
    render();
  }

  function simulateConcurrentPublish() {
    api('/' + encodeURIComponent(s.buildingId) + '/' + encodeURIComponent(s.floorId) + '/simulate-publish', {
      method: 'POST', body: {}
    }).then(data => {
      s.currentVersion = data.publishedVersion;
      s.latestPublished = data.published;
      const floor = currentFloor();
      if (floor) {
        floor.publishedVersion = data.publishedVersion;
        floor.published = data.published;
      }
      s.notice = '已模拟另一管理员发布 v' + data.publishedVersion + '；当前草稿仍基于 v' + s.baseVersion + '。';
      s.inlineError = null;
      render();
    }).catch(error => {
      s.inlineError = { code: error.code, title: '模拟发布失败', message: error.message };
      render();
    });
  }

  function viewPublished() {
    const floor = currentFloor();
    if (!floor?.published) return;
    s.published = floor.published;
    s.currentVersion = floor.publishedVersion;
    s.baseVersion = floor.publishedVersion;
    s.stage = 'published';
    s.error = null;
    s.inlineError = null;
    s.notice = null;
    s.conflict = null;
    render();
  }

  function openExportPreview() {
    api('/' + encodeURIComponent(s.buildingId) + '/' + encodeURIComponent(s.floorId) + '/export').then(data => {
      s.exportData = data;
      s.stage = 'export_preview';
      s.inlineError = null;
      render();
    }).catch(error => {
      s.inlineError = { code: error.code, title: '导出失败', message: error.message };
      render();
    });
  }

  function downloadExport() {
    if (!s.exportData) return;
    const body = JSON.stringify(s.exportData, null, 2);
    const blob = new Blob([body], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'rapideloop-' + s.buildingId + '-' + s.floorId + '-v' + s.exportData.version + '.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const actions = {
    'import-retry-load': () => loadInitial(),
    'import-retry-upload': () => beginUpload(),
    'import-abort-upload': () => abortUpload(),
    'import-retry-analyze': () => analyzeImport(),
    'import-manual-review': () => enterManualReview(),
    'import-replace-file': () => {
      s.file = null;
      s.failedFile = null;
      s.uploadError = null;
      s.error = null;
      s.inlineError = null;
      s.stage = 'file';
      render();
    },
    'import-repick-file': () => {
      s.file = null;
      s.failedFile = null;
      s.error = null;
      s.stage = 'file';
      render();
    },
    'import-back-scope': () => {
      s.stage = 'scope';
      s.error = null;
      s.inlineError = null;
      s.notice = null;
      s.conflict = null;
      syncTarget();
      render();
    },
    'import-back-published': () => {
      s.stage = 'published';
      s.error = null;
      render();
    },
    'import-next-file': () => {
      s.error = null;
      s.inlineError = null;
      s.notice = null;
      s.stage = 'file';
      render();
    },
    'import-new-import': () => {
      resetWorkState();
      s.stage = 'file';
      render();
    },
    'import-use-sample': button => useSample(button.dataset.sample),
    'import-start-upload': () => beginUpload(),
    'import-open-draft': () => openExistingDraft(),
    'import-mode': button => setMode(button.dataset.value),
    'import-map-click': (button, event) => mapClick(event),
    'import-select-door': button => selectDoor(button.dataset.id),
    'import-move-door': button => startMoveDoor(button.dataset.id),
    'import-delete-door': button => deleteDoor(button.dataset.id),
    'import-bind-auto': () => autoBindDoors(),
    'import-save-draft': () => saveDraft(),
    'import-continue-edit': () => {
      s.stage = 'review';
      s.mode = 'plan';
      s.error = null;
      s.inlineError = null;
      s.notice = null;
      render();
    },
    'import-submit-approval': () => submitApproval(),
    'import-approve': () => approveDraft(),
    'import-publish': () => startPublish(),
    'import-confirm-publish': () => confirmPublish(),
    'import-cancel-publish': () => {
      s.stage = 'draft';
      s.error = null;
      s.inlineError = null;
      s.publishKey = null;
      render();
    },
    'import-simulate-publish': () => simulateConcurrentPublish(),
    'import-review-conflict': () => reviewConflict(),
    'import-return-draft': () => {
      s.stage = 'draft';
      s.error = null;
      s.inlineError = null;
      render();
    },
    'import-view-published': () => viewPublished(),
    'import-export-preview': () => openExportPreview(),
    'import-download-export': () => downloadExport(),
    'import-done': () => panel.close()
  };

  function abortUpload() {
    if (s.stage !== 'uploading') return;
    uploadSeq += 1;
    clearUploadTimer();
    if (uploadController) {
      uploadController.abort();
      uploadController = null;
    }
    s.progress = 0;
    s.stage = 'upload_failed';
    s.uploadError = { code: 'UPLOAD_INTERRUPTED', title: '上传已中断', message: '上传已中断，可通过同一样例重试；旧发布版与已保存草稿保持不变。' };
    s.focusSelector = '[data-act="import-retry-upload"]';
    render();
  }

  function handleChange(event) {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.id === 'import-role') {
      const previous = s.role;
      setDemoRole(target.value);
      s.role = demoRole;
      if (typeof window.render === 'function') window.render();
      const crossesViewer = (previous === 'viewer') !== (s.role === 'viewer');
      if (crossesViewer) {
        const wasEditing = s.stage !== 'scope';
        resetWorkState();
        s.stage = 'scope';
        s.notice = s.role === 'viewer'
          ? (wasEditing ? '已切换到只读访客：未保存的图档编辑已放弃，仅可查看已发布图档。' : null)
          : '已切换到' + currentActor().label + '，可查看草稿并继续图档导入。';
        loadInitial();
        return;
      }
      render();
      return;
    }
    if (target.id === 'import-building') {
      const building = s.registry?.buildings.find(item => item.id === target.value);
      if (!building) return;
      s.buildingId = building.id;
      s.floorId = building.floors[0]?.id || null;
      s.stage = 'scope';
      resetWorkState();
      s.stage = 'scope';
      syncTarget();
      s.focusSelector = '#import-building';
      render();
      return;
    }
    if (target.id === 'import-floor') {
      s.floorId = target.value;
      s.stage = 'scope';
      resetWorkState();
      s.stage = 'scope';
      syncTarget();
      s.focusSelector = '#import-floor';
      render();
      return;
    }
    if (target.id === 'import-file') {
      const file = target.files?.[0];
      target.value = '';
      if (file) selectFile(file, '本地文件');
      return;
    }
    if (target.matches('[data-bind-door]')) {
      const door = s.doors.find(item => item.id === target.dataset.bindDoor);
      if (door) {
        door.deviceId = target.value || null;
        s.inlineError = null;
        s.focusSelector = '[data-bind-door="' + door.id + '"]';
        render();
      }
      return;
    }
    if (target.matches('[data-door-u]')) {
      const door = s.doors.find(item => item.id === target.dataset.doorU);
      if (door) {
        const value = Number(target.value);
        if (Number.isFinite(value) && value >= 0 && value <= 1) {
          door.u = value;
          s.inlineError = null;
        }
        s.focusSelector = '[data-door-u="' + door.id + '"]';
        render();
      }
      return;
    }
    if (target.matches('[data-door-v]')) {
      const door = s.doors.find(item => item.id === target.dataset.doorV);
      if (door) {
        const value = Number(target.value);
        if (Number.isFinite(value) && value >= 0 && value <= 1) {
          door.v = value;
          s.inlineError = null;
        }
        s.focusSelector = '[data-door-v="' + door.id + '"]';
        render();
      }
    }
  }

  return { open, onClose, actions, handleChange };
})();
