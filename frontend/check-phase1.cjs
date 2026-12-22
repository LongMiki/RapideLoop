const { chromium } = require(
  process.env.PLAYWRIGHT_PATH || require('node:path').join(
    require('node:os').homedir(),
    '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'
  )
);
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const THREE = require('three');
const geometryDocument = require('./public/data/twin-building.json');

const base = process.env.RAPIDELOOP_URL || 'http://127.0.0.1:4173/app/';
const apiBase = new URL(base).origin;
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const evidence = path.join(__dirname, 'evidence', `phase1-${stamp}`);
const browserPath = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const report = {
  startedAt: new Date().toISOString(),
  base,
  viewport: { width: 1440, height: 810 },
  checks: [],
  measurements: {},
  screenshots: [],
  errors: [],
  notes: []
};

fs.mkdirSync(evidence, { recursive: true });
const checks = [];
function check(name, condition, detail = '') {
  checks.push({ name, passed: Boolean(condition), detail });
  if (!condition) throw new Error(`${name}${detail ? ` · ${detail}` : ''}`);
}

async function shot(page, name) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(evidence, name) });
  report.screenshots.push(name);
}

async function getState(page) {
  return page.evaluate(() => {
    const state = window.__rapideloop.getState();
    return {
      mode: state.mode,
      floorId: state.floorId,
      floorView: state.floorView,
      focusedId: state.focusedId,
      selectedId: state.selectedId,
      layers: { ...state.layers },
      timePreset: state.timePreset,
      historyMode: state.historyMode
    };
  });
}

async function getTelemetry(page) {
  return page.evaluate(() => window.__rapideloop.getTelemetry());
}

async function getCamera(page) {
  return page.evaluate(() => window.__rapideloop.getCamera());
}

async function waitForMove(page, beforeCounter, timeout = 5000) {
  await page.waitForFunction((before) => {
    const telemetry = window.__rapideloop.getTelemetry();
    return telemetry.moveCounter > before && telemetry.lastMove && telemetry.lastMove.endedAt !== undefined;
  }, beforeCounter, { timeout });
}

async function waitForBridge(page) {
  await page.locator('.ops-shell').waitFor();
  await page.locator('canvas').waitFor();
  await page.waitForFunction(() => window.__rapideloop && window.__rapideloop.getCamera && window.__rapideloop.getCamera());
}

async function assertSameRefs(page, label) {
  const same = await page.evaluate(() => {
    const refs = window.__phase1Refs;
    return Boolean(
      refs &&
      refs.root === document.getElementById('root') &&
      refs.shell === document.querySelector('.ops-shell') &&
      refs.stage === document.querySelector('.map-stage') &&
      refs.canvas === document.querySelector('canvas') &&
      document.contains(refs.canvas)
    );
  });
  check(`不整页重绘：${label}`, same);
}

async function assertSafeFocus(page, label) {
  const result = await page.evaluate(() => {
    const telemetry = window.__rapideloop.getTelemetry().lastMove;
    const focusScreen = telemetry?.focusScreen;
    const canvas = document.querySelector('canvas').getBoundingClientRect();
    if (!focusScreen) return { ok: false, reason: 'missing focusScreen' };
    const x = canvas.left + focusScreen.x;
    const y = canvas.top + focusScreen.y;
    const blockers = [...document.querySelectorAll('.context-panel,.floor-rail,.map-tools,.mode-switch,.source-chip,.rescue-route-chip')]
      .map((element) => ({ className: String(element.className), rect: element.getBoundingClientRect() }))
      .filter(({ rect }) => x >= rect.left - 6 && x <= rect.right + 6 && y >= rect.top - 6 && y <= rect.bottom + 6)
      .map(({ className }) => className);
    return {
      ok: x >= canvas.left && x <= canvas.right && y >= canvas.top && y <= canvas.bottom && blockers.length === 0,
      x,
      y,
      canvas: { left: canvas.left, top: canvas.top, right: canvas.right, bottom: canvas.bottom },
      blockers
    };
  });
  check(`安全区避让：${label}`, result.ok, JSON.stringify(result));
}

async function waitForState(page, predicate, arg, timeout = 6000) {
  await page.waitForFunction(predicate, arg, { timeout });
}

