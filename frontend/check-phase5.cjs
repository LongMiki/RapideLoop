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
const samplePath = path.resolve(__dirname, '../output/S3/product/samples/12-3F-normal.png');
const sample = fs.readFileSync(samplePath);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const evidence = path.join(__dirname, 'evidence', `phase5-${stamp}`);
const report = {
  startedAt: new Date().toISOString(),
  base,
  viewports: [],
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
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(evidence, name) });
  report.screenshots.push(name);
}
async function call(apiPath, { method = 'GET', role = 'map-admin', body, raw, headers = {} } = {}) {
  const finalHeaders = { ...headers, 'X-Demo-Role': role };
  let payload;
  if (raw !== undefined) payload = raw;
  else if (body !== undefined) {
    finalHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(apiBase + '/api' + apiPath, { method, headers: finalHeaders, body: payload });
  let data = null;
  try { data = await response.json(); } catch { /* image/export endpoints */ }
  return { status: response.status, data, response };
}
async function waitForMove(page, previousCounter, timeout = 12000) {
  await page.waitForFunction((counter) => {
    const telemetry = window.__rapideloop?.getTelemetry?.();
    return telemetry && telemetry.moveCounter > counter && telemetry.lastMove && telemetry.lastMove.endedAt !== undefined;
  }, previousCounter, { timeout });
}
async function waitForState(page, predicate, arg, timeout = 8000) {
  await page.waitForFunction(predicate, arg, { timeout });
}

async function publishThreeF() {
  const reset = await call('/maps/reset', { method: 'POST', role: 'map-admin' });
  check('视觉走查前重置地图状态', reset.status === 200);
  const upload = await call('/maps/12/3F/imports', {
    method: 'POST',
    role: 'duty',
    raw: sample,
    headers: {
      'Content-Type': 'image/png',
      'X-File-Name': encodeURIComponent('12-3F-normal.png'),
      'X-Parser-Pipeline': 'worker',
      'Idempotency-Key': 'phase5-final-upload'
    }
  });
  check('最终走查图档可上传', upload.status === 201 && Boolean(upload.data.importId));
  const importId = upload.data.importId;
  const recognize = await call(`/maps/imports/${importId}/recognize`, { method: 'POST', role: 'duty', body: {} });
  check('最终走查图档可识别', recognize.status === 200 && recognize.data.status === 'ok'
    && recognize.data.twinFloor?.walls?.length === 162 && recognize.data.analysis?.points?.length === 2);
  const doors = recognize.data.analysis.points.map((point, index) => ({
    ...point,
    deviceId: ['EL-1209', 'EL-1210'][index] ?? null
  }));
  const save = await call('/maps/12/3F/draft', {
    method: 'PUT',
    role: 'duty',
    body: {
      baseVersion: 0,
      importId,
      imageVersion: upload.data.imageVersion,
      coordinateSystem: recognize.data.analysis.coordinateSystem,
      shapes: recognize.data.analysis.shapes,
      doors,
      twinFloor: recognize.data.twinFloor
    }
  });
  check('最终走查草稿保存成功', save.status === 200);
  const submit = await call('/maps/12/3F/draft/submit', { method: 'POST', role: 'duty', body: {} });
  check('最终走查草稿提交成功', submit.status === 200);
  const approve = await call('/maps/12/3F/draft/approve', { method: 'POST', role: 'map-admin', body: {} });
  check('最终走查审批成功', approve.status === 200);
  const publish = await call('/maps/12/3F/publish', {
    method: 'POST',
    role: 'map-admin',
    body: { baseVersion: 0 },
    headers: { 'Idempotency-Key': 'phase5-final-publish' }
  });
  check('最终走查发布 3F v1 成功', publish.status === 200 && publish.data.publishedVersion === 1
    && publish.data.published.sourceLabel === '通用识别导入');
  return { importId, doors };
}

async function main() {
  const setup = await publishThreeF();
  report.measurements.setup = {
    importId: setup.importId,
    doors: setup.doors.map((door) => ({ id: door.id, deviceId: door.deviceId }))
  };

  const browser = await chromium.launch({ executablePath: browserPath, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', (error) => report.errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') report.errors.push(`console: ${message.text()}`); });
    page.on('requestfailed', (request) => report.errors.push(`request: ${request.url()} · ${request.failure()?.errorText || 'failed'}`));

    await page.goto(`${base}#/monitor?building=12&floor=3F&mode=3d`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__rapideloop?.getState && window.__rapideloop?.getTelemetry), { timeout: 15000 });
    await page.waitForFunction(() => window.__rapideloop.getTelemetry().rollingFps > 0, { timeout: 15000 });
    await page.waitForTimeout(1200);
    const initial = await page.evaluate(() => {
      const state = window.__rapideloop.getState();
      const telemetry = window.__rapideloop.getTelemetry();
      return {
        floorId: state.floorId,
        mode: state.mode,
        source: document.querySelector('.source-chip')?.innerText || '',
        fps: telemetry.rollingFps,
        viewport: { width: innerWidth, height: innerHeight },
        pageOverflow: document.documentElement.scrollWidth - innerWidth
      };
    });
    report.measurements.initial = initial;
    report.viewports.push({ width: 1440, height: 900, theme: 'light', overflow: initial.pageOverflow });
    check('1440×900 主场景读取已发布 3F', initial.floorId === '3F' && initial.mode === '3d'
      && initial.source.includes('通用 CV/OCR 识别') && initial.source.includes('坐标需确认'));
    check('1440×900 无横向溢出', initial.pageOverflow <= 0, JSON.stringify(initial.viewport));
    check('3D 活动页目标帧率达到 60fps', initial.fps >= 60, String(initial.fps));

    await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      window.__phase5Refs = {
        root: document.getElementById('root'),
        shell: document.querySelector('.ops-shell'),
        stage: document.querySelector('.map-stage'),
        canvas,
        inspector: document.querySelector('.inspector')
      };
    });
    await shot(page, '01-monitor-3f-1440-light.png');

    await page.getByRole('button', { name: '切换到深色主题' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.waitForTimeout(600);
    const dark = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      overflow: document.documentElement.scrollWidth - innerWidth,
      fps: window.__rapideloop.getTelemetry().rollingFps
    }));
    report.viewports.push({ width: 1440, height: 900, theme: 'dark', overflow: dark.overflow });
    check('1440×900 深色主题切换正常', dark.theme === 'dark');
    check('1440×900 深色主题无横向溢出', dark.overflow <= 0);
    check('深色主题 3D 帧率达到 60fps', dark.fps >= 60, String(dark.fps));
    await shot(page, '02-monitor-3f-1440-dark.png');

    await page.getByRole('button', { name: '切换到浅色主题' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(900);
    const small = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - innerWidth,
      viewport: { width: innerWidth, height: innerHeight },
      canvas: Boolean(document.querySelector('canvas')),
      fps: window.__rapideloop.getTelemetry().rollingFps
    }));
    report.viewports.push({ width: 1280, height: 720, theme: 'light', overflow: small.overflow });
    check('1280×720 无横向溢出且 3D 画布仍可用', small.overflow <= 0 && small.canvas, JSON.stringify(small));
    const sameShellAfterThemeAndResize = await page.evaluate(() => Boolean(
      window.__phase5Refs
      && window.__phase5Refs.root === document.getElementById('root')
      && window.__phase5Refs.shell === document.querySelector('.ops-shell')
      && window.__phase5Refs.stage === document.querySelector('.map-stage')
      && window.__phase5Refs.canvas === document.querySelector('canvas')
      && window.__phase5Refs.inspector === document.querySelector('.inspector')
    ));
    check('主题与尺寸切换不整页重绘', sameShellAfterThemeAndResize);
    await shot(page, '03-monitor-3f-1280-light.png');

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(500);
    await page.goto(`${base}#/monitor?building=12&floor=1F&mode=3d`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__rapideloop?.getTelemetry), { timeout: 15000 });
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      window.__phase5Refs = {
        root: document.getElementById('root'),
        shell: document.querySelector('.ops-shell'),
        stage: document.querySelector('.map-stage'),
        canvas,
        inspector: document.querySelector('.inspector')
      };
    });
    const beforeSearchMove = await page.evaluate(() => window.__rapideloop.getTelemetry().moveCounter);
    await page.keyboard.press('Control+K');
    await page.locator('.search-dialog').waitFor();
    await page.locator('.search-dialog input').fill('EL-1207');
    await page.locator('.search-result').first().waitFor();
    await page.evaluate(() => { window.__phase5SearchStart = performance.now(); });
    await page.keyboard.press('Enter');
    await waitForState(page, () => {
      const state = window.__rapideloop.getState();
      return state.focusedId === 'EL-1207' && state.selectedId === 'EL-1207' && state.floorId === '2F';
    });
    await waitForMove(page, beforeSearchMove);
    await page.waitForTimeout(300);
    const search = await page.evaluate(() => ({
      telemetry: window.__rapideloop.getTelemetry(),
      searchStart: window.__phase5SearchStart,
      refs: {
        root: document.getElementById('root') === window.__phase5Refs.root,
        shell: document.querySelector('.ops-shell') === window.__phase5Refs.shell,
        stage: document.querySelector('.map-stage') === window.__phase5Refs.stage,
        canvas: document.querySelector('canvas') === window.__phase5Refs.canvas,
        inspector: document.querySelector('.inspector') === window.__phase5Refs.inspector
      },
      state: window.__rapideloop.getState()
    }));
    const searchMove = search.telemetry.lastMove;
    const searchStartMs = searchMove.startedAt - search.searchStart;
    report.measurements.searchFocus = {
      cameraStartMs: Number(searchStartMs.toFixed(2)),
      durationMs: searchMove.durationMs,
      fps: searchMove.fps,
      rollingFps: search.telemetry.rollingFps
    };
    check('搜索到相机开始移动 <100ms', searchStartMs >= 0 && searchStartMs < 100, String(searchStartMs));
    check('聚焦完成 <800ms', searchMove.durationMs < 800, String(searchMove.durationMs));
    check('聚焦动画维持 60fps 目标', searchMove.fps >= 60, String(searchMove.fps));
    check('搜索聚焦不整页重绘', search.refs.root && search.refs.shell && search.refs.stage
      && search.refs.canvas && search.refs.inspector);
    check('键盘搜索后进入 2F 设备检查器', search.state.floorId === '2F'
      && (await page.locator('.inspector').innerText()).includes('07 号客梯'));
    check('搜索完成后会话线程无页面异常', report.errors.length === 0, JSON.stringify(report.errors));
    await shot(page, '04-monitor-search-focus-1207.png');

    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    const focus = await page.evaluate(() => {
      const active = document.activeElement;
      if (!active) return null;
      const style = getComputedStyle(active);
      return {
        tag: active.tagName,
        label: active.getAttribute('aria-label') || active.textContent?.trim().slice(0, 30) || '',
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth
      };
    });
    report.measurements.keyboardFocus = focus;
    check('键盘 Tab 焦点可见', Boolean(focus) && focus.outlineStyle !== 'none' && parseFloat(focus.outlineWidth) > 0,
      JSON.stringify(focus));

    const reducedContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce'
    });
    const reducedPage = await reducedContext.newPage();
    reducedPage.on('pageerror', (error) => report.errors.push(`reduced pageerror: ${error.message}`));
    await reducedPage.goto(`${base}#/monitor?building=12&floor=1F&mode=3d`, { waitUntil: 'networkidle' });
    await reducedPage.waitForFunction(() => Boolean(window.__rapideloop?.getTelemetry), { timeout: 15000 });
    await reducedPage.waitForTimeout(600);
    check('浏览器减少动态模式已生效', await reducedPage.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches));
    const reducedBefore = await reducedPage.evaluate(() => window.__rapideloop.getTelemetry().moveCounter);
    await reducedPage.keyboard.press('Control+K');
    await reducedPage.locator('.search-dialog').waitFor();
    await reducedPage.locator('.search-dialog input').fill('EL-1207');
    await reducedPage.locator('.search-result').first().waitFor();
    await reducedPage.keyboard.press('Enter');
    await waitForMove(reducedPage, reducedBefore);
    const reducedMove = await reducedPage.evaluate(() => window.__rapideloop.getTelemetry().lastMove);
    report.measurements.reducedMotion = { requestedDurationMs: reducedMove.requestedDurationMs, durationMs: reducedMove.durationMs };
    check('减少动态时聚焦直接落位', reducedMove.requestedDurationMs === 0 && reducedMove.durationMs === 0,
      JSON.stringify(report.measurements.reducedMotion));
    await reducedPage.waitForTimeout(400);
    await shot(reducedPage, '05-monitor-reduced-focus.png');
    await reducedContext.close();

    await context.close();
  } finally {
    await browser.close();
  }

  fs.writeFileSync(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ok: true, checks: checks.length, evidence, measurements: report.measurements }, null, 2));
}

main().catch((error) => {
  console.error(error);
  try {
    fs.writeFileSync(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2));
  } catch { /* best effort */ }
  process.exit(1);
});
