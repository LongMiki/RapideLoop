const { chromium } = require(
  process.env.PLAYWRIGHT_PATH || require('node:path').join(
    require('node:os').homedir(),
    '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'
  )
);
const fs = require('node:fs');
const path = require('node:path');

const base = process.env.RAPIDELOOP_URL || 'http://127.0.0.1:4173/app/';
const apiBase = new URL(base).origin;
const browserPath = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const evidence = path.join(__dirname, 'evidence', `phase2-${stamp}`);
const report = {
  startedAt: new Date().toISOString(),
  base,
  viewport: { width: 1440, height: 900 },
  checks: [],
  measurements: {},
  screenshots: [],
  errors: [],
  expectedNetworkStatuses: [403, 415, 422]
};
fs.mkdirSync(evidence, { recursive: true });

const checks = report.checks;
function check(name, condition, detail = '') {
  checks.push({ name, passed: Boolean(condition), detail });
  if (!condition) throw new Error(`${name}${detail ? ` · ${detail}` : ''}`);
}

async function shot(page, name) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(evidence, name) });
  report.screenshots.push(name);
}

async function waitForState(page, predicate, arg, timeout = 6000) {
  await page.waitForFunction(predicate, arg, { timeout });
}

async function state(page) {
  return page.evaluate(() => {
    const s = window.__rapideloop.getState();
    return {
      mode: s.mode,
      floorId: s.floorId,
      focusedId: s.focusedId,
      selectedId: s.selectedId,
      focusSource: s.focusSource,
      focusHistory: s.focusHistory.map((entry) => ({ ...entry })),
      filters: JSON.parse(JSON.stringify(s.filters)),
      role: s.role,
      theme: s.theme,
      entityCount: Object.keys(s.entityIndex).length,
      entityKeys: Object.keys(s.entityIndex)
    };
  });
}

async function telemetry(page) {
  return page.evaluate(() => window.__rapideloop.getTelemetry());
}

async function waitForMove(page, before, timeout = 5000) {
  await page.waitForFunction((counter) => {
    const telemetry = window.__rapideloop.getTelemetry();
    return telemetry.moveCounter > counter && telemetry.lastMove && telemetry.lastMove.endedAt !== undefined;
  }, before, { timeout });
}

async function switchRole(page, label, roleId) {
  await page.locator('.account-chip').click();
  await page.locator('.role-option', { hasText: label }).click();
  await page.waitForFunction((role) => window.__rapideloop.getState().role === role, roleId);
  await page.waitForTimeout(350);
}

async function openSearch(page, query) {
  await page.locator('.command-trigger').click();
  await page.locator('.search-dialog input').fill(query);
  await page.waitForTimeout(250);
}

async function clickSearchResult(page, text, moveBefore = null) {
  await page.locator('.search-result', { hasText: text }).first().click();
  if (moveBefore !== null) await waitForMove(page, moveBefore);
}

async function registryVersion(page, role = 'viewer') {
  return page.evaluate(async (role) => {
    const response = await fetch('/api/maps/registry', { headers: { 'X-Demo-Role': role } });
    const data = await response.json();
    const floor = data.buildings.find((building) => building.id === '12')?.floors.find((item) => item.id === '3F');
    return floor?.publishedVersion ?? 0;
  }, role);
}

