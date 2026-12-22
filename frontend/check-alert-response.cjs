const { chromium } = require(
  process.env.PLAYWRIGHT_PATH || require('node:path').join(
    require('node:os').homedir(),
    '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'
  )
);
const fs = require('node:fs');
const path = require('node:path');

const base = process.env.RAPIDELOOP_URL || 'http://127.0.0.1:4173/app/';
const browserPath = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const evidence = path.join(__dirname, 'evidence', `alert-response-${stamp}`);
const report = {
  startedAt: new Date().toISOString(),
  base,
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
async function waitForSelection(page, deviceId, floorId) {
  await page.waitForFunction(({ deviceId: id, floorId: floor }) => {
    const state = window.__rapideloop?.getState?.();
    return state?.selectedId === id && state?.floorId === floor;
  }, { deviceId, floorId });
}

async function main() {
  const browser = await chromium.launch({ executablePath: browserPath, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', (error) => report.errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => { if (message.type() === 'error') report.errors.push(`console: ${message.text()}`); });
    await page.goto(`${base}#/monitor?building=12&floor=1F&mode=3d`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__rapideloop?.getState), { timeout: 15000 });
    await page.waitForTimeout(800);

    const levels = await page.locator('.severity-command__level').evaluateAll((buttons) => buttons.map((button) => ({
      level: button.getAttribute('data-level'),
      text: button.textContent.trim(),
      glyph: Boolean(button.querySelector('.severity-glyph svg')),
      active: button.classList.contains('is-active')
    })));
    check('监控首屏展示四级告警响应带', levels.length === 4
      && levels.map((item) => item.level).join(',') === '1,2,3,4');
    check('四级告警各自带有不同形状与提醒方式', levels.every((item) => item.glyph)
      && levels[0].text.includes('强制提醒') && levels[1].text.includes('弹窗提醒')
      && levels[2].text.includes('应用内提示') && levels[3].text.includes('静默记录'));
    check('队列四条告警按等级显示形状和响应动作', (await page.locator('.alert-item').count()) === 4
      && (await page.locator('.alert-item .severity-glyph svg').count()) === 4
      && (await page.locator('.alert-item__response').allInnerTexts()).join('|').includes('立即响应'));
    check('初始未选中时没有救援路线', (await page.locator('.rescue-route-chip').count()) === 0);
    report.measurements.levels = levels;
    await shot(page, '01-monitor-1440-four-levels.png');

    await page.locator('.severity-command__cta').click();
    await waitForSelection(page, 'EL-1203', '1F');
    await page.waitForTimeout(700);
    const level1 = await page.evaluate(() => ({
      active: document.querySelector('.severity-command__level[data-level="1"]')?.classList.contains('is-active'),
      flow: document.querySelector('.rescue-flow')?.getAttribute('data-rescue-flow'),
      current: document.querySelector('.rescue-step.is-current')?.getAttribute('data-rescue-step'),
      route: document.querySelector('.rescue-route-chip')?.innerText || ''
    }));
    check('最高优先级 CTA 进入 03 号客梯救援流程', level1.active === true && level1.flow === '困人救援'
      && level1.current === 'verify');
    check('救援路线示意从门厅到 03 号客梯', level1.route.includes('入户门厅') && level1.route.includes('03 号客梯')
      && level1.route.includes('ETA 待核验'));
    check('一级救援流程有五步且已完成四步', (await page.locator('.rescue-step').count()) === 5
      && (await page.locator('.rescue-step.is-done').count()) === 4);
    report.measurements.level1 = level1;
    await shot(page, '02-level1-rescue-1440.png');

    await page.locator('.severity-command__level[data-level="2"]').click();
    await waitForSelection(page, 'EL-1207', '2F');
    await page.waitForTimeout(650);
    check('二级重要告警使用风险核实流程', await page.locator('.rescue-flow[data-rescue-flow="风险核实"]').count() === 1
      && (await page.locator('.rescue-step.is-current').getAttribute('data-rescue-step')) === 'verify');
    check('二级使用 2F 门厅到 07 号客梯的核实路线', (await page.locator('.rescue-route-chip').innerText()).includes('2F 门厅')
      && (await page.locator('.rescue-route-chip').innerText()).includes('07 号客梯'));

    await page.locator('.severity-command__level[data-level="3"]').click();
    await waitForSelection(page, 'EL-1201', '1F');
    await page.waitForTimeout(650);
    check('三级关注告警使用巡检流程', await page.locator('.rescue-flow[data-rescue-flow="异常巡检"]').count() === 1
      && (await page.locator('.rescue-step.is-current').getAttribute('data-rescue-step')) === 'inspect');
    check('三级使用入户门厅到 01 号客梯的巡检路线', (await page.locator('.rescue-route-chip').innerText()).includes('巡检路线')
      && (await page.locator('.rescue-route-chip').innerText()).includes('01 号客梯'));

    await page.locator('.severity-command__level[data-level="4"]').click();
    await waitForSelection(page, 'EL-1206', '2F');
    await page.waitForFunction(() => !document.querySelector('.rescue-route-chip'), { timeout: 5000 });
    await page.locator('.rescue-flow[data-rescue-flow="维保跟进"]').waitFor();
    await page.waitForTimeout(250);
    check('四级记录告警使用静默维保流程且不绘制救援路线',
      await page.locator('.rescue-flow[data-rescue-flow="维保跟进"]').count() === 1
      && (await page.locator('.rescue-route-chip').count()) === 0);
    check('四级告警仍显示知悉记录动作', (await page.locator('.rescue-flow__mode').innerText()).includes('知悉记录')
      && (await page.locator('.rescue-flow__mode').innerText()).includes('静默记录'));
    await shot(page, '03-level4-maintenance.png');

    await page.locator('.severity-command__cta').click();
    await waitForSelection(page, 'EL-1203', '1F');
    await page.waitForTimeout(650);
    check('右上最高优先级 CTA 可从四级快速回到一级救援', (await page.locator('.rescue-flow').getAttribute('data-rescue-flow')) === '困人救援'
      && (await page.locator('.rescue-route-chip').count()) === 1);

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(900);
    check('1280×720 告警响应带无横向溢出', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot(page, '04-level1-rescue-1280.png');

    await page.getByRole('button', { name: '切换到深色主题' }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.waitForTimeout(500);
    check('深色主题下四级响应带仍可读且无横向溢出', (await page.locator('.severity-command__level').count()) === 4
      && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot(page, '05-level1-dark.png');

    check('告警响应走查期间无页面异常', report.errors.length === 0, JSON.stringify(report.errors));
    await context.close();
  } finally {
    await browser.close();
  }

  fs.writeFileSync(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ok: true, checks: checks.length, evidence, measurements: report.measurements }, null, 2));
}

main().catch((error) => {
  console.error(error);
  try { fs.writeFileSync(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2)); } catch { /* best effort */ }
  process.exit(1);
});
