const { chromium } = require(process.env.PLAYWRIGHT_PATH || require('node:path').join(require('node:os').homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const fs = require('node:fs');
const path = require('node:path');
const { createMapServer } = require('../../output/S3/product/map-server.cjs');

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const evidence = path.join(__dirname, 'evidence', 'baseline-' + stamp);
const report = {
  generatedAt: new Date().toISOString(),
  browser: '',
  viewport: { width: 1440, height: 810 },
  environment: { url: '', note: 'local ephemeral map server, seeded fixtures, no CPU throttle' },
  load: {},
  routeSwitch: [],
  interactions: [],
  fullRenderOperations: [],
  longTasks: [],
  pageErrors: [],
  screenshots: []
};

function listen(server) {
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

async function observeMutations(page) {
  await page.evaluate(() => {
    window.__rlMutations = { added: 0, removed: 0, records: 0 };
    window.__rlObserver = new MutationObserver(records => {
      window.__rlMutations.records += records.length;
      for (const record of records) {
        window.__rlMutations.added += record.addedNodes.length;
        window.__rlMutations.removed += record.removedNodes.length;
      }
    });
    window.__rlObserver.observe(document.querySelector('#app'), { childList: true, subtree: true });
    window.__rlProbe = document.querySelector('#app').firstElementChild;
  });
}

async function readMutations(page) {
  return page.evaluate(() => {
    window.__rlObserver?.disconnect();
    return {
      ...window.__rlMutations,
      sameRootNode: window.__rlProbe === document.querySelector('#app').firstElementChild
    };
  });
}

async function timeUi(page, action, ready) {
  const start = await page.evaluate(() => performance.now());
  await action();
  await ready();
  const end = await page.evaluate(() => performance.now());
  return Math.round((end - start) * 10) / 10;
}

(async () => {
  const server = createMapServer();
  let browser;
  try {
    fs.mkdirSync(evidence, { recursive: true });
    const port = await listen(server);
    const base = 'http://127.0.0.1:' + port + '/output/S3/';
    report.environment.url = base;

    browser = await chromium.launch({
      executablePath: process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      headless: true
    });
    report.browser = browser.version();
    const context = await browser.newContext({ viewport: report.viewport });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    const started = Date.now();
    await page.goto(base + '#/monitor');
    await page.locator('.scene').waitFor();
    await page.getByRole('heading', { name: '中央客梯区', level: 1 }).waitFor();
    report.load.monitorReadyMs = Date.now() - started;
    await page.evaluate(() => {
      window.__rlLongTasks = [];
      try {
        window.__rlLongObserver = new PerformanceObserver(list => {
          for (const entry of list.getEntries()) window.__rlLongTasks.push(Math.round(entry.duration * 10) / 10);
        });
        window.__rlLongObserver.observe({ entryTypes: ['longtask'] });
      } catch {}
    });
    report.load.navigation = await page.evaluate(() => {
      const n = performance.getEntriesByType('navigation')[0];
      return {
        domContentLoadedMs: Math.round(n.domContentLoadedEventEnd * 10) / 10,
        loadEventMs: Math.round(n.loadEventEnd * 10) / 10,
        transferSize: n.transferSize,
        encodedBodySize: n.encodedBodySize
      };
    });
    await page.screenshot({ path: path.join(evidence, 'monitor-initial.png') });
    report.screenshots.push('monitor-initial.png');

    const routeNames = ['devices', 'logs', 'analysis', 'permissions', 'settings'];
    for (const route of routeNames) {
      let duration;
      if (route === 'devices') {
        duration = await timeUi(page, async () => {
          await page.locator('button[aria-label="导航菜单"]').click();
          await page.locator('#panel a[href="#/devices"]').click();
        }, async () => {
          await page.getByRole('heading', { name: '设备管理', level: 1 }).waitFor();
          await page.locator('article[data-page="devices"][data-state="ready"]').waitFor();
        });
      } else {
        duration = await timeUi(page, async () => {
          await page.locator('.sidebar nav a[href="#/' + route + '"]').click();
        }, async () => {
          await page.getByRole('heading', { name: ({ logs: '日志管理', analysis: '数据分析', permissions: '权限管理', settings: '系统设置' })[route], level: 1 }).waitFor();
          if (route === 'logs' || route === 'analysis') await page.locator('article[data-page="' + route + '"][data-state="ready"]').waitFor();
        });
      }
      report.routeSwitch.push({ route, from: 'previous route', durationMs: duration });
    }
    const backToMonitor = await timeUi(page, async () => {
      await page.getByRole('link', { name: '返回室内监控' }).click();
    }, async () => {
      await page.locator('.scene').waitFor();
      await page.getByRole('heading', { name: '中央客梯区', level: 1 }).waitFor();
    });
    report.routeSwitch.push({ route: 'monitor', from: 'settings', durationMs: backToMonitor });

    // Floor switch: the current implementation calls global render().
    await observeMutations(page);
    const floorStart = await page.evaluate(() => performance.now());
    await page.locator('[data-act="floor"][data-value="2F"]').click();
    await page.getByRole('heading', { name: '二层室内定位', level: 1 }).waitFor();
    const floorMs = await page.evaluate(() => performance.now()) - floorStart;
    const floorMutation = await readMutations(page);
    report.interactions.push({
      id: 'switch-floor-to-2F',
      durationMs: Math.round(floorMs * 10) / 10,
      fullPageRootReplaced: !floorMutation.sameRootNode,
      mutationNodes: { added: floorMutation.added, removed: floorMutation.removed, records: floorMutation.records },
      note: 'global render() rebuilds #app, including every map layer and pin'
    });

    // Plan toggle: current "立体/平面" switch is an image variant change plus global render.
    await observeMutations(page);
    const planStart = await page.evaluate(() => performance.now());
    await page.locator('[data-act="plan"]').click();
    await page.getByRole('heading', { name: '一层室内平面', level: 1 }).waitFor();
    const planMs = await page.evaluate(() => performance.now()) - planStart;
    const planMutation = await readMutations(page);
    report.interactions.push({
      id: 'plan-stereo-toggle',
      durationMs: Math.round(planMs * 10) / 10,
      fullPageRootReplaced: !planMutation.sameRootNode,
      mutationNodes: { added: planMutation.added, removed: planMutation.removed, records: planMutation.records },
      note: 'surface-level shortcut; no geometric 3D rotate/pan/zoom exists'
    });

    // Queue selection: calls locateDevice(); switches floor and replaces the page.
    await observeMutations(page);
    const queueStart = await page.evaluate(() => performance.now());
    await page.locator('.alarm[data-id="EL-1207"]').click();
    await page.locator('.pin[aria-pressed="true"][data-id="EL-1207"]').waitFor();
    const queueMs = await page.evaluate(() => performance.now()) - queueStart;
    const queueMutation = await readMutations(page);
    report.interactions.push({
      id: 'queue-select-EL-1207',
      durationMs: Math.round(queueMs * 10) / 10,
      fullPageRootReplaced: !queueMutation.sameRootNode,
      mutationNodes: { added: queueMutation.added, removed: queueMutation.removed, records: queueMutation.records },
      note: 'locateDevice switches floor and selected, but there is no camera focus animation'
    });

    // Search result: verify whether selecting a device result actually focuses the map.
    await page.reload();
    await page.locator('.scene').waitFor();
    await page.getByRole('button', { name: '搜索楼宇、梯号或事件编号' }).click();
    await page.locator('#query').fill('EL-1207');
    await page.locator('#results [data-act="device"][data-id="EL-1207"]').click();
    await page.locator('#panel').waitFor();
    const searchState = await page.evaluate(() => ({
      floor: viewState.floor,
      selected: viewState.selected,
      mapPinPressed: document.querySelectorAll('.pin[aria-pressed="true"]').length,
      panelTitle: document.querySelector('#panel h2')?.textContent || '',
      panelOpen: document.querySelector('#panel')?.open || false
    }));
    report.interactions.push({
      id: 'search-EL-1207-result',
      result: searchState,
      searchResultFocusesMap: Boolean(searchState.selected) && searchState.mapPinPressed > 0,
      note: 'search result opens a summary panel only; queue entry and search have different behavior'
    });
    await page.screenshot({ path: path.join(evidence, 'search-result-panel.png') });
    report.screenshots.push('search-result-panel.png');
    await page.keyboard.press('Escape');

    report.fullRenderOperations = [
      'theme switch (shell.changeTheme -> render)',
      'floor switch (start.handlers.floor -> render)',
      'plan/stereo toggle (start.handlers.plan -> render)',
      'queue/alarm selection (locateDevice -> render)',
      'clear detail card (start.handlers.clear -> render)',
      'demo role switch and map-import role switch (render/window.render)',
      'config save/cancel/retry (Governance.refreshApp -> render)',
      'route entry (presentRoute -> render/loadRoute)',
      'search result click: panel only, does not call locateDevice/render'
    ];
    report.longTasks = await page.evaluate(() => {
      window.__rlLongObserver?.disconnect();
      return window.__rlLongTasks || [];
    });
    report.pageErrors = pageErrors;
    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
    fs.mkdirSync(evidence, { recursive: true });
    fs.writeFileSync(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2));
    console.log('BROWSER_REPORT=' + path.join(evidence, 'report.json'));
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