function projectPoint(cameraDebug, canvas, x, y, z) {
  const perspective = new THREE.PerspectiveCamera(cameraDebug.fov, canvas.width / canvas.height, 0.1, 700);
  perspective.position.fromArray(cameraDebug.position);
  perspective.up.set(0, cameraDebug.mode === 'plan' ? 0 : 1, cameraDebug.mode === 'plan' ? -1 : 0);
  perspective.lookAt(new THREE.Vector3(...cameraDebug.target));
  perspective.updateMatrixWorld(true);
  perspective.updateProjectionMatrix();
  const projected = new THREE.Vector3(x, y, z).project(perspective);
  return {
    x: canvas.x + ((projected.x + 1) / 2) * canvas.width,
    y: canvas.y + ((1 - projected.y) / 2) * canvas.height
  };
}

async function main() {
  const reset = await fetch(`${apiBase}/api/maps/reset`, {
    method: 'POST',
    headers: { 'X-Demo-Role': 'map-admin' }
  });
  if (!reset.ok) throw new Error(`地图重置失败：HTTP ${reset.status}`);
  const browser = await chromium.launch({ executablePath: browserPath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 810 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => { errors.push(`pageerror: ${error.message}`); });
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });
  page.on('requestfailed', (request) => { errors.push(`request: ${request.url()} · ${request.failure()?.errorText || 'failed'}`); });
  page.on('response', (response) => {
    if (response.status() >= 400) console.error(`HTTP ${response.status()} ${response.url()}`);
  });

  try {
    await page.goto(base, { waitUntil: 'networkidle' });
    await waitForBridge(page);
    await page.waitForTimeout(900);
    await page.waitForFunction(() => window.__rapideloop.getTelemetry().rollingFps > 0);
    const initial = await getState(page);
    report.measurements.initial = {
      state: initial,
      fps: await page.evaluate(() => window.__rapideloop.getTelemetry().rollingFps),
      camera: await getCamera(page)
    };
    check('初始楼层为 1F', initial.floorId === '1F');
    check('初始模式为 3D', initial.mode === '3d');
    check('初始范围单层', initial.floorView === 'single');
    check('初始无选中', initial.selectedId === null && initial.focusedId === null);
    check('初始 URL 含范围', page.url().includes('building=12') && page.url().includes('floor=1F') && page.url().includes('mode=3d'));
    check('检查器初始概览', (await page.locator('.inspector').getAttribute('data-inspector-state')) === 'overview');
    check('旧前端入口保留', await page.locator('a[href="/output/S3/"]').count() === 1);
    check('地图来源标注可见', (await page.locator('.source-chip').innerText()).includes('Figma 1F'));
    check('画布唯一', await page.locator('canvas').count() === 1);
    check('首屏无横向溢出', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    check('首屏无纵向溢出', await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight));
    check('初始严重度标签可见', (await page.locator('.map-label--device:visible').allTextContents()).some((text) => text.includes('03 号客梯')));
    await page.evaluate(() => {
      window.__phase1Refs = {
        root: document.getElementById('root'),
        shell: document.querySelector('.ops-shell'),
        stage: document.querySelector('.map-stage'),
        canvas: document.querySelector('canvas')
      };
    });
    await shot(page, '01-initial-1440.png');

    // Responsive check at the other target size.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(700);
    check('1280×720 无横向溢出', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    check('1280×720 壳层仍加载', await page.locator('.ops-shell').count() === 1);
    await shot(page, '02-initial-1280.png');
    await page.setViewportSize({ width: 1440, height: 810 });
    await page.waitForTimeout(800);
    await assertSameRefs(page, '响应式缩放后');

    // Top-bar command trigger and scope popover.
    await page.locator('.command-trigger').click();
    await page.locator('.search-dialog').waitFor();
    check('顶栏命令入口打开搜索', await page.locator('.search-dialog').isVisible());
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.search-dialog'));
    await page.locator('.scope-chip').click();
    await page.locator('.scope-popover').waitFor();
    check('顶栏范围弹层显示园区与楼栋', (await page.locator('.scope-popover').innerText()).includes('云栖园区 · 12 号楼'));
    await page.locator('.scope-floor-grid button', { hasText: '2F' }).click();
    await waitForState(page, () => window.__rapideloop.getState().floorId === '2F');
    await page.waitForTimeout(700);
    check('顶栏范围切换楼层', (await getState(page)).floorId === '2F');
    await page.locator('.scope-chip').click();
    await page.locator('.scope-floor-grid button', { hasText: '1F' }).click();
    await waitForState(page, () => window.__rapideloop.getState().floorId === '1F');
    await page.waitForTimeout(700);
    await assertSameRefs(page, '顶栏范围切换');

    // 3D marker picking: click the ring band of a non-severity device.
    const floor1 = geometryDocument.building.floors.find((floor) => floor.id === '1F');
    const markerDevice = geometryDocument.building.entities.find((entity) => entity.id === 'EL-1205');
    const worldWidth = floor1.coordinateSystem.metric.widthMeters;
    const worldDepth = floor1.coordinateSystem.metric.depthMeters;
    const markerCanvas = await page.locator('.twin-canvas canvas').boundingBox();
    const markerCamera = await getCamera(page);
    const markerPoint = projectPoint(
      markerCamera,
      markerCanvas,
      (markerDevice.geometry.u - 0.5) * worldWidth + 0.44,
      0.05,
      (markerDevice.geometry.v - 0.5) * worldDepth
    );
    const beforeMarkerMove = await getTelemetry(page);
    await page.mouse.click(markerPoint.x, markerPoint.y);
    await waitForMove(page, beforeMarkerMove.moveCounter);
    await waitForState(page, () => window.__rapideloop.getState().selectedId === 'EL-1205');
    await page.waitForTimeout(300);
    check('3D 设备标记可拾取', (await page.locator('.inspector').getAttribute('data-inspector-state')) === 'device');
    check('标记拾取打开对应检查器', (await page.locator('.inspector').innerText()).includes('05 号客梯'));
    await assertSafeFocus(page, '标记拾取 EL-1205');
    await assertSameRefs(page, '标记拾取');

    // Search command: open via shortcut, search a 2F device, press Enter.
    await page.keyboard.press('Control+K');
    await page.locator('.search-dialog').waitFor();
    check('Ctrl+K 打开搜索', await page.locator('.search-dialog').isVisible());
    await page.locator('.search-dialog input').fill('EL-1207');
    await page.locator('.search-result').first().waitFor();
    check('搜索命中设备 EL-1207', (await page.locator('.search-dialog').innerText()).includes('EL-1207 · 07 号客梯'));
    await shot(page, '03-search-dialog.png');
    const focusStart = await page.evaluate(() => performance.now());
    const beforeSearchMove = await getTelemetry(page);
    await page.keyboard.press('Enter');
    await waitForState(page, () => {
      const state = window.__rapideloop.getState();
      return state.focusedId === 'EL-1207' && state.selectedId === 'EL-1207' && state.floorId === '2F';
    });
    const stateAt = await page.evaluate((start) => performance.now() - start, focusStart);
    await waitForMove(page, beforeSearchMove.moveCounter);
    await page.waitForTimeout(350);
    const searchMove = (await getTelemetry(page)).lastMove;
    const afterSearch = await getState(page);
    check('搜索切层到 2F', afterSearch.floorId === '2F');
    check('搜索选中并聚焦 EL-1207', afterSearch.focusedId === 'EL-1207' && afterSearch.selectedId === 'EL-1207');
    check('搜索打开检查器', (await page.locator('.inspector').getAttribute('data-inspector-state')) === 'device' && (await page.locator('.inspector').innerText()).includes('07 号客梯'));
    check('搜索关闭对话', await page.locator('.search-dialog').count() === 0);
    check('搜索聚焦 URL 深链', page.url().includes('floor=2F') && page.url().includes('focus=EL-1207'));
    await assertSameRefs(page, '搜索聚焦');
    await assertSafeFocus(page, '搜索聚焦 EL-1207');
    report.measurements.searchFocus = {
      telemetry: searchMove,
      clickToStateMs: Math.round(stateAt),
      fpsAfter: (await getTelemetry(page)).rollingFps
    };
    check('聚焦由 rAF 过渡完成', searchMove.kind === 'focus' && searchMove.requestedDurationMs === 560 && searchMove.frameCount > 20);
    check('聚焦性能在目标内', searchMove.durationMs < 800 && searchMove.fps >= 30, JSON.stringify({ durationMs: searchMove.durationMs, fps: searchMove.fps }));
    await shot(page, '04-search-focus-1207.png');

    // Queue focus without remounting the shell.
    const beforeQueueMove = await getTelemetry(page);
    await page.locator('.alert-item', { hasText: '01 号客梯' }).click();
    await waitForMove(page, beforeQueueMove.moveCounter);
    await waitForState(page, () => {
      const state = window.__rapideloop.getState();
      return state.focusedId === 'EL-1201' && state.selectedId === 'EL-1201' && state.floorId === '1F';
    });
    await page.waitForTimeout(300);
    await assertSameRefs(page, '队列聚焦');
    await assertSafeFocus(page, '队列聚焦 EL-1201');
    check('队列聚焦打开设备检查器', (await page.locator('.inspector').innerText()).includes('01 号客梯'));

    // Mode transition preserves selection and uses one shared scene.
    const beforeModeMove = await getTelemetry(page);
    await page.getByRole('button', { name: '平面', exact: true }).click();
    await waitForMove(page, beforeModeMove.moveCounter);
    await page.waitForTimeout(300);
    const planState = await getState(page);
    const planCamera = await getCamera(page);
    check('切换到平面模式', planState.mode === 'plan');
    check('平面模式保留选中', planState.selectedId === 'EL-1201');
    check('平面模式保留检查器', (await page.locator('.inspector').innerText()).includes('01 号客梯'));
    check('平面相机窄视场近正俯视', planCamera.fov <= 16 && planCamera.elevationT < 0.05);
    await assertSameRefs(page, '平面模式');
    const modeMove = (await getTelemetry(page)).lastMove;
    report.measurements.plan3dSwitch = { telemetry: modeMove };
    check('平面切换使用共享场景 620ms', modeMove.kind === 'mode' && modeMove.requestedDurationMs === 620);
    await shot(page, '05-plan-mode.png');
    await page.getByRole('button', { name: '立体', exact: true }).click();
    await page.waitForTimeout(750);
    check('切回立体模式', (await getState(page)).mode === '3d');

    // Floor switch keeps selection; all-floors stacks geometry; unpublished floor shows an empty state.
    const beforeFloorMove = await getTelemetry(page);
    await page.locator('.floor-button', { hasText: '2F' }).click();
    await waitForMove(page, beforeFloorMove.moveCounter);
    await waitForState(page, () => window.__rapideloop.getState().floorId === '2F');
    await page.waitForTimeout(300);
    const floorState = await getState(page);
    check('楼层切换', floorState.floorId === '2F' && floorState.floorView === 'single');
    check('楼层切换保留选中', floorState.selectedId === 'EL-1201');
    check('楼层切换保留检查器', (await page.locator('.inspector').innerText()).includes('01 号客梯'));
    await assertSameRefs(page, '楼层切换');
    const beforeAllMove = await getTelemetry(page);
    await page.locator('.floor-button--all').click();
    await waitForMove(page, beforeAllMove.moveCounter);
    await waitForState(page, () => window.__rapideloop.getState().floorView === 'all');
    await page.waitForTimeout(300);
    const allState = await getState(page);
    check('全部楼层为 3D 堆叠', allState.floorView === 'all' && allState.mode === '3d');
    check('全部楼层保留选中', allState.selectedId === 'EL-1201');
    check('全部楼层 URL 无 focus 但保留 inspect', page.url().includes('inspect=EL-1201') && !page.url().includes('focus='));
    await assertSameRefs(page, '全部楼层');
    await shot(page, '06-all-floors.png');
    await page.locator('.floor-button', { hasText: '3F' }).click();
    await page.waitForTimeout(700);
    const emptyState = await getState(page);
    check('3F 保持单层', emptyState.floorId === '3F' && emptyState.floorView === 'single');
    check('未接入主场景楼层有明确空态', await page.locator('.map-empty-state').innerText()
      .then((text) => text.includes('3F') && (text.includes('地图尚未发布') || text.includes('主场景尚未接入'))));
    await shot(page, '07-3f-empty.png');
    await page.locator('.floor-button', { hasText: '1F' }).click();
    await page.waitForTimeout(700);

    // Device route and local filter.
    await page.locator('.rail-item', { hasText: '设备' }).click();
    await page.waitForURL(/#\/devices\?/);
    await page.locator('.device-panel').waitFor();
    await page.waitForTimeout(350);
    check('设备路由保留同一壳层', page.url().includes('#/devices?'));
    await assertSameRefs(page, '进入设备索引');
    check('设备索引包含 16 台设备', await page.locator('.device-row').count() === 16);
    await page.locator('.panel-search input').fill('1205');
    await page.waitForTimeout(150);
    check('设备本地筛选生效', await page.locator('.device-row').count() === 1);
    const beforeListMove = await getTelemetry(page);
    await page.locator('.device-row').first().click();
    await waitForMove(page, beforeListMove.moveCounter);
    await waitForState(page, () => {
      const state = window.__rapideloop.getState();
      return state.focusedId === 'EL-1205' && state.selectedId === 'EL-1205' && state.floorId === '1F';
    });
    await page.waitForTimeout(300);
    check('设备列表聚焦并打开检查器', (await page.locator('.inspector').innerText()).includes('05 号客梯'));
    await assertSameRefs(page, '设备列表聚焦');
    await shot(page, '08-devices-route.png');

    // Logs and analysis route context.
    await page.locator('.rail-item', { hasText: '事件' }).click();
    await page.waitForURL(/#\/logs\?/);
    await page.locator('.log-panel').waitFor();
    const beforeLogMove = await getTelemetry(page);
    await page.locator('.log-row', { hasText: '设备接管' }).click();
    await waitForMove(page, beforeLogMove.moveCounter);
    await waitForState(page, () => {
      const state = window.__rapideloop.getState();
      return state.focusedId === 'EL-1203' && Boolean(state.selectedId?.startsWith('event:'));
    });
    await page.waitForTimeout(250);
    const logInspectorText = await page.locator('.inspector').innerText();
    check('日志聚焦事件并定位设备', logInspectorText.includes('设备接管') && logInspectorText.includes('03 号客梯'));
    await assertSameRefs(page, '日志聚焦');
    await page.locator('.rail-item', { hasText: '分析' }).click();
    await page.waitForURL(/#\/analysis\?/);
    await page.locator('.analysis-panel').waitFor();
    await page.locator('.panel-action', { hasText: '7 日' }).click();
    await page.waitForURL(/time=7d/);
    await page.locator('.week-lens').waitFor();
    check('分析页把 7 日范围写入 URL', page.url().includes('time=7d'));
    await assertSameRefs(page, '分析页');
    await shot(page, '09-analysis-7d.png');

    await page.locator('.rail-item', { hasText: '权限' }).click();
    await page.waitForURL(/#\/permissions\?/);
    await page.locator('.permissions-panel').waitFor();
    check('权限页显示三角色矩阵', await page.locator('.role-card').count() === 3 && await page.locator('.permission-row').count() === 10);
    await page.locator('.rail-item', { hasText: '设置' }).click();
    await page.waitForURL(/#\/settings\?/);
    await page.locator('.settings-panel').waitFor();
    await page.waitForFunction(() => document.querySelectorAll('.settings-row').length === 4);
    check('设置页读取服务端配置', (await page.locator('.settings-panel').innerText()).includes('只读访客'));
    await assertSameRefs(page, '设置页');
    await shot(page, '10-settings-route.png');

    // Return to monitor with clean scope, then camera gestures + keyboard.
    await page.goto(`${base}#/monitor?building=12&floor=1F&mode=3d`, { waitUntil: 'networkidle' });
    await waitForBridge(page);
    await page.waitForTimeout(900);
    const stage = await page.locator('.map-stage').boundingBox();
    const emptyPoint = { x: stage.x + stage.width * 0.58, y: stage.y + stage.height * 0.16 };
    const cameraBeforeOrbit = await getCamera(page);
    await page.mouse.move(emptyPoint.x, emptyPoint.y);
    await page.mouse.down();
    await page.mouse.move(emptyPoint.x + 90, emptyPoint.y + 18, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(650);
    const cameraAfterOrbit = await getCamera(page);
    check('左键拖拽旋转镜头', Math.hypot(
      cameraAfterOrbit.position[0] - cameraBeforeOrbit.position[0],
      cameraAfterOrbit.position[1] - cameraBeforeOrbit.position[1],
      cameraAfterOrbit.position[2] - cameraBeforeOrbit.position[2]
    ) > 2);
    check('旋转时目标点保持', Math.hypot(
      cameraAfterOrbit.target[0] - cameraBeforeOrbit.target[0],
      cameraAfterOrbit.target[1] - cameraBeforeOrbit.target[1],
      cameraAfterOrbit.target[2] - cameraBeforeOrbit.target[2]
    ) < 0.2);
    const distance = (camera) => Math.hypot(camera.position[0] - camera.target[0], camera.position[1] - camera.target[1], camera.position[2] - camera.target[2]);
    const cameraBeforePan = await getCamera(page);
    await page.mouse.move(emptyPoint.x, emptyPoint.y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(emptyPoint.x + 70, emptyPoint.y + 20, { steps: 8 });
    await page.mouse.up({ button: 'right' });
    await page.waitForTimeout(500);
    const cameraAfterPan = await getCamera(page);
    check('右键拖拽平移镜头', Math.hypot(
      cameraAfterPan.target[0] - cameraBeforePan.target[0],
      cameraAfterPan.target[1] - cameraBeforePan.target[1],
      cameraAfterPan.target[2] - cameraBeforePan.target[2]
    ) > 0.2);
    const distanceBeforeWheel = distance(await getCamera(page));
    await page.mouse.move(emptyPoint.x, emptyPoint.y);
    await page.mouse.wheel(0, -360);
    await page.waitForTimeout(600);
    const distanceAfterWheel = distance(await getCamera(page));
    check('滚轮缩放镜头', Math.abs(distanceAfterWheel - distanceBeforeWheel) > 0.3, `${distanceBeforeWheel} → ${distanceAfterWheel}`);
    await page.locator('canvas').focus();
    const cameraBeforeKeyboard = await getCamera(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('+');
    await page.waitForTimeout(350);
    const cameraAfterKeyboard = await getCamera(page);
    check('键盘平移和缩放镜头', Math.hypot(
      cameraAfterKeyboard.target[0] - cameraBeforeKeyboard.target[0],
      cameraAfterKeyboard.target[2] - cameraBeforeKeyboard.target[2]
    ) > 0.1);
    check('键盘“+”缩短距离', distance(cameraAfterKeyboard) < distance(cameraBeforeKeyboard));

    const beforeResetMove = await getTelemetry(page);
    await page.locator('.map-tool-button[aria-label="复位视角"]').click();
    await waitForMove(page, beforeResetMove.moveCounter);
    check('复位视角', (await getCamera(page)).mode === '3d');
    const beforeTopMove = await getTelemetry(page);
    await page.locator('.map-tool-button[aria-label="俯视当前楼层"]').click();
    await waitForMove(page, beforeTopMove.moveCounter);
    await page.waitForTimeout(250);
    const topCamera = await getCamera(page);
    check('俯视按钮进入平面', topCamera.mode === 'plan' && topCamera.elevationT < 0.05);
    await shot(page, '11-top-view.png');
    await page.locator('.map-tool-button[aria-label="适应楼层"]').click();
    await page.waitForTimeout(700);
    check('适应楼层清理聚焦', (await getState(page)).focusedId === null && (await getCamera(page)).mode === 'plan');

    // Room picking + reset + device-label double click.
    await page.goto(`${base}#/monitor?building=12&floor=1F&mode=3d`, { waitUntil: 'networkidle' });
    await waitForBridge(page);
    await page.waitForTimeout(800);
    const room = floor1.spaces.find((space) => space.id === '1F:space-Vector_22');
    const roomU = room.polygon.reduce((sum, point) => sum + point.u, 0) / room.polygon.length;
    const roomV = room.polygon.reduce((sum, point) => sum + point.v, 0) / room.polygon.length;
    const roomCanvas = await page.locator('.twin-canvas canvas').boundingBox();
    const roomCamera = await getCamera(page);
    const roomPoint = projectPoint(
      roomCamera,
      roomCanvas,
      (roomU - 0.5) * worldWidth,
      0.006,
      (roomV - 0.5) * worldDepth
    );
    await page.evaluate(() => {
      window.__phase1Refs = {
        root: document.getElementById('root'),
        shell: document.querySelector('.ops-shell'),
        stage: document.querySelector('.map-stage'),
        canvas: document.querySelector('canvas')
      };
    });
    const beforeRoomMove = await getTelemetry(page);
    await page.mouse.click(roomPoint.x, roomPoint.y);
    await waitForState(page, () => window.__rapideloop.getState().selectedId === '1F:space-Vector_22');
    await waitForMove(page, beforeRoomMove.moveCounter);
    await page.waitForTimeout(300);
    check('房间平面可拾取', (await page.locator('.inspector').getAttribute('data-inspector-state')) === 'space' && (await page.locator('.inspector').innerText()).includes('设备间'));
    await assertSameRefs(page, '房间拾取');
    const beforeRoomResetMove = await getTelemetry(page);
    await page.locator('.map-tool-button[aria-label="复位视角"]').click();
    await waitForMove(page, beforeRoomResetMove.moveCounter);
    await page.waitForTimeout(300);
    check('复位保留房间选中', (await getState(page)).selectedId === '1F:space-Vector_22' && (await page.locator('.inspector').getAttribute('data-inspector-state')) === 'space');
    await page.locator('.map-label--device', { hasText: '03 号客梯' }).dblclick();
    await waitForState(page, () => {
      const state = window.__rapideloop.getState();
      return state.focusedId === 'EL-1203' && state.selectedId === 'EL-1203';
    });
    await page.waitForTimeout(700);
    check('双击设备标签聚焦', (await page.locator('.inspector').innerText()).includes('03 号客梯'));
    await assertSameRefs(page, '双击设备标签聚焦');

    // Selection preservation & history.
    await page.locator('.rail-item', { hasText: '总览' }).click();
    await page.waitForURL(/#\/monitor\?/);
    const beforeHistoryA = await getTelemetry(page);
    await page.locator('.alert-item', { hasText: '07 号客梯' }).click();
    await waitForMove(page, beforeHistoryA.moveCounter);
    await page.waitForTimeout(400);
    const beforeHistoryB = await getTelemetry(page);
    await page.locator('.alert-item', { hasText: '01 号客梯' }).click();
    await waitForMove(page, beforeHistoryB.moveCounter);
    await page.waitForTimeout(400);
    check('两次显式聚焦形成历史', (await getState(page)).focusedId === 'EL-1201');
    await page.goBack();
    await page.waitForTimeout(600);
    check('后退恢复上一个聚焦', (await getState(page)).focusedId === 'EL-1207');
    await page.goForward();
    await page.waitForTimeout(600);
    check('前进恢复最新聚焦', (await getState(page)).focusedId === 'EL-1201');
    await assertSameRefs(page, '浏览器前进后退');

    // Deep link: plan, 2F, focus, non-default layers, 7d.
    const deep = `${base}#/monitor?building=12&floor=2F&mode=plan&focus=EL-1207&inspect=EL-1207&layers=structure,doors,elevators,devices,alarms&time=7d`;
    await page.goto(deep, { waitUntil: 'networkidle' });
    await waitForBridge(page);
    await page.waitForTimeout(1000);
    const deepState = await getState(page);
    const deepCamera = await getCamera(page);
    check('深链恢复楼层/模式/实体/时间', deepState.floorId === '2F' && deepState.mode === 'plan' && deepState.focusedId === 'EL-1207' && deepState.selectedId === 'EL-1207' && deepState.timePreset === '7d');
    check('深链恢复图层', deepState.layers.structure === true && deepState.layers.labels === false && deepState.layers.events === false);
    check('深链直接进入检查器', (await page.locator('.inspector').innerText()).includes('07 号客梯'));
    check('深链相机已是平面', deepCamera.mode === 'plan' && deepCamera.fov <= 16);
    check('深链标签图层关闭', await page.locator('.map-label-layer .map-label').count() === 0);
    check('深链 URL 使用可读图层列表', page.url().includes('layers=structure,doors,elevators,devices,alarms'));
    await shot(page, '12-deep-link.png');
    await page.reload({ waitUntil: 'networkidle' });
    await waitForBridge(page);
    await page.waitForTimeout(900);
    const reloaded = await getState(page);
    check('刷新后深链状态保持', reloaded.floorId === '2F' && reloaded.mode === 'plan' && reloaded.focusedId === 'EL-1207' && reloaded.timePreset === '7d');
    await page.locator('.map-tool-button--layers').click();
    await page.locator('.layer-row', { hasText: '标注' }).click();
    await page.waitForURL(/layers=structure,doors,elevators,devices,alarms,labels/);
    check('图层开关写入 URL', await page.locator('.map-label-layer .map-label').count() > 0);
    await page.keyboard.press('Escape');

    // Interruptible transition. Reload to a clean 3D 1F state so this action
    // is a genuine 560ms focus transition rather than a re-focus of the deep link.
    await page.goto(`${base}#/monitor?building=12&floor=1F&mode=3d`, { waitUntil: 'networkidle' });
    await waitForBridge(page);
    await page.waitForTimeout(800);
    const beforeInterrupt = await getTelemetry(page);
    await page.locator('.alert-item', { hasText: '07 号客梯' }).click();
    await page.waitForTimeout(70);
    const canvas = await page.locator('.twin-canvas canvas').boundingBox();
    await page.mouse.move(canvas.x + canvas.width * 0.58, canvas.y + canvas.height * 0.16);
    await page.mouse.wheel(0, 40);
    await page.waitForTimeout(600);
    const interrupted = (await getTelemetry(page)).lastMove;
    check('交互可中断镜头过渡', interrupted.interrupted === true && interrupted.requestedDurationMs === 560, JSON.stringify(interrupted));
    report.measurements.interruption = { before: beforeInterrupt.moveCounter, interrupted };

    const reduced = await browser.newContext({ viewport: { width: 1440, height: 810 }, reducedMotion: 'reduce' });
    const reducedPage = await reduced.newPage();
    const reducedErrors = [];
    reducedPage.on('pageerror', (error) => reducedErrors.push(error.message));
    await reducedPage.goto(base, { waitUntil: 'networkidle' });
    await waitForBridge(reducedPage);
    await reducedPage.waitForTimeout(700);
    await reducedPage.locator('.alert-item', { hasText: '07 号客梯' }).click();
    await reducedPage.waitForFunction(() => {
      const move = window.__rapideloop.getTelemetry().lastMove;
      return move && move.endedAt && move.kind === 'focus';
    });
    const reducedMove = (await getTelemetry(reducedPage)).lastMove;
    check('减少动态时聚焦直接落位', reducedMove.requestedDurationMs === 0 && reducedMove.durationMs < 80, JSON.stringify(reducedMove));
    check('减少动态页面无异常', reducedErrors.length === 0, reducedErrors.join('; '));
    await reduced.close();

    // Touch: trusted CDP touch events for 3D orbit and plan pan.
    const touchContext = await browser.newContext({ viewport: { width: 1440, height: 810 }, hasTouch: true });
    const touchPage = await touchContext.newPage();
    const touchErrors = [];
    touchPage.on('pageerror', (error) => touchErrors.push(error.message));
    await touchPage.goto(base, { waitUntil: 'networkidle' });
    await waitForBridge(touchPage);
    await touchPage.waitForTimeout(700);
    const cdp = await touchContext.newCDPSession(touchPage);
    const touchBox = await touchPage.locator('.twin-canvas canvas').boundingBox();
    const touchX = touchBox.x + touchBox.width * 0.56;
    const touchY = touchBox.y + touchBox.height * 0.16;
    const touchBefore3d = await getCamera(touchPage);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [-1].map(() => ({ x: touchX, y: touchY, id: 1, radiusX: 2, radiusY: 2, force: 1 })) });
    for (let index = 1; index <= 8; index += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touchX + index * 10, y: touchY + index * 2, id: 1, radiusX: 2, radiusY: 2, force: 1 }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touchPage.waitForTimeout(600);
    const touchAfter3d = await getCamera(touchPage);
    check('触屏 3D 旋转', Math.hypot(touchAfter3d.position[0] - touchBefore3d.position[0], touchAfter3d.position[1] - touchBefore3d.position[1], touchAfter3d.position[2] - touchBefore3d.position[2]) > 1);
    await touchPage.getByRole('button', { name: '平面', exact: true }).click();
    await touchPage.waitForTimeout(800);
    const touchPlanBefore = await getCamera(touchPage);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touchX, y: touchY, id: 2, radiusX: 2, radiusY: 2, force: 1 }] });
    for (let index = 1; index <= 6; index += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touchX + index * 12, y: touchY + index * 4, id: 2, radiusX: 2, radiusY: 2, force: 1 }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await touchPage.waitForTimeout(400);
    const touchPlanAfter = await getCamera(touchPage);
    check('触屏平面平移', Math.hypot(touchPlanAfter.position[0] - touchPlanBefore.position[0], touchPlanAfter.position[2] - touchPlanBefore.position[2]) > 0.2);
    check('触屏页面无异常', touchErrors.length === 0, touchErrors.join('; '));
    await touchContext.close();

    // Legacy routes remain served.
    const legacyResponse = await page.request.get('http://127.0.0.1:4173/output/S3/');
    check('旧版独立路径可访问', legacyResponse.status() === 200);
    const legacyRedirect = await page.request.get('http://127.0.0.1:4173/legacy', { maxRedirects: 0 });
    check('旧版重定向存在', legacyRedirect.status() === 302);
    await page.goto('http://127.0.0.1:4173/output/S3/', { waitUntil: 'networkidle' });
    await page.locator('.scene').waitFor();
    await shot(page, '13-legacy-page.png');
    check('旧版页面仍渲染', await page.locator('.scene').count() === 1);

    report.checks = checks;
    report.errors = errors;
    check('主流程无页面错误', errors.length === 0, errors.join('; '));
    report.passed = true;
    console.log(`PASS ${checks.length} checks · evidence ${evidence}`);
  } catch (error) {
    report.passed = false;
    report.errors.push(`check failure: ${error.message}`);
    report.checks = checks;
    console.error(`FAIL ${checks.length} checks passed · ${error.stack || error.message}`);
    process.exitCode = 1;
  } finally {
    report.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2));
    await context.close();
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
