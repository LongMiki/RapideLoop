const { chromium } = require(
  process.env.PLAYWRIGHT_PATH || require('node:path').join(
    require('node:os').homedir(),
    '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'
  )
);
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const base = process.env.RAPIDELOOP_URL || 'http://127.0.0.1:4173/app/';
const apiBase = new URL(base).origin;
const browserPath = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sampleDir = path.resolve(__dirname, '..', 'spikes', 'parser', 'samples');
const contractPath = path.resolve(__dirname, '..', 'output', 'rapide-handoff', 'RapideLoop-contract.json');
const { mapCandidatesToDevices } = require('../output/S3/product/map-worker-result.cjs');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const evidence = path.join(__dirname, 'evidence', `phase4-${stamp}`);
const report = {
  startedAt: new Date().toISOString(),
  base,
  viewport: { width: 1440, height: 900 },
  checks: [],
  measurements: {},
  screenshots: [],
  errors: [],
  expectedNetworkStatuses: [415, 422]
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
async function switchRole(page, label, role) {
  await page.locator('.account-chip').click();
  await page.locator('.role-option', { hasText: label }).click();
  await waitForState(page, (value) => window.__rapideloop.getState().role === value, role);
  await page.waitForTimeout(450);
}
async function searchAndFocus(page, query) {
  await page.locator('.command-trigger').click();
  await page.locator('.search-dialog input').fill(query);
  await page.waitForTimeout(250);
  await page.locator('.search-result').first().click();
  await page.waitForTimeout(800);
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
async function upload(fileName, mimeType, pipeline = 'worker', bytes = null) {
  const body = bytes || fs.readFileSync(path.join(sampleDir, fileName));
  const headers = {
    'Content-Type': mimeType,
    'X-File-Name': encodeURIComponent(fileName),
    'X-Demo-Role': 'duty',
    'Idempotency-Key': 'phase4-' + randomUUID()
  };
  if (pipeline === 'worker') headers['X-Parser-Pipeline'] = 'worker';
  const response = await fetch(`${apiBase}/api/maps/12/3F/imports`, { method: 'POST', headers, body });
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  return { status: response.status, data };
}
async function recognize(importId) {
  const response = await fetch(`${apiBase}/api/maps/imports/${importId}/recognize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Demo-Role': 'duty' },
    body: '{}'
  });
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  return { status: response.status, data };
}
function configViewIds(data) {
  if (data?.analysis?.points) return data.analysis.points;
  if (data?.error?.details?.analysis?.points) return data.error.details.analysis.points;
  return [];
}
function twinOf(data) {
  return data?.twinFloor || data?.error?.details?.twinFloor || null;
}

async function main() {
  const health = await api('/api/maps/worker/health', { role: 'duty' });
  check('通用识别 worker 在线', health.status === 200 && health.data?.ok === true,
    JSON.stringify(health.data));
  check('worker 接口声明 Raster/Vector 能力', health.data?.worker?.features?.raster === true
    && health.data?.worker?.features?.svg === true && health.data?.worker?.features?.pdf === true);
  report.measurements.worker = {
    parser: health.data?.worker?.parser?.id,
    version: health.data?.worker?.parser?.version,
    features: health.data?.worker?.features
  };

  const reset = await api('/api/maps/reset', { method: 'POST', role: 'map-admin' });
  check('测试前重置地图状态', reset.status === 200 && reset.data?.ok === true);

  const samplesList = await api('/api/maps/worker/samples', { role: 'duty' });
  check('真实图档样例列表包含扫描件与矢量', samplesList.status === 200 && samplesList.data?.samples?.length >= 5
    && samplesList.data.samples.some((sample) => sample.id === 'jewelers-building')
    && samplesList.data.samples.some((sample) => sample.id === 'vector-3f-demo'));

  const normalBytes = fs.readFileSync(path.join(sampleDir, '12-3F-normal.png'));
  const uploadNormal = await upload('12-3F-normal.png', 'image/png', 'worker', normalBytes);
  check('通用上传接口接受 3F 正常图', uploadNormal.status === 201 && Boolean(uploadNormal.data?.importId));
  const normalize1 = await recognize(uploadNormal.data.importId);
  check('通用识别正常图返回 200 ok', normalize1.status === 200 && normalize1.data?.status === 'ok', JSON.stringify(normalize1.data?.error || normalize1.data?.status));
  const normalFloor = twinOf(normalize1.data);
  const normalAnalysis = normalize1.data?.analysis;
  const normalPoints = configViewIds(normalize1.data);
  report.measurements.normal = {
    walls: normalFloor?.walls?.length,
    spaces: normalFloor?.spaces?.length,
    doors: normalFloor?.doors?.length,
    elevators: normalFloor?.elevators?.length,
    geometryHash: normalize1.data?.diagnostics?.geometryHash,
    failureTypes: normalize1.data?.failureTypes
  };
  check('通用识别输出完整 TwinFloor 拆分', normalFloor?.walls?.length === 162 && normalFloor?.spaces?.length === 6
    && normalFloor?.doors?.length === 2 && normalFloor?.elevators?.length === 2 && normalFloor?.shafts?.length === 2
    && normalFloor?.coordinateSystem?.metric?.floorElevationMeters === 6.4);
  check('通用识别保留来源/近似/对齐提示', normalFloor?.provenance?.source === 'raster'
    && normalFloor?.provenance?.precision === 'approximate' && normalFloor?.alignment?.status === 'needs_confirmation');
  check('通用识别输出候选绑定且不自动写入 deviceId', normalPoints.length === 2
    && normalPoints.every((point) => point.deviceId === null && point.deviceCandidateIds?.length === 4)
    && normalFloor.doors.every((door) => !door.deviceId && door.deviceCandidateIds?.length === 4));
  check('通用识别包含可解释警告与比例分类', normalize1.data?.failureTypes?.includes('scale_unconfirmed')
    && normalize1.data?.warnings?.some((warning) => warning.code === 'NO_SCALE'));

  const uploadRenamed = await upload('renamed-png-without-extension.bin', 'application/octet-stream', 'worker', normalBytes);
  const renamedResult = await recognize(uploadRenamed.data.importId);
  check('同一字节改名后仍被内容识别', renamedResult.status === 200 && renamedResult.data?.status === 'ok'
    && twinOf(renamedResult.data)?.spaces?.length === 6);
  check('改名不改变几何哈希（内容驱动）', renamedResult.data?.diagnostics?.geometryHash === normalize1.data?.diagnostics?.geometryHash);

  const missingUpload = await upload('12-3F-missing-points.png', 'image/png', 'worker');
  const missing = await recognize(missingUpload.data.importId);
  check('识别成功但无梯门返回 422 点位缺失', missing.status === 422 && missing.data?.error?.code === 'POINTS_MISSING');
  check('点位缺失保留房间结构、手动校对和失败分类',
    missing.data?.error?.details?.analysis?.shapes?.length === 6
    && missing.data?.error?.details?.analysis?.points?.length === 0
    && missing.data?.error?.details?.manualEntry === true
    && missing.data?.error?.details?.failureTypes?.includes('elevator_candidate_missing'));
  report.measurements.missing = { code: missing.data?.error?.code, failureTypes: missing.data?.error?.details?.failureTypes };

  const duplicateUpload = await upload('12-3F-recognition-failed.png', 'image/png', 'worker');
  const duplicate = await recognize(duplicateUpload.data.importId);
  check('旧“识别失败”文件名不决定结果（内容与正常图相同）', duplicate.status === 200
    && duplicate.data?.status === 'ok' && twinOf(duplicate.data)?.spaces?.length === 6
    && duplicate.data?.diagnostics?.geometryHash === normalize1.data?.diagnostics?.geometryHash);

  const failedUpload = await upload('invalid-noise.png', 'image/png', 'worker');
  const failed = await recognize(failedUpload.data.importId);
  check('结构无法识别返回 422 而非静默成功', failed.status === 422 && failed.data?.error?.code === 'RECOGNITION_FAILED');
  check('识别失败分类包含 structure_missing 且无几何', failed.data?.error?.details?.failureType === 'recognition_failed'
    && failed.data?.error?.details?.failureTypes?.includes('structure_missing'));

  const unsupportedBytes = Buffer.from('not a floor plan or drawing');
  const unsupportedUpload = await upload('12-3F-unsupported.txt', 'text/plain', 'worker', unsupportedBytes);
  const unsupported = await recognize(unsupportedUpload.data.importId);
  check('通用管线对非图内容返回可解释不支持', unsupportedUpload.status === 201 && unsupported.status === 415
    && unsupported.data?.error?.code === 'UNSUPPORTED_FILE');
  const legacyBad = await upload('legacy-bad.txt', 'text/plain', 'fixture', unsupportedBytes);
  check('固定回归上传校验仍保留', legacyBad.status === 415 && legacyBad.data?.error?.code === 'UNSUPPORTED_FILE');

  const jewelersUpload = await upload('jewelers-building.png', 'image/png', 'worker');
  const jewelers = await recognize(jewelersUpload.data.importId);
  const jewelersFloor = twinOf(jewelers.data);
  check('真实扫描件进入 needs_review 并返回 4 个电梯候选', jewelers.status === 200
    && jewelers.data?.status === 'needs_review'
    && jewelersFloor?.elevators?.length === 4 && jewelersFloor?.doors?.length === 4);
  check('真实扫描件仍提示比例未确认', jewelers.data?.failureTypes?.includes('scale_unconfirmed')
    && jewelersFloor?.alignment?.status === 'needs_confirmation');

  const svgUpload = await upload('vector-3f-demo.svg', 'image/svg+xml', 'worker');
  const svg = await recognize(svgUpload.data.importId);
  check('SVG 走直接矢量解析', svg.status === 200 && svg.data?.status === 'ok'
    && twinOf(svg.data)?.provenance?.source === 'vector' && twinOf(svg.data)?.spaces?.length === 6
    && twinOf(svg.data)?.doors?.length === 2);
  report.measurements.vector = { shapes: svg.data?.analysis?.shapes?.length, source: twinOf(svg.data)?.provenance?.source };

  const pdfUpload = await upload('multi-floor-two-page.pdf', 'application/pdf', 'worker');
  const pdf = await recognize(pdfUpload.data.importId);
  check('多页 PDF 返回多个楼层草稿并保持可解释状态', pdf.status === 422
    && (pdf.data?.error?.details?.floorDraftCount ?? 0) >= 2
    && pdf.data?.error?.code === 'POINTS_MISSING');
  report.measurements.multiPagePdf = { floorDraftCount: pdf.data?.error?.details?.floorDraftCount };

  const devices = JSON.parse(fs.readFileSync(contractPath, 'utf8')).fixtures.devices;
  const candidateFloor = {
    id: '3F',
    doors: [{ id: 'door-test', label: 'EL-1209', deviceId: 'EL-1209' }],
    elevators: []
  };
  const bindings = mapCandidatesToDevices(candidateFloor, devices);
  check('OCR 编号与设备台账生成优先候选', bindings[0]?.candidateIds?.[0] === 'EL-1209'
    && bindings[0]?.scores?.[0]?.basis?.includes('一致'));
  check('候选映射不自动写入已确认 deviceId', !candidateFloor.doors[0].deviceId);

  const resetBeforeBrowser = await api('/api/maps/reset', { method: 'POST', role: 'map-admin' });
  check('浏览器链路前再次重置', resetBeforeBrowser.status === 200 && resetBeforeBrowser.data?.ok === true);

  const browser = await chromium.launch({ headless: true, executablePath: browserPath });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (error) => report.errors.push(String(error)));
  await page.goto(`${base}#/import`, { waitUntil: 'networkidle' });
  await waitForBridge(page);
  await page.waitForTimeout(500);
  await switchRole(page, '值班调度', 'duty');
  await page.waitForFunction(() => document.querySelector('.import-workspace')?.getAttribute('data-worker-online') === 'true', { timeout: 20000 });

  await page.locator('input[type=file]').setInputFiles(path.join(sampleDir, '12-3F-normal.png'));
  await page.waitForFunction(() => document.querySelector('.import-workspace')?.getAttribute('data-import-phase') === 'review', { timeout: 90000 });
  await page.waitForTimeout(600);
  check('本地 PNG 自动进入通用 worker 管线', (await page.locator('.import-workspace').getAttribute('data-analysis-pipeline')) === 'worker'
    && (await page.locator('.import-workspace').getAttribute('data-binding-required')) === 'true');
  check('导入工作区显示完整拆分计数', (await page.locator('.import-count').innerText()).includes('162 墙段')
    && (await page.locator('.import-count').innerText()).includes('6 空间'));
  check('导入缩略图、候选、3D 预览和检查器同屏', (await page.locator('.import-image-frame img').count()) === 1
    && (await page.locator('.import-candidate').count()) === 8
    && (await page.locator('.import-preview-canvas canvas').count()) === 1
    && (await page.locator('.import-candidate-detail').innerText()).includes('候选绑定'));
  check('未人工确认时保存草稿被阻止', await page.getByRole('button', { name: /保存草稿/ }).isDisabled());
  check('导入阶段显示坐标对齐与比例警告', (await page.locator('[data-alignment="needs_confirmation"]').count()) === 1
    && (await page.locator('.import-inline-alert.is-warning').allInnerTexts()).join(' ').includes('坐标/比例需确认')
    && (await page.locator('.import-worker-warnings').innerText()).includes('NO_SCALE'));
  await shot(page, '01-worker-review.png');

  await page.locator('.import-binding-field select').selectOption('EL-1209');
  await page.locator('.import-candidate', { hasText: '梯门B' }).click();
  await page.locator('.import-binding-field select').selectOption('EL-1210');
  check('人工确认候选绑定后允许保存', !(await page.getByRole('button', { name: /保存草稿/ }).isDisabled()));
  await page.getByRole('button', { name: /保存草稿/ }).click();
  await page.waitForFunction(() => document.querySelector('.import-workspace')?.getAttribute('data-workflow') === 'draft', { timeout: 15000 });
  await page.getByRole('button', { name: /提交审批/ }).click();
  await page.waitForFunction(() => document.querySelector('.import-workspace')?.getAttribute('data-workflow') === 'pending', { timeout: 15000 });
  await switchRole(page, '地图管理员', 'map-admin');
  await page.getByRole('button', { name: /审批通过/ }).click();
  await page.waitForFunction(() => document.querySelector('.import-workspace')?.getAttribute('data-workflow') === 'approved', { timeout: 15000 });
  await page.getByRole('button', { name: /发布地图/ }).click();
  await page.waitForFunction(() => document.querySelector('.import-workspace')?.getAttribute('data-workflow') === 'published', { timeout: 20000 });
  await page.waitForTimeout(600);
  check('通用识别发布后明确接入主场景', (await page.locator('.import-workspace').getAttribute('data-workflow')) === 'published'
    && (await page.locator('.import-published').getAttribute('data-main-scene-linked')) === 'true'
    && (await page.locator('.import-published').innerText()).includes('主监控已接入'));
  await shot(page, '02-worker-published.png');

  await page.locator('.import-published a').click();
  await page.waitForFunction(() => document.querySelector('.source-chip')?.innerText.includes('坐标需确认'), { timeout: 25000 });
  await page.waitForTimeout(800);
  const mainState = await state(page);
  report.measurements.main3F = { floor: mainState.floorId, mode: mainState.mode };
  check('发布后主场景显示 3F worker 几何', mainState.floorId === '3F' && mainState.mode === '3d'
    && (await page.locator('.source-chip').innerText()).includes('通用 CV/OCR 识别')
    && (await page.locator('.source-chip').innerText()).includes('坐标需确认'));
  check('3F 来源标注与坐标需确认同时可见', (await page.locator('.source-tag--type').innerText()).includes('栅格')
    && (await page.locator('.alignment-warning').innerText()).includes('坐标需确认'));
  const mapLabels = await page.locator('.map-label-layer .map-label').allInnerTexts();
  check('worker 3F 标签已过滤示例标题', mapLabels.length > 0 && mapLabels.every((text) => !text.includes('示意数据') && !text.includes('固定样例图')));
  check('楼宇列表已包含 3F', (await page.locator('.floor-button').allInnerTexts()).join('|').includes('3F'));
  await shot(page, '03-main-3f.png');

  await searchAndFocus(page, 'EL-1209');
  const focused = await state(page);
  const focusCamera = await camera(page);
  check('worker 3F 设备可被搜索并真实聚焦', focused.floorId === '3F' && focused.selectedId === 'EL-1209'
    && focused.focusSource === 'search' && focusCamera.target[1] > 6);
  check('已发布 3F 不再显示地图未发布', !(await page.locator('.inspector').innerText()).includes('地图未发布'));
  await page.locator('.inspector-note textarea').fill('阶段4：worker 3F 备注');
  const note3F = (await state(page)).notes['EL-1209'];
  check('worker 3F 备注写入共享状态', note3F === '阶段4：worker 3F 备注');

  const stage = await page.locator('.map-stage').boundingBox();
  if (!stage) throw new Error('未找到地图舞台');
  const empty = { x: stage.x + stage.width * 0.58, y: stage.y + stage.height * 0.16 };
  const beforeRotate = await camera(page);
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.down();
  await page.mouse.move(empty.x + 60, empty.y + 18, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(450);
  const afterRotate = await camera(page);
  check('worker 3F 真实旋转', Math.hypot(afterRotate.position[0] - beforeRotate.position[0], afterRotate.position[2] - beforeRotate.position[2]) > 2);
  const distance = (pose) => Math.hypot(pose.position[0] - pose.target[0], pose.position[1] - pose.target[1], pose.position[2] - pose.target[2]);
  const beforeWheel = distance(afterRotate);
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.wheel(0, -280);
  await page.waitForTimeout(500);
  const afterWheel = await camera(page);
  check('worker 3F 真实缩放', Math.abs(distance(afterWheel) - beforeWheel) > 0.2);
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(empty.x + 46, empty.y + 14, { steps: 6 });
  await page.mouse.up({ button: 'right' });
  await page.waitForTimeout(450);
  const afterPan = await camera(page);
  check('worker 3F 真实平移', Math.hypot(afterPan.target[0] - afterWheel.target[0], afterPan.target[2] - afterWheel.target[2]) > 0.15);

  await page.getByRole('button', { name: '平面', exact: true }).click();
  await page.waitForTimeout(850);
  const planState = await state(page);
  const planCamera = await camera(page);
  report.measurements.plan3F = { fov: planCamera.fov, elevationT: planCamera.elevationT };
  check('3F 平面模式为窄视场近正俯视且保留选中/备注', planState.mode === 'plan' && planCamera.fov <= 16
    && planCamera.elevationT < 0.05 && planState.selectedId === 'EL-1209' && planState.notes['EL-1209'] === note3F);
  await shot(page, '04-3f-plan.png');
  await page.getByRole('button', { name: '立体', exact: true }).click();
  await page.waitForTimeout(800);
  const back3D = await state(page);
  check('3F 立体切换保留备注', back3D.mode === '3d' && back3D.notes['EL-1209'] === note3F);

  await page.locator('.floor-button--all').click();
  await page.waitForTimeout(800);
  const allState = await state(page);
  check('worker 3F 进入全楼堆叠并保留备注', allState.floorView === 'all' && allState.selectedId === 'EL-1209'
    && allState.notes['EL-1209'] === note3F);
  check('全楼视图同时显示 1F/2F/3F 与坐标警告', (await page.locator('.source-chip').innerText()).includes('1F / 2F / 3F')
    && (await page.locator('.source-chip').innerText()).includes('坐标需确认'));
  await shot(page, '05-3f-all-floors.png');

  await page.locator('.rail-item', { hasText: '导入' }).click();
  await page.waitForTimeout(700);
  await switchRole(page, '值班调度', 'duty');
  await page.waitForFunction(() => document.querySelector('.import-workspace')?.getAttribute('data-worker-online') === 'true', { timeout: 20000 });
  await page.locator('input[type=file]').setInputFiles(path.join(sampleDir, '12-3F-missing-points.png'));
  await page.waitForFunction(() => document.querySelector('.import-workspace')?.getAttribute('data-import-phase') === 'review', { timeout: 90000 });
  await page.waitForTimeout(600);
  check('通用失败分类在 UI 进入人工标记', (await page.locator('.import-inline-alert.is-warning').allInnerTexts()).join(' ').includes('点位缺失')
    && (await page.locator('.import-mark-layer').count()) === 1);
  check('点位缺失保留 6 个空间候选且无梯门', (await page.locator('.import-candidate').count()) === 6
    && (await page.locator('.import-count').innerText()).includes('6 空间'));
  const imageBox = await page.locator('.import-image-frame').boundingBox();
  await page.mouse.click(imageBox.x + imageBox.width * 0.55, imageBox.y + imageBox.height * 0.62);
  await page.waitForTimeout(500);
  check('人工标记新增梯门但 worker 模式不自动绑定', (await page.locator('.import-candidate').count()) === 7
    && (await page.locator('.import-candidate', { hasText: '梯门 A' }).count()) === 1
    && (await page.getByRole('button', { name: /保存草稿/ }).isDisabled()));
  await shot(page, '06-worker-manual-mark.png');

  await page.locator('input[type=file]').setInputFiles(path.resolve(__dirname, '..', 'output', 'S3', 'product', 'samples', '12-3F-unsupported.txt'));
  await page.waitForFunction(() => document.querySelector('.import-workspace')?.getAttribute('data-import-phase') === 'error', { timeout: 30000 });
  await page.waitForTimeout(300);
  check('不支持内容在 UI 显示明确失败而非成功', (await page.locator('.import-inline-alert.is-error').innerText()).includes('不支持的文件类型')
    && (await page.locator('.import-inline-alert.is-error').innerText()).includes('通用识别管线')
    && (await page.locator('.import-inspector').innerText()).includes('rl-floorplan-worker'));
  await shot(page, '07-worker-unsupported.png');

  check('浏览器链路无页面异常', report.errors.length === 0, JSON.stringify(report.errors));
  fs.writeFileSync(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`PASS ${checks.length} checks · evidence ${evidence}`);
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
