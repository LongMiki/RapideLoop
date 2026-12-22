#!/usr/bin/env node
'use strict';
const { chromium } = require(require('node:path').join(require('node:os').homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('./serve.cjs');

const VIEWPORT = { width: 1440, height: 900 };
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const evidence = path.join(__dirname, 'evidence', 'plan3d-' + stamp);
const report = {
  generatedAt: new Date().toISOString(),
  browser: '',
  viewport: VIEWPORT,
  environment: {},
  checks: [],
  transitions: [],
  interactions: {},
  reducedMotion: {},
  pageErrors: [],
  consoleErrors: [],
  screenshots: [],
  notes: []
};

function check(name, pass, detail) {
  report.checks.push({ name, pass: Boolean(pass), detail });
}
function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}
function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
async function getState(page) {
  return page.evaluate(() => window.RapidLoopValidation.getState());
}
async function waitForReady(page) {
  await page.waitForFunction(() => window.__rapideloopPlan3dReady === true, { timeout: 30000 });
}
async function waitForMode(page, mode) {
  await page.waitForFunction((mode) => {
    const state = window.RapidLoopValidation.getState();
    return state.mode === mode && !state.transitioning;
  }, mode, { timeout: 12000 });
}
async function switchByButton(page, mode) {
  await page.locator(`.mode-switch button[data-mode="${mode}"]`).click();
  await waitForMode(page, mode);
  return getState(page);
}
async function screenshot(page, name) {
  const file = path.join(evidence, name);
  await page.screenshot({ path: file });
  report.screenshots.push(name);
  return file;
}

(async () => {
  const server = createServer();
  let browser;
  try {
    fs.mkdirSync(evidence, { recursive: true });
    const port = await listen(server);
    const base = 'http://127.0.0.1:' + port + '/plan3d/';
    report.environment.url = base;
    report.environment.viewport = VIEWPORT;
    report.environment.engine = 'Three.js (installed from package.json)';
    report.environment.design = 'clean 3F TwinFloor fixture; scale from the visible 5 m bar';

    browser = await chromium.launch({
      executablePath: process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      headless: true
    });
    report.browser = browser.version();

    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', (error) => report.pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') report.consoleErrors.push(message.text());
    });

    const started = Date.now();
    await page.goto(base, { waitUntil: 'networkidle' });
    await waitForReady(page);
    report.loadMs = Date.now() - started;
    await page.evaluate(() => {
      window.__rlLongTasks = [];
      try {
        window.__rlLongTaskObserver = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) window.__rlLongTasks.push(Math.round(entry.duration * 10) / 10);
        });
        window.__rlLongTaskObserver.observe({ entryTypes: ['longtask'] });
      } catch {}
    });

    const initial = await getState(page);
    report.initial = initial;
    check('initial mode is plan', initial.mode === 'plan', initial.mode);
    check('initial scene has one floors geometry set', initial.counts.spaces === 6 && initial.counts.walls === 30 && initial.counts.doors === 2 && initial.counts.shafts === 2, initial.counts);
    check('initial plan walls are compressed', Math.abs(initial.wallScale - 0.015) < 0.001 && initial.elevationT === 0, { wallScale: initial.wallScale, elevationT: initial.elevationT });
    check('initial selection is door-a', initial.selectedId === 'door-a', initial.selectedId);
    await screenshot(page, '01-plan.png');

    // Mark a live scene graph node. If switching recreated the scene/geometry,
    // this sentinel would disappear.
    const sentinel = await page.evaluate(() => {
      const walls = window.RapidLoopValidation.scene.getObjectByName('walls');
      walls.userData.__validationSentinel = 'kept-same-scene';
      return {
        sceneUuid: window.RapidLoopValidation.scene.uuid,
        wallMeshes: walls.children.filter((child) => child.isMesh).length,
        wallChildren: walls.children.length
      };
    });
    report.sceneIdentityBefore = sentinel;

    // 1) Map click selection: click the DOM label over lift B. Labels are
    // pointer-events:none, so the click falls through to the WebGL canvas.
    const liftB = page.locator('.twin-label.elevator', { hasText: '梯门 B' });
    const liftBBox = await liftB.boundingBox();
    await page.mouse.click(liftBBox.x + liftBBox.width / 2, liftBBox.y + liftBBox.height / 2);
    await page.waitForFunction(() => window.RapidLoopValidation.getState().selectedId === 'door-b', { timeout: 3000 });
    check('map click selects lift B', (await getState(page)).selectedId === 'door-b', 'door-b');
    await screenshot(page, '02-plan-selected-b.png');

    await page.locator('.door-buttons [data-door="door-a"]').click();
    check('HUD selector selects lift A', (await getState(page)).selectedId === 'door-a', 'door-a');

    // 2) First plan -> 3D transition through the visible UI button.
    const cold = await switchByButton(page, '3d');
    const coldTransition = cold.lastTransition;
    report.transitions.push({ name: 'plan→3d (first)', ...coldTransition });
    check('first plan→3d switch completes', cold.mode === '3d' && cold.elevationT === 1 && cold.wallScale === 1, { mode: cold.mode, elevationT: cold.elevationT, wallScale: cold.wallScale });
    check('first plan→3d controls enabled', cold.controlsEnabled === true, cold.controlsEnabled);
    check('first plan→3d lasts about 620 ms', coldTransition.durationMs >= 550 && coldTransition.durationMs <= 900, coldTransition.durationMs);
    check('first plan→3d has no dropped-frame spike', coldTransition.maxFrameIntervalMs <= 100, coldTransition.maxFrameIntervalMs);
    check('selection survives plan→3d', cold.selectedId === 'door-a', cold.selectedId);
    check('geometry survives plan→3d', cold.geometryHash === initial.geometryHash && cold.sceneUuid === initial.sceneUuid, { geometryHash: cold.geometryHash, sceneUuid: cold.sceneUuid });
    const sentinelAfter3d = await page.evaluate(() => {
      const walls = window.RapidLoopValidation.scene.getObjectByName('walls');
      return { sentinel: walls.userData.__validationSentinel, sceneUuid: window.RapidLoopValidation.scene.uuid };
    });
    report.sceneIdentityAfter3d = sentinelAfter3d;
    check('same scene graph after 3D switch', sentinelAfter3d.sentinel === 'kept-same-scene' && sentinelAfter3d.sceneUuid === sentinel.sceneUuid, sentinelAfter3d);
    await screenshot(page, '03-3d.png');

    // 3) Warm round trip measures a repeated transition (no cold start).
    const back = await switchByButton(page, 'plan');
    check('3D→plan returns to compressed walls', back.mode === 'plan' && back.elevationT === 0 && Math.abs(back.wallScale - 0.015) < 0.001, { mode: back.mode, elevationT: back.elevationT, wallScale: back.wallScale });
    const warm = await switchByButton(page, '3d');
    report.transitions.push({ name: 'plan→3d (warm)', ...warm.lastTransition });
    check('warm plan→3d remains smooth', warm.lastTransition.maxFrameIntervalMs <= 100 && warm.lastTransition.durationMs >= 550 && warm.lastTransition.durationMs <= 900, warm.lastTransition);

    // 4) Orbit in 3D: left-drag on the canvas must move the camera but keep
    // the same geometry and selection.
    const beforeOrbit = await getState(page);
    await page.mouse.move(720, 430);
    await page.mouse.down();
    await page.mouse.move(900, 480, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const afterOrbit = await getState(page);
    const orbitDistance = dist(beforeOrbit.camera.position, afterOrbit.camera.position);
    report.interactions.orbit = { before: beforeOrbit.camera.position, after: afterOrbit.camera.position, cameraMoved: Number(orbitDistance.toFixed(2)) };
    check('3D left-drag orbits the camera', orbitDistance > 1 && afterOrbit.mode === '3d', report.interactions.orbit);
    await screenshot(page, '04-3d-orbit.png');

    // 5) Selected entity is preserved through the return switch.
    await page.locator('.door-buttons [data-door="door-b"]').click();
    check('HUD selector selects lift B while in 3D', (await getState(page)).selectedId === 'door-b', 'door-b');
    await screenshot(page, '05-3d-selected-b.png');
    const backWithB = await switchByButton(page, 'plan');
    check('selection survives 3D→plan', backWithB.selectedId === 'door-b', backWithB.selectedId);
    check('body mode and aria state follow switch', (await page.locator('body').getAttribute('data-mode')) === 'plan' && (await page.locator('.mode-switch button[data-mode="plan"]').getAttribute('aria-pressed')) === 'true', 'plan');
    await screenshot(page, '06-plan-selected-b.png');

    // 6) Plan mode basic navigation: drag pans, wheel zooms.
    const planBefore = await getState(page);
    await page.mouse.move(650, 400);
    await page.mouse.down();
    await page.mouse.move(750, 455, { steps: 5 });
    await page.mouse.up();
    const planPan = await getState(page);
    await page.mouse.move(650, 400);
    await page.mouse.wheel(0, -320);
    await page.waitForTimeout(80);
    const planZoom = await getState(page);
    report.interactions.plan = { before: planBefore.camera.position, afterPan: planPan.camera.position, afterZoom: planZoom.camera.position };
    check('plan drag pans the camera', dist(planBefore.camera.position, planPan.camera.position) > 0.2, report.interactions.plan);
    check('plan wheel zooms the camera', Math.abs(planZoom.camera.position[1] - planPan.camera.position[1]) > 0.5, report.interactions.plan);
    await screenshot(page, '07-plan-pan-zoom.png');

    await page.locator('[data-action="reset"]').click();
    const resetPlan = await getState(page);
    check('reset returns plan camera home', Math.abs(resetPlan.camera.position[1] - initial.camera.position[1]) < 0.05, resetPlan.camera.position);

    // 7) Pointer interaction interrupts an in-flight transition. The current
    // design snaps to the target mode instead of leaving a half-controlled
    // camera; the transition is marked interrupted.
    await page.evaluate(() => window.RapidLoopValidation.setMode('3d'));
    await page.waitForTimeout(140);
    await page.mouse.click(720, 500);
    await page.waitForFunction(() => {
      const state = window.RapidLoopValidation.getState();
      return state.mode === '3d' && !state.transitioning;
    }, { timeout: 5000 });
    const interrupted = await getState(page);
    report.interactions.interrupt = interrupted.lastTransition;
    check('user pointer interrupts the transition', interrupted.lastTransition && interrupted.lastTransition.interrupted === true, interrupted.lastTransition);
    check('interrupted target reaches 3D', interrupted.mode === '3d' && interrupted.elevationT === 1, { mode: interrupted.mode, elevationT: interrupted.elevationT });

    await page.waitForTimeout(200);
    const longTasks = await page.evaluate(() => window.__rlLongTasks || []);
    report.longTasks = longTasks;

    // 8) Reduced motion: the same switch must remain usable and instantaneous.
    const reducedContext = await browser.newContext({ viewport: VIEWPORT, reducedMotion: 'reduce' });
    const reducedPage = await reducedContext.newPage();
    reducedPage.on('pageerror', (error) => report.pageErrors.push('reduced: ' + error.message));
    await reducedPage.goto(base, { waitUntil: 'networkidle' });
    await waitForReady(reducedPage);
    const reducedInitial = await getState(reducedPage);
    await reducedPage.locator('.mode-switch button[data-mode="3d"]').click();
    await waitForMode(reducedPage, '3d');
    const reduced = await getState(reducedPage);
    report.reducedMotion = {
      mediaMatches: await reducedPage.evaluate(() => window.RapidLoopValidation.reducedMotion),
      initialMode: reducedInitial.mode,
      finalMode: reduced.mode,
      lastTransition: reduced.lastTransition
    };
    check('prefers-reduced-motion is detected', report.reducedMotion.mediaMatches === true, report.reducedMotion.mediaMatches);
    check('reduced-motion switch is immediate', reduced.mode === '3d' && reduced.lastTransition && reduced.lastTransition.durationMs <= 50, reduced.lastTransition);
    check('reduced-motion still enables 3D controls', reduced.controlsEnabled === true, reduced.controlsEnabled);
    await screenshot(reducedPage, '08-reduced-motion-3d.png');
    await reducedContext.close();

    // 9) Mid-transition evidence from a separate page. Capture around the
    // middle of the 620 ms camera/elevation animation.
    const midContext = await browser.newContext({ viewport: VIEWPORT });
    const midPage = await midContext.newPage();
    await midPage.goto(base, { waitUntil: 'networkidle' });
    await waitForReady(midPage);
    await midPage.evaluate(() => window.RapidLoopValidation.setMode('3d'));
    await midPage.waitForTimeout(220);
    await screenshot(midPage, '09-transition-mid.png');
    await midContext.close();

    const finalState = await getState(page);
    check('geometry hash never changes during the session', finalState.geometryHash === initial.geometryHash, finalState.geometryHash);
    check('no page errors', report.pageErrors.length === 0, report.pageErrors);
    check('no browser console errors', report.consoleErrors.length === 0, report.consoleErrors);

    report.finalState = finalState;
    report.notes = [
      'This spike uses a clean 3F TwinFloor fixture (6 spaces, 30 walls, 2 lift doors); it intentionally does not use the imperfect Phase 0 PNG parser output, so camera/geometry behavior is isolated.',
      'Plan and 3D share one WebGL scene, one wall group and one set of room meshes. Switching animates camera, wall height and labels; it does not rebuild the scene.',
      'The selected lift and all geometry IDs survive every mode switch.',
      'Headless Edge exposes a high requestAnimationFrame cadence on this machine; transition FPS is therefore reported as observed, not as a claim about a specific display refresh rate.',
      'Video capture was not generated because the installed Playwright runtime lacks its ffmpeg helper; the runnable page is the primary interactive evidence.'
    ];
    report.summary = {
      checksPassed: report.checks.filter((item) => item.pass).length,
      checksTotal: report.checks.length,
      failed: report.checks.filter((item) => !item.pass)
    };
    fs.writeFileSync(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2), 'utf8');

    const gallery = `<!doctype html><html lang="zh"><meta charset="utf-8"><title>RapideLoop plan/3D validation</title>
<style>body{margin:24px;background:#f3f0ea;color:#1d2438;font:14px/1.5 system-ui,'Microsoft YaHei',sans-serif}article{display:grid;grid-template-columns:1.2fr 1fr;gap:20px;background:#fffefc;border:1px solid #dce1e7;border-radius:14px;padding:16px;margin:16px 0}img{width:100%;border:1px solid #dce1e7;border-radius:8px}h1{font-size:26px}code{font:12px Consolas,monospace}li{font-size:12px}</style>
<h1>RapideLoop Phase 0 · Three.js 同一几何平面 / 立体切换</h1>
<p>${report.summary.checksPassed}/${report.summary.checksTotal} checks passed · ${report.loadMs} ms load · ${coldTransition.durationMs} ms first switch · ${coldTransition.frameCount} frames · ${coldTransition.fps} fps (headless rAF)</p>
<ul>${report.checks.map((item) => `<li>${item.pass ? 'PASS' : 'FAIL'} — ${item.name}</li>`).join('')}</ul>
${report.screenshots.map((file) => `<article><div><img src="${file}" alt="${file}"></div><div><h2>${file}</h2><pre>${JSON.stringify(report.transitions, null, 2)}</pre></div></article>`).join('')}
</html>`;
    fs.writeFileSync(path.join(evidence, 'index.html'), gallery, 'utf8');
    console.log(JSON.stringify({
      evidence,
      loadMs: report.loadMs,
      checks: report.summary,
      transitions: report.transitions,
      interactions: report.interactions,
      reducedMotion: report.reducedMotion,
      pageErrors: report.pageErrors,
      consoleErrors: report.consoleErrors
    }, null, 2));
  } catch (error) {
    console.error(error && error.stack || error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
})();
