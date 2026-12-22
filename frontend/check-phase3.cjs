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
const evidence = path.join(__dirname, 'evidence', `phase3-${stamp}`);
const report = {
  startedAt: new Date().toISOString(),
  base,
  viewport: { width: 1440, height: 900 },
  checks: [],
  measurements: {},
  screenshots: [],
  errors: []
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
async function waitForBridge(page) {
  await page.waitForFunction(() => Boolean(window.__rapideloop?.getState), { timeout: 10000 });
}
async function waitForState(page, predicate, arg, timeout = 8000) {
  await page.waitForFunction(predicate, arg, { timeout });
}
async function waitForMove(page, before, timeout = 6000) {
  await page.waitForFunction((counter) => {
    const telemetry = window.__rapideloop.getTelemetry();
    return telemetry.moveCounter > counter && telemetry.lastMove && telemetry.lastMove.endedAt !== undefined;
  }, before, { timeout });
}
async function state(page) {
  return page.evaluate(() => {
    const s = window.__rapideloop.getState();
    return {
      mode: s.mode,
      floorId: s.floorId,
      floorView: s.floorView,
      focusedId: s.focusedId,
      selectedId: s.selectedId,
      focusSource: s.focusSource,
      notes: { ...s.notes }
    };
  });
}
async function camera(page) {
  return page.evaluate(() => window.__rapideloop.getCamera());
}
async function searchAndFocus(page, query) {
  await page.locator('.command-trigger').click();
  await page.locator('.search-dialog input').fill(query);
  await page.waitForTimeout(250);
  await page.locator('.search-result').first().click();
  await page.waitForTimeout(750);
}
async function api(pathname, options = {}) {
  const response = await fetch(apiBase + pathname, {
    method: options.method || 'GET',
    headers: {
      'X-Demo-Role': options.role || 'map-admin',
      ...(options.body ? { 'Content-Type': 'application/json' } : {})
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  return { status: response.status, data };
}

async function main() {
  const reset = await api('/api/maps/reset', { method: 'POST', role: 'map-admin' });
  check('测试前重置地图注册表', reset.status === 200 && reset.data?.ok === true);

  const geometryResponse = await fetch(base + 'data/twin-building.json', { cache: 'no-store' });
  const geometry = await geometryResponse.json();
  check('几何源文件可读取', geometryResponse.ok && geometry.building.floors.length === 2);
  for (const floor of geometry.building.floors) {
    check(`${floor.id} 拆分：墙 56 / 空间 13 / 门 5 / 井道 5 / 电梯 5 / 楼梯 2`,
      floor.walls.length === 56 && floor.spaces.length === 13 && floor.doors.length === 5
      && floor.shafts.length === 5 && floor.elevators.length === 5 && floor.staircases.length === 2,
      JSON.stringify({ walls: floor.walls.length, spaces: floor.spaces.length, doors: floor.doors.length, shafts: floor.shafts.length, elevators: floor.elevators.length, staircases: floor.staircases.length }));
    check(`${floor.id} 来源为 figma，精度近似`, floor.provenance?.source === 'figma' && floor.provenance?.precision === 'approximate');
    check(`${floor.id} 有多层对齐元数据`, floor.alignment?.status === (floor.id === '1F' ? 'base' : 'aligned')
      && Boolean(floor.alignment?.reference));
  }
  const first = geometry.building.floors[0];
  const stairPoint = first.staircases[0].polygon[0];
  check('楼梯/电梯/井道使用归一化 Point2 坐标', typeof stairPoint.u === 'number' && typeof stairPoint.v === 'number'
    && first.elevators.every((item) => Array.isArray(item.doorIds) && item.doorIds.length > 0));

  const browser = await chromium.launch({ headless: true, executablePath: browserPath });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (error) => report.errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') report.errors.push(message.text());
  });

  await page.goto(`${base}#/monitor?building=12&floor=1F&mode=3d`, { waitUntil: 'networkidle' });
  await waitForBridge(page);
  await page.waitForTimeout(800);

  await searchAndFocus(page, 'EL-1201');
  check('搜索定位 1F 电梯并打开检查器', (await page.locator('.inspector').innerText()).includes('01 号客梯'));
  const selected = await state(page);
  check('聚焦来源为搜索', selected.focusedId === 'EL-1201' && selected.focusSource === 'search');

  const stage = await page.locator('.map-stage').boundingBox();
  if (!stage) throw new Error('未找到地图舞台');
  const empty = { x: stage.x + stage.width * 0.58, y: stage.y + stage.height * 0.16 };
  const cameraBefore = await camera(page);
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.down();
  await page.mouse.move(empty.x + 64, empty.y + 22, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(450);
  const cameraAfterRotate = await camera(page);
  check('1F 真实拖拽旋转镜头', Math.hypot(
    cameraAfterRotate.position[0] - cameraBefore.position[0],
    cameraAfterRotate.position[1] - cameraBefore.position[1],
    cameraAfterRotate.position[2] - cameraBefore.position[2]
  ) > 2);
  const distance = (pose) => Math.hypot(
    pose.position[0] - pose.target[0],
    pose.position[1] - pose.target[1],
    pose.position[2] - pose.target[2]
  );
  const beforeWheelDistance = distance(cameraAfterRotate);
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.wheel(0, -320);
  await page.waitForTimeout(500);
  const cameraAfterWheel = await camera(page);
  check('1F 滚轮缩放镜头', Math.abs(distance(cameraAfterWheel) - beforeWheelDistance) > 0.2);
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(empty.x + 52, empty.y + 16, { steps: 7 });
  await page.mouse.up({ button: 'right' });
  await page.waitForTimeout(450);
  const cameraAfterPan = await camera(page);
  check('1F 右键拖拽平移镜头', Math.hypot(
    cameraAfterPan.target[0] - cameraAfterWheel.target[0],
    cameraAfterPan.target[1] - cameraAfterWheel.target[1],
    cameraAfterPan.target[2] - cameraAfterWheel.target[2]
  ) > 0.15);

  const noteText = '阶段3：值班备注随切换保留';
  await page.locator('.inspector-note textarea').fill(noteText);
  check('检查器备注写入共享状态', (await state(page)).notes['EL-1201'] === noteText);

  const beforePlanMove = await page.evaluate(() => window.__rapideloop.getTelemetry().moveCounter);
  await page.getByRole('button', { name: '平面', exact: true }).click();
  await waitForMove(page, beforePlanMove);
  await page.waitForTimeout(350);
  const planState = await state(page);
  const planCamera = await camera(page);
  report.measurements.plan = { fov: planCamera.fov, elevationT: planCamera.elevationT };
  check('平面模式使用窄视场近正俯视', planState.mode === 'plan' && planCamera.fov <= 16 && planCamera.elevationT < 0.05);
  check('平面切换保留选中和设备备注', planState.selectedId === 'EL-1201' && planState.notes['EL-1201'] === noteText);
  check('平面切换保持同一场景且约 620ms', (await page.evaluate(() => window.__rapideloop.getTelemetry().lastMove?.requestedDurationMs)) === 620);
  check('平面模式保留标签与设备点', await page.locator('.map-label-layer .map-label').count() > 0);
  await shot(page, '01-plan-1f.png');

  await page.getByRole('button', { name: '立体', exact: true }).click();
  await page.waitForTimeout(800);
  const threeState = await state(page);
  const threeCamera = await camera(page);
  check('切回立体模式并恢复透视/墙体拉伸', threeState.mode === '3d' && threeCamera.fov === 38 && threeCamera.elevationT > 0.95);
  check('平面/立体切换保留备注', threeState.notes['EL-1201'] === noteText);

  await page.locator('.floor-button', { hasText: '2F' }).click();
  await page.waitForTimeout(750);
  const floor2 = await state(page);
  check('楼层切换到 2F 且保留选中/备注', floor2.floorId === '2F' && floor2.selectedId === 'EL-1201' && floor2.notes['EL-1201'] === noteText);

  await page.locator('.floor-button--all').click();
  await page.waitForTimeout(750);
  const allState = await state(page);
  check('全楼视图为 3D 堆叠并保留选中/备注', allState.floorView === 'all' && allState.mode === '3d' && allState.selectedId === 'EL-1201' && allState.notes['EL-1201'] === noteText);
  check('全楼来源标注列出 1F/2F', (await page.locator('.source-chip').innerText()).includes('1F / 2F'));
  check('1F/2F 基线没有坐标需确认提示', (await page.locator('.source-chip').innerText()).includes('坐标需确认') === false);
  await shot(page, '02-all-floors.png');

  const beforeReloadNote = (await state(page)).notes['EL-1201'];
  await page.reload({ waitUntil: 'networkidle' });
  await waitForBridge(page);
  await page.waitForTimeout(800);
  const reloaded = await state(page);
  check('刷新后选中与备注仍恢复', reloaded.selectedId === 'EL-1201' && reloaded.notes['EL-1201'] === beforeReloadNote);

  await searchAndFocus(page, 'EL-1207');
  check('2F 设备检查器显示来源与共用基准', (await page.locator('.source-tag--type').innerText()).includes('Figma')
    && (await page.locator('.alignment-ok').innerText()).includes('共用 1F 公共核'));
  await shot(page, '03-2f-source.png');

  await page.locator('.floor-button--all').click();
  await page.waitForTimeout(700);
  check('全楼相机照常工作（多层示例）', (await camera(page)).mode === '3d');
  report.measurements.initial = { fps: await page.evaluate(() => window.__rapideloop.getTelemetry().fps) };
  check('无页面异常', report.errors.length === 0, JSON.stringify(report.errors));

  const reportPath = path.join(evidence, 'report.json');
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`PASS ${checks.length} checks · evidence ${evidence}`);
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
