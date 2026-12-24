'use strict';

/**
 * Rasterize the deterministic 60-second timeline.
 *
 * Prerequisites:
 *   node video/serve.cjs                 (or any static server on this workspace)
 *   python video/audio.py                (soundtrack.wav)
 *
 * Usage:
 *   node video/render.cjs --dpr=2 --out=video/out/frames-4k
 */

const fs = require('node:fs');
const path = require('node:path');

let playwright;
try {
  playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
} catch {
  playwright = require(path.join(require('node:os').homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
}
const { chromium } = playwright;

const here = __dirname;
const args = new Map(process.argv.slice(2).map((part) => {
  const [key, ...rest] = part.replace(/^--/, '').split('=');
  return [key, rest.join('=') || 'true'];
}));
const dpr = Number(args.get('dpr') || 2);
const fps = Number(args.get('fps') || 30);
const duration = Number(args.get('duration') || 60);
const start = Number(args.get('start') || 0);
const outDir = path.resolve(here, '..', args.get('out') || 'video/out/frames-4k');
const baseUrl = args.get('url') || 'http://127.0.0.1:8799/video/index.html';
const edgeCandidates = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft/Edge/Application/msedge.exe')
].filter(Boolean);
const executablePath = edgeCandidates.find((candidate) => fs.existsSync(candidate));

async function main() {
  if (!executablePath) throw new Error('Microsoft Edge was not found.');
  fs.mkdirSync(outDir, { recursive: true });

  const browser = await chromium.launch({ headless: true, executablePath });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: dpr
  });
  const page = await context.newPage();
  page.setDefaultTimeout(180000);
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 180000 });

  const firstFrame = Math.round(start * fps);
  const lastFrame = Math.round(duration * fps) - 1;
  const total = lastFrame - firstFrame + 1;
  const startedAt = Date.now();
  console.log(`rendering ${total} frames at ${fps}fps, dpr=${dpr}, ${outDir}`);
  for (let frame = firstFrame; frame <= lastFrame; frame += 1) {
    const time = frame / fps;
    await page.evaluate((value) => window.__seek(value), time);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    const filename = path.join(outDir, `frame-${String(frame).padStart(5, '0')}.jpg`);
    await page.screenshot({ path: filename, type: 'jpeg', quality: 95 });
    if (frame === firstFrame || (frame - firstFrame) % 30 === 0 || frame === lastFrame) {
      const elapsed = (Date.now() - startedAt) / 1000;
      const rendered = frame - firstFrame + 1;
      const remaining = elapsed / rendered * (total - rendered);
      console.log(`frame ${frame}/${lastFrame} (${time.toFixed(2)}s) — ${elapsed.toFixed(0)}s elapsed, ~${remaining.toFixed(0)}s left`);
    }
  }
  await browser.close();
  console.log('done');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