(async () => {
  let browser;
  try {
    const reset = await fetch(`${apiBase}/api/maps/reset`, {
      method: 'POST',
      headers: { 'X-Demo-Role': 'map-admin' }
    });
    if (!reset.ok) throw new Error(`地图重置失败：HTTP ${reset.status}`);
    browser = await chromium.launch({ executablePath: browserPath, headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on('pageerror', (error) => report.errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error' && !/Failed to load resource/.test(message.text())) {
        report.errors.push(`console: ${message.text()}`);
      }
    });
    page.on('response', (response) => {
      if (response.status() >= 400 && !report.expectedNetworkStatuses.includes(response.status())) {
        report.errors.push(`response ${response.status()}: ${response.url()}`);
      }
    });

    await page.goto(`${base}#/monitor`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.ops-shell');
    await page.waitForSelector('canvas');
    await page.waitForFunction(() => Boolean(window.__rapideloop?.getCamera?.()));
    await page.waitForTimeout(900);

    // 1. Unified store index and identity / queue defaults.
    const initial = await state(page);
    report.measurements.entityIndexSize = initial.entityCount;
    report.measurements.queueCount = await page.locator('.alert-item').count();
    check('TwinStore 实体索引已归一化', initial.entityCount > 40
      && initial.entityKeys.includes('EL-1203')
      && initial.entityKeys.includes('event:audit-09')
      && initial.entityKeys.includes('floor:2F')
      && initial.entityKeys.includes('1F:space-Vector_22'));
    check('初始演示身份为只读访客', (await page.locator('.account-chip').innerText()).includes('只读访客'));
    check('当班队列保持 4 条地标告警', report.measurements.queueCount === 4
      && (await page.locator('.bell-badge').innerText()) === '4');
    check('新增导入导航项', (await page.locator('.rail-item', { hasText: '导入' }).count()) === 1);
    await shot(page, '01-monitor-light.png');
    await page.locator('.floor-button', { hasText: '3F' }).click();
    await page.waitForTimeout(650);
    check('未接入主场景楼层有明确空态', await page.locator('.map-empty-state').innerText()
      .then((text) => text.includes('3F') && (text.includes('主场景尚未接入') || text.includes('地图尚未发布'))));
    await page.locator('.floor-button', { hasText: '1F' }).click();
    await page.waitForTimeout(650);

    // 2. Search device / floor / event and focus history.
    let moveBefore = (await telemetry(page)).moveCounter;
    await openSearch(page, 'EL-1207');
    await clickSearchResult(page, 'EL-1207', moveBefore);
    await waitForState(page, () => {
      const s = window.__rapideloop.getState();
      return s.focusedId === 'EL-1207' && s.selectedId === 'EL-1207' && s.focusSource === 'search';
    });
    await page.waitForTimeout(300);
    check('搜索设备保留来源并打开设备检查器', (await page.locator('.inspector').getAttribute('data-inspector-state')) === 'device'
      && (await page.locator('.inspector__origin').innerText()).includes('搜索'));

    moveBefore = (await telemetry(page)).moveCounter;
    await openSearch(page, '2F');
    await clickSearchResult(page, '2F · 二层', moveBefore);
    await waitForState(page, () => window.__rapideloop.getState().selectedId === 'floor:2F');
    await page.waitForTimeout(400);
    check('搜索楼层聚焦并打开楼层检查器', (await page.locator('.inspector').getAttribute('data-inspector-state')) === 'floor'
      && (await page.locator('.inspector').innerText()).includes('2F · 二层')
      && (await state(page)).floorId === '2F');

    moveBefore = (await telemetry(page)).moveCounter;
    await openSearch(page, '设备接管');
    await clickSearchResult(page, '设备接管', moveBefore);
    await waitForState(page, () => {
      const s = window.__rapideloop.getState();
      return s.focusedId === 'EL-1203' && Boolean(s.selectedId?.startsWith('event:'));
    });
    await page.waitForTimeout(400);
    check('搜索告警选择事件并保留设备聚焦', (await page.locator('.inspector').getAttribute('data-inspector-state')) === 'event'
      && (await page.locator('.inspector').innerText()).includes('设备接管'));
    check('事件聚焦仍在地图高亮对应设备', (await page.locator('.map-label--device.is-selected').innerText()).includes('03 号客梯'));

    await page.locator('.inspector button[aria-label="返回上一个聚焦上下文"]').click();
    await waitForState(page, () => window.__rapideloop.getState().selectedId === 'floor:2F');
    await page.waitForTimeout(300);
    check('返回上一聚焦上下文', (await page.locator('.inspector').getAttribute('data-inspector-state')) === 'floor'
      && (await state(page)).focusSource === 'search');
    await page.locator('.inspector button[aria-label="返回上一个聚焦上下文"]').click();
    await waitForState(page, () => window.__rapideloop.getState().selectedId === 'EL-1207');
    await page.waitForTimeout(300);
    check('连续返回聚焦历史', (await state(page)).focusedId === 'EL-1207'
      && (await page.locator('.inspector__origin').innerText()).includes('搜索'));

    // 3. Queue cycling and queue interaction.
    await page.locator('.rail-item', { hasText: '总览' }).click();
    await page.waitForTimeout(450);
    await page.locator('.alert-item', { hasText: '03 号客梯' }).click();
    await page.waitForTimeout(650);
    await page.locator('.queue-cycle__btn[aria-label="下一条当班告警"]').click();
    await page.waitForTimeout(700);
    check('循环队列下一步仍按当班序列聚焦', (await state(page)).focusedId === 'EL-1207');
    const autoBefore = (await state(page)).focusedId;
    await page.locator('.queue-cycle__play').click();
    check('循环巡检可启动', (await page.locator('.queue-cycle__play').getAttribute('aria-pressed')) === 'true');
    await page.waitForTimeout(4800);
    const autoAfter = (await state(page)).focusedId;
    check('循环巡检自动轮转到下一条告警', autoAfter !== autoBefore
      && ['EL-1203', 'EL-1207', 'EL-1201', 'EL-1206'].includes(autoAfter));
    await page.locator('.queue-cycle__play').click();
    check('循环巡检可暂停', (await page.locator('.queue-cycle__play').getAttribute('aria-pressed')) === 'false');

    // 4. Map selection reverse-lookup in the event flow.
    await page.locator('.alert-item', { hasText: '03 号客梯' }).click();
    await page.waitForTimeout(650);
    await page.locator('.map-label--device', { hasText: '03 号客梯' }).click();
    await page.waitForTimeout(650);
    check('地图点击设备保留 map 来源', (await state(page)).focusSource === 'map');
    const expectedLogCount = await page.evaluate(() => Object.values(window.__rapideloop.getState().entityIndex)
      .filter((entity) => entity.kind === 'event' && entity.event?.deviceId === 'EL-1203').length);
    await page.locator('.rail-item', { hasText: '事件' }).click();
    await page.waitForTimeout(550);
    await page.locator('.log-focus-banner').waitFor();
    check('地图选中反查日志自动收窄', (await page.locator('.log-row').count()) === expectedLogCount
      && (await page.locator('.log-panel .filter-summary').innerText()).includes('EL-1203'));
    check('事件流包含时间轴轨道', (await page.locator('.log-row__rail').count()) === expectedLogCount);
    await shot(page, '02-logs-map-link.png');
    await page.locator('.log-panel .filter-summary__clear').click();
    await page.waitForTimeout(250);
    check('清除反查筛选恢复完整事件流', (await page.locator('.log-row').count()) === 16);
    await page.locator('.log-row', { hasText: '设备接管' }).click();
    await page.waitForTimeout(650);
    check('日志点击选中事件并定位设备', (await page.locator('.inspector').getAttribute('data-inspector-state')) === 'event'
      && (await state(page)).focusedId === 'EL-1203');

    // 5. Analysis cross-filter: severity + floor + brushed time window.
    await page.locator('.rail-item', { hasText: '分析' }).click();
    await page.waitForTimeout(550);
    await page.locator('.analysis-filter-line', { hasText: '等级' }).locator('.severity-filter-chip', { hasText: 'Ⅱ' }).click();
    await page.locator('.analysis-filter-line', { hasText: '楼层' }).locator('.severity-filter-chip', { hasText: '2F' }).click();
    const track = page.locator('.time-brush__track');
    const trackBox = await track.boundingBox();
    await page.mouse.move(trackBox.x + trackBox.width * 0.5, trackBox.y + trackBox.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(trackBox.x + trackBox.width * 0.78, trackBox.y + trackBox.height * 0.5, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(450);
    const brushed = await state(page);
    report.measurements.filtersAfterBrush = brushed.filters;
    check('等级筛选写入共享状态', brushed.filters.severities.includes(2));
    check('楼层筛选写入共享状态', brushed.filters.floors.includes('2F'));
    check('刷选图表写入共享时间窗', brushed.filters.timeWindow !== null
      && brushed.filters.timeWindow.from >= 9 * 60 + 45
      && brushed.filters.timeWindow.to <= 9 * 60 + 70 + 2);
    check('共享筛选摘要可见', (await page.locator('.filter-summary').innerText()).includes('等级 2'));
    check('刷选图表出现选区覆盖', (await page.locator('.time-brush__selection').count()) === 1);
    await page.locator('.analysis-device-select').selectOption('EL-1207');
    await page.waitForTimeout(250);
    check('设备筛选进入同一筛选集', (await state(page)).filters.deviceIds.includes('EL-1207'));
    await page.locator('.analysis-device-select').selectOption('');
    await page.waitForTimeout(200);
    check('分析联动设备列表显示 2 台匹配设备', (await page.locator('.analysis-match').count()) === 2);
    await shot(page, '03-analysis-filters.png');
    await page.locator('.rail-item', { hasText: '设备' }).click();
    await page.waitForTimeout(450);
    check('设备列表读取同一筛选', (await page.locator('.device-row').count()) === 2);
    await page.locator('.rail-item', { hasText: '事件' }).click();
    await page.waitForTimeout(450);
    check('事件流读取同一筛选', (await page.locator('.log-row').count()) === 2);
    await page.locator('.rail-item', { hasText: '总览' }).click();
    await page.waitForTimeout(500);
    check('地图显示共享筛选提示', (await page.locator('.map-filter-chip').innerText()).includes('筛选 3'));
    await page.locator('.map-filter-chip button').click();
    await page.waitForTimeout(350);
    check('地图可清除共享筛选', (await page.locator('.map-filter-chip').count()) === 0
      && (await state(page)).filters.severities.length === 0
      && (await state(page)).filters.timeWindow === null);

    // 6. Device dense table as a secondary view.
    await page.locator('.rail-item', { hasText: '设备' }).click();
    await page.waitForTimeout(450);
    check('设备索引维持 16 台紧凑列表', (await page.locator('.device-row').count()) === 16);
    await page.locator('.panel-icon-button').click();
    await page.locator('.dense-table-dialog').waitFor();
    await page.waitForTimeout(300);
    check('密集表格显示全部 16 台设备', (await page.locator('.dense-table tbody tr').count()) === 16
      && (await page.locator('.dense-table th').count()) === 9);
    await shot(page, '04-device-dense-table.png');
    await page.locator('.dense-table tbody tr', { hasText: 'EL-1208' }).click();
    await waitForState(page, () => window.__rapideloop.getState().selectedId === 'EL-1208');
    await page.waitForTimeout(500);
    check('表格行选择回到地图检查器', (await page.locator('.dense-table-dialog').count()) === 0
      && (await page.locator('.inspector').getAttribute('data-inspector-state')) === 'device');

    // 7. Permissions: role switch and server-side denial / allow visualization.
    await page.locator('.rail-item', { hasText: '权限' }).click();
    await page.waitForTimeout(450);
    check('权限页三角色矩阵保持', (await page.locator('.role-card').count()) === 3
      && (await page.locator('.permission-row').count()) === 10);
    await page.locator('.permission-probe button').click();
    await page.locator('.guard-result').waitFor();
    check('只读访客发布守卫被服务端拒绝', (await page.locator('.guard-result').getAttribute('data-guard-result')) === 'denied'
      && (await page.locator('.guard-result').innerText()).includes('FORBIDDEN')
      && (await page.locator('.guard-result').innerText()).includes('只读访客'));
    await shot(page, '05-permissions-denied.png');
    await page.locator('.role-card', { hasText: '地图管理员' }).click();
    await waitForState(page, () => window.__rapideloop.getState().role === 'map-admin');
    await page.waitForTimeout(350);
    await page.locator('.permission-probe button').click();
    await page.waitForTimeout(500);
    check('地图管理员发布守卫通过', (await page.locator('.guard-result').getAttribute('data-guard-result')) === 'allowed'
      && (await page.locator('.guard-result').innerText()).includes('通过'));
    await shot(page, '06-permissions-allowed.png');
    await switchRole(page, '值班调度', 'duty');
    await page.locator('.permission-probe select').selectOption('saveSettings');
    await page.locator('.permission-probe button').click();
    await page.waitForTimeout(500);
    check('值班保存配置守卫通过且无数据变更', (await page.locator('.guard-result').getAttribute('data-guard-result')) === 'allowed'
      && (await page.locator('.guard-result').innerText()).includes('未变更'));

    // 8. Settings: grouped controls, before/after, audit timeline, drill.
    await page.locator('.rail-item', { hasText: '设置' }).click();
    await page.waitForTimeout(550);
    check('设置页四行分组配置可见', (await page.locator('.settings-row').count()) === 4
      && (await page.locator('.settings-group').count()) === 2
      && (await page.locator('.drill-card').count()) === 1);
    const soundRow = page.locator('.settings-row', { hasText: '声音提示' });
    await soundRow.locator('.setting-toggle').click();
    await page.waitForTimeout(250);
    check('配置修改出现前后差异', (await page.locator('.settings-diff__row').count()) >= 1);
    const auditBefore = await page.locator('.audit-entry').count();
    await page.locator('.settings-actions button', { hasText: '保存配置' }).click();
    await page.locator('.settings-notice').waitFor();
    await page.waitForTimeout(350);
    check('配置保存写入服务端并更新审计', (await page.locator('.settings-notice').innerText()).includes('审计')
      && (await page.locator('.audit-entry').count()) > auditBefore
      && (await page.locator('.audit-entry__diff').count()) > 0);
    const drillButton = page.locator('.drill-card button');
    const drillWasActive = (await page.locator('.drill-card').getAttribute('class')).includes('is-active');
    await drillButton.click();
    await page.waitForTimeout(450);
    check('告警演练可切换状态', ((await page.locator('.drill-card').getAttribute('class')).includes('is-active')) !== drillWasActive);
    await drillButton.click();
    await page.waitForTimeout(450);
    check('告警演练可恢复状态', ((await page.locator('.drill-card').getAttribute('class')).includes('is-active')) === drillWasActive);
    await shot(page, '07-settings.png');
    await switchRole(page, '只读访客', 'viewer');
    await page.locator('.permission-banner').waitFor();
    check('设置页无权限只读状态', (await page.locator('.settings-groups').evaluate((element) => element.disabled))
      && (await page.locator('.settings-actions').count()) === 0);

    // 9. Import workspace: permission, original image + candidates + 3D + inspector, full chain.
    await page.locator('.rail-item', { hasText: '导入' }).click();
    await page.waitForSelector('.import-workspace');
    await page.waitForTimeout(650);
    check('只读访客导入样例被禁用', (await page.locator('.import-regression-select').isDisabled())
      && (await page.locator('.import-inline-alert.is-permission').innerText()).includes('只读访客'));
    await shot(page, '08-import-permission.png');
    await switchRole(page, '值班调度', 'duty');
    await page.locator('.import-regression-select').waitFor();
    const beforePublish = await registryVersion(page);
    await page.locator('.import-regression-select').selectOption({ label: '正常 PNG' });
    await waitForState(page, () => window.__rapideloop.getState() && document.querySelector('.import-workspace')?.getAttribute('data-workflow') === 'review');
    await page.waitForTimeout(300);
    check('导入工作区同屏显示原图与候选', (await page.locator('.import-image-frame img').count()) === 1
      && (await page.locator('.import-candidate').count()) === 4);
    check('导入工作区显示三维预览与检查器', (await page.locator('.import-preview-canvas canvas').count()) === 1
      && (await page.locator('.import-inspector').innerText()).includes('梯门 A'));
    await shot(page, '09-import-candidates.png');
    await page.locator('.import-workflow__actions button', { hasText: '保存草稿' }).click();
    await waitForState(page, () => document.querySelector('.import-workspace')?.getAttribute('data-workflow') === 'draft');
    await page.waitForTimeout(300);
    await page.locator('.import-workflow__actions button', { hasText: '提交审批' }).click();
    await waitForState(page, () => document.querySelector('.import-workspace')?.getAttribute('data-workflow') === 'pending');
    await page.waitForTimeout(300);
    check('值班提交后被待审批锁定', await page.locator('.import-workflow__actions button', { hasText: '审批通过' }).isDisabled());
    await switchRole(page, '地图管理员', 'map-admin');
    await page.locator('.import-workflow__actions button', { hasText: '审批通过' }).click();
    await waitForState(page, () => document.querySelector('.import-workspace')?.getAttribute('data-workflow') === 'approved');
    await page.waitForTimeout(350);
    await page.locator('.import-workflow__actions button', { hasText: '发布地图' }).click();
    await waitForState(page, () => document.querySelector('.import-workspace')?.getAttribute('data-workflow') === 'published');
    await page.waitForTimeout(500);
    const afterPublish = await registryVersion(page, 'map-admin');
    report.measurements.importVersion = { before: beforePublish, after: afterPublish };
    check('导入链路完成保存/提交/审批/发布', (await page.locator('.import-status-chip').innerText()).includes('已发布')
      && (await page.locator('.import-published').innerText()).includes('主监控地图仍显示')
      && afterPublish === beforePublish + 1);
    await shot(page, '10-import-published.png');
    await page.locator('.import-workflow__actions button', { hasText: '继续导入新版本' }).click();
    await waitForState(page, () => document.querySelector('.import-workspace')?.getAttribute('data-workflow') === 'idle');
    await page.waitForTimeout(350);
    await page.locator('.import-regression-select').selectOption({ label: '不支持文件' });
    await page.locator('.import-inline-alert.is-error').waitFor();
    check('不支持文件保留上传失败状态', (await page.locator('.import-inline-alert.is-error').innerText()).includes('不支持')
      && (await page.locator('.import-inline-alert.is-error').innerText()).includes('UNSUPPORTED_FILE'));
    await page.locator('.import-regression-select').selectOption({ label: '点位缺失' });
    await page.locator('.import-inline-alert.is-warning').waitFor();
    check('点位缺失进入人工校对并显示标记层', (await page.locator('.import-inline-alert.is-warning').innerText()).includes('点位缺失')
      && (await page.locator('.import-candidate').count()) === 2
      && (await page.locator('.import-mark-layer').count()) === 1);
    const imageBox = await page.locator('.import-image-frame').boundingBox();
    await page.mouse.click(imageBox.x + imageBox.width * 0.55, imageBox.y + imageBox.height * 0.62);
    await page.waitForTimeout(500);
    check('人工标记梯门加入候选', (await page.locator('.import-candidate').count()) === 3
      && (await page.locator('.import-candidate', { hasText: '梯门 A' }).count()) === 1);
    await shot(page, '11-import-manual-mark.png');
    await page.locator('.import-regression-select').selectOption({ label: '识别失败' });
    await page.locator('.import-inline-alert.is-warning').waitFor();
    check('结构识别失败保留原图并提示', (await page.locator('.import-inline-alert.is-warning').innerText()).includes('结构识别失败')
      && (await page.locator('.import-candidate').count()) === 0);
    await shot(page, '12-import-recognition-failed.png');
    await page.locator('.import-file-button input').setInputFiles(path.resolve(__dirname, '../output/S3/product/samples/12-3F-normal.png'));
    await page.locator('.import-candidate').first().waitFor();
    await page.waitForFunction(() => document.querySelector('.import-workspace')?.getAttribute('data-import-phase') === 'review', { timeout: 60000 });
    check('本地 PNG 文件进入通用识别管线并完成解析',
      (await page.locator('.import-workspace').getAttribute('data-analysis-pipeline')) === 'worker'
      && (await page.locator('.import-candidate').count()) === 8);

    // 10. Theme toggle and reload persistence.
    const themePage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await themePage.goto(`${base}#/monitor`, { waitUntil: 'networkidle' });
    await themePage.waitForSelector('.ops-shell');
    await themePage.waitForTimeout(700);
    const lightBackground = await themePage.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await themePage.locator('.topbar-icon[aria-label="切换到深色主题"]').click();
    await themePage.waitForTimeout(400);
    const darkBackground = await themePage.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check('深浅主题可切换', (await themePage.evaluate(() => document.documentElement.dataset.theme)) === 'dark'
      && lightBackground !== darkBackground);
    await shot(themePage, '13-monitor-dark.png');
    await themePage.reload({ waitUntil: 'networkidle' });
    await themePage.waitForTimeout(500);
    check('深色主题刷新后保留', (await themePage.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
    await themePage.close();

    // 11. Loading and failure states in an isolated page.
    const failurePage = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await failurePage.route('**/api/settings', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await failurePage.goto(`${base}#/settings`, { waitUntil: 'domcontentloaded' });
    await failurePage.waitForSelector('.ops-shell');
    await failurePage.waitForSelector('.settings-panel');
    check('设置读取期间显示加载骨架', (await failurePage.locator('.settings-panel .panel-skeleton').count()) === 1);
    await failurePage.waitForSelector('.settings-row');
    await failurePage.unroute('**/api/settings');
    await failurePage.route('**/api/settings', (route) => route.abort());
    await failurePage.reload({ waitUntil: 'domcontentloaded' });
    await failurePage.waitForSelector('.ops-shell');
    await failurePage.waitForSelector('.settings-panel .panel-empty');
    check('设置读取失败显示错误与重试', (await failurePage.locator('.settings-panel .panel-empty').innerText()).includes('设置读取失败'));
    await failurePage.unroute('**/api/settings');
    await failurePage.locator('.settings-panel .panel-action', { hasText: '重试' }).click();
    await failurePage.waitForSelector('.settings-row');
    check('设置读取失败后可重试恢复', (await failurePage.locator('.settings-row').count()) === 4);
    await failurePage.close();

    report.finishedAt = new Date().toISOString();
    report.passed = checks.every((item) => item.passed);
    report.checkCount = checks.length;
  } catch (error) {
    report.passed = false;
    report.error = error instanceof Error ? error.stack || error.message : String(error);
  } finally {
    if (browser) await browser.close();
    report.checks = checks;
    fs.writeFileSync(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2));
    if (report.passed) {
      console.log(`PASS ${checks.length} checks · evidence ${evidence}`);
    } else {
      console.error(`FAIL ${checks.filter((item) => item.passed).length}/${checks.length} checks · evidence ${evidence}`);
      console.error(report.error || report.errors.join('\n'));
      process.exitCode = 1;
    }
  }
})();
