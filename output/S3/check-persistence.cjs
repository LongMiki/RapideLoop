'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMapServer } = require('./product/map-server.cjs');
const {
  chromium
} = require(
  process.env.PLAYWRIGHT_PATH || require('node:path').join(
    require('node:os').homedir(),
    '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'
  )
);

const WORKER_URL = process.env.RAPIDELOOP_WORKER_URL || 'http://127.0.0.1:8790';
const sample = fs.readFileSync(path.join(__dirname, 'product', 'samples', '12-3F-normal.png'));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const evidence = path.join(__dirname, 'evidence', `persistence-${stamp}`);
const report = {
  startedAt: new Date().toISOString(),
  workerUrl: WORKER_URL,
  stateFile: null,
  checks: [],
  api: [],
  screenshots: [],
  errors: []
};
fs.mkdirSync(evidence, { recursive: true });
const checks = report.checks;
function check(name, condition, detail = '') {
  checks.push({ name, passed: Boolean(condition), detail });
  if (!condition) throw new Error(`${name}${detail ? ` · ${detail}` : ''}`);
}
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

async function startServer(stateFile) {
  const server = createMapServer({ stateFile, workerUrl: WORKER_URL });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, base: 'http://127.0.0.1:' + server.address().port };
}
async function stopServer(server) {
  if (!server) return;
  await new Promise((resolve) => server.close(resolve));
}
async function call(base, apiPath, { method = 'GET', role = 'duty', body, raw, headers = {} } = {}) {
  const finalHeaders = { ...headers, 'X-Demo-Role': role };
  let payload;
  if (raw !== undefined) payload = raw;
  else if (body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(base + '/api' + apiPath, { method, headers: finalHeaders, body: payload });
  let data = null;
  try { data = await response.json(); } catch { /* non-JSON (image/export pages) */ }
  return { status: response.status, data, response };
}
async function upload(base, key, floorId = '3F') {
  return call(base, `/maps/12/${floorId}/imports`, {
    method: 'POST',
    role: 'duty',
    raw: sample,
    headers: {
      'Content-Type': 'image/png',
      'X-File-Name': encodeURIComponent('12-3F-normal.png'),
      'X-Parser-Pipeline': 'worker',
      'Idempotency-Key': key
    }
  });
}

async function main() {
  const workerHealth = await fetch(`${WORKER_URL}/health`).then((response) => response.json()).catch(() => null);
  check('通用识别 worker 在线（持久化脚本需要）', workerHealth?.status === 'ok', JSON.stringify(workerHealth));

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rapideloop-persistence-'));
  const stateFile = path.join(tempDir, 'governance.json');
  report.stateFile = stateFile;
  let server = null;
  let server2 = null;
  let browser = null;
  try {
    let base;
    ({ server, base } = await startServer(stateFile));

    const uploadResponse = await upload(base, 'persist-upload');
    check('导入上传成功', uploadResponse.status === 201 && Boolean(uploadResponse.data.importId));
    const importId = uploadResponse.data.importId;
    const analyze = await call(base, `/maps/imports/${importId}/recognize`, { method: 'POST', role: 'duty', body: {} });
    check('worker 自动识别成功', analyze.status === 200 && analyze.data.status === 'ok'
      && analyze.data.twinFloor?.spaces?.length === 6 && analyze.data.analysis?.points?.length === 2);

    const boundIds = ['EL-1209', 'EL-1210'];
    const doors = analyze.data.analysis.points.map((point, index) => ({
      ...point,
      deviceId: boundIds[index] || null
    }));
    check('人工完成两个电梯绑定', doors.every((door) => door.deviceId));
    const save = await call(base, '/maps/12/3F/draft', {
      method: 'PUT',
      role: 'duty',
      body: {
        baseVersion: 0,
        importId,
        imageVersion: uploadResponse.data.imageVersion,
        coordinateSystem: analyze.data.analysis.coordinateSystem,
        shapes: analyze.data.analysis.shapes,
        doors,
        twinFloor: analyze.data.twinFloor
      }
    });
    check('保存草稿成功', save.status === 200 && save.data.draft.approvalStatus === 'draft');
    const submit = await call(base, '/maps/12/3F/draft/submit', { method: 'POST', role: 'duty', body: {} });
    check('提交审批成功', submit.status === 200 && submit.data.draft.approvalStatus === 'pending');
    const approve = await call(base, '/maps/12/3F/draft/approve', { method: 'POST', role: 'map-admin', body: {} });
    check('地图管理员审批成功', approve.status === 200 && approve.data.draft.approvalStatus === 'approved');
    const publish = await call(base, '/maps/12/3F/publish', {
      method: 'POST', role: 'map-admin', body: { baseVersion: 0 }, headers: { 'Idempotency-Key': 'persist-publish' }
    });
    check('发布 3F 成功并写入 twinFloor', publish.status === 200 && publish.data.publishedVersion === 1
      && publish.data.published.sourceLabel === '通用识别导入'
      && publish.data.published.twinFloor?.walls?.length === 162);
    const exportedBefore = await call(base, '/maps/12/3F/export');
    check('发布后可导出完整版本', exportedBefore.status === 200 && exportedBefore.data.version === 1
      && exportedBefore.data.doors.length === 2 && exportedBefore.data.twinFloor?.spaces?.length === 6);

    const settings = await call(base, '/settings', {
      method: 'PUT',
      role: 'duty',
      body: { values: { defaultFloor: '3F', reduceMotion: true } },
      headers: { 'Idempotency-Key': 'persist-settings' }
    });
    check('保存配置成功', settings.status === 200 && settings.data.config.defaultFloor === '3F'
      && settings.data.audit.length >= 1);
    const drill = await call(base, '/drill/start', { method: 'POST', role: 'duty', body: {} });
    check('演练开始时处于激活状态', drill.status === 200 && drill.data.drill.active === true);

    const persisted = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    check('状态文件为 schema 2 且明确演练不持久化', persisted.schemaVersion === 2
      && persisted.persistence?.drill === false && persisted.persistence?.maps === true
      && persisted.persistence?.imports === true);
    check('状态文件包含地图、草稿、导入、发布、幂等与配置审计',
      Boolean(persisted.maps?.['12/3F']) && persisted.maps['12/3F'].published?.twinFloor?.walls?.length === 162
      && Boolean(persisted.imports?.[importId]) && Array.isArray(persisted.idempotency)
      && persisted.configAudit.length >= 1 && persisted.settings.defaultFloor === '3F');
    check('状态文件不直接内嵌二进制，但包含导入 sidecar 路径',
      Boolean(persisted.imports[importId].bytesFile) && !persisted.imports[importId].bytes);
    fs.copyFileSync(stateFile, path.join(evidence, 'state-before-restart.json'));

    await stopServer(server);
    server = null;

    let base2;
    ({ server: server2, base: base2 } = await startServer(stateFile));
    report.api.push('服务重启');

    const afterSettings = await call(base2, '/settings', { role: 'viewer' });
    check('重启后配置与审计恢复', afterSettings.status === 200
      && afterSettings.data.config.defaultFloor === '3F' && afterSettings.data.config.reduceMotion === true
      && afterSettings.data.audit.length >= 1);
    check('重启后演练未激活（明确不持久化）', afterSettings.data.drill.active === false);
    const registry = await call(base2, '/maps/registry', { role: 'map-admin' });
    const floor3 = registry.data.buildings[0].floors.find((floor) => floor.id === '3F');
    check('重启后 3F 发布版本、来源和 twinFloor 恢复', floor3.publishedVersion === 1
      && floor3.published.sourceLabel === '通用识别导入'
      && floor3.published.twinFloor?.walls?.length === 162 && floor3.draft === null);
    check('重启后 4F 仍未发布', registry.data.buildings[0].floors.find((floor) => floor.id === '4F').publishedVersion === 0);

    const image = await fetch(`${base2}/api/maps/imports/${importId}/image`, { headers: { 'X-Demo-Role': 'duty' } });
    const restoredBytes = Buffer.from(await image.arrayBuffer());
    check('重启后导入原图 sidecar 恢复', image.status === 200 && sha256(restoredBytes) === sha256(sample));
    const exportedAfter = await call(base2, '/maps/12/3F/export');
    check('重启后导出仍为 v1 且坐标/绑定不变', exportedAfter.status === 200 && exportedAfter.data.version === 1
      && exportedAfter.data.doors.length === 2 && exportedAfter.data.twinFloor?.spaces?.length === 6);

    const replayUpload = await upload(base2, 'persist-upload');
    check('重启后上传幂等键重放返回同一 importId', replayUpload.status === 201
      && replayUpload.data.replayed === true && replayUpload.data.importId === importId);
    const replayPublish = await call(base2, '/maps/12/3F/publish', {
      method: 'POST', role: 'map-admin', body: { baseVersion: 0 }, headers: { 'Idempotency-Key': 'persist-publish' }
    });
    check('重启后发布幂等键重放返回同一 v1', replayPublish.status === 200
      && replayPublish.data.replayed === true && replayPublish.data.publishedVersion === 1);

    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (error) => report.errors.push(String(error)));
    await page.goto(`${base2}/app/#/monitor?building=12&floor=3F&mode=3d`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('.source-chip')?.innerText.includes('坐标需确认'), { timeout: 20000 });
    await page.waitForTimeout(700);
    check('重启后新前端主场景读取到已发布 3F', (await page.locator('.source-chip').innerText()).includes('通用 CV/OCR 识别')
      && (await page.locator('.source-chip').innerText()).includes('坐标需确认'));
    check('重启后 3F 设备与小地图楼层可见', (await page.locator('.floor-button').allInnerTexts()).join('|').includes('3F')
      && (await page.evaluate(() => window.__rapideloop.getState().floorId)) === '3F');
    await page.screenshot({ path: path.join(evidence, '01-after-restart-3f.png') });
    report.screenshots.push('01-after-restart-3f.png');
    check('持久化验收期间无页面异常', report.errors.length === 0, JSON.stringify(report.errors));

    await browser.close();
    browser = null;
    await stopServer(server2);
    server2 = null;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) await stopServer(server).catch(() => {});
    if (server2) await stopServer(server2).catch(() => {});
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* temp cleanup */ }
  }

  fs.writeFileSync(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ok: true, checks: checks.length, evidence }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
