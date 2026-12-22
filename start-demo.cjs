#!/usr/bin/env node
'use strict';

// One-command local launcher: starts the Phase 4 Python worker (if it is not
// already running) and the Node map server.  The server persists demo state by
// default; pass --no-persist for a clean session. This keeps the worker as a
// child of the same launcher process on Windows, macOS and Linux.

const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = __dirname;
const args = process.argv.slice(2);
function argValue(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}
const port = Number(argValue('--port', process.env.PORT || 4173));
const workerPort = Number(argValue('--worker-port', process.env.WORKER_PORT || 8790));
const workerUrl = `http://127.0.0.1:${workerPort}`;
const projectPython = process.platform === 'win32'
  ? path.join(ROOT, '.venv', 'Scripts', 'python.exe')
  : path.join(ROOT, '.venv', 'bin', 'python');
const python = process.env.PYTHON
  || (fs.existsSync(projectPython) ? projectPython : (process.platform === 'win32' ? 'python' : 'python3'));
const children = [];
let stopping = false;

function stopChildren() {
  for (const child of children) {
    if (child && !child.killed) {
      try { child.kill(); } catch { /* ignore */ }
    }
  }
  children.length = 0;
}

function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  stopChildren();
  setTimeout(() => process.exit(code), 120);
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));
process.on('exit', stopChildren);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function workerReady() {
  try {
    const response = await fetch(`${workerUrl}/health`, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
}

async function main() {
  if (!fs.existsSync(path.join(ROOT, 'frontend', 'dist', 'index.html'))) {
    console.error('frontend/dist 不存在；请先执行：cd frontend && npm install && npm run build');
    process.exit(1);
  }

  if (!(await workerReady())) {
    console.log(`启动 Python 通用识别 worker（${workerUrl}）…`);
    const worker = spawn(python, ['-m', 'uvicorn', 'app:app', '--host', '127.0.0.1', '--port', String(workerPort)], {
      cwd: path.join(ROOT, 'worker'),
      stdio: 'inherit'
    });
    children.push(worker);
    worker.on('error', (error) => {
      console.error(`无法启动 worker：${error.message}`);
      stopAll(1);
    });
    let ready = false;
    for (let attempt = 0; attempt < 45; attempt += 1) {
      await sleep(700);
      if (await workerReady()) { ready = true; break; }
      if (worker.exitCode !== null) break;
    }
    if (!ready) {
      console.error('worker 未能在预期时间内启动；请安装 worker 依赖或查看 worker/README.md。');
      stopAll(1);
      return;
    }
    console.log(`worker 已启动：${workerUrl}`);
  } else {
    console.log(`复用已运行的 worker：${workerUrl}`);
  }

  console.log(`打开 http://127.0.0.1:${port}/app/ （Ctrl+C 停止）`);
  const serverArgs = [path.join(ROOT, 'output', 'S3', 'product', 'map-server.cjs'), '--port', String(port)];
  if (args.includes('--no-persist')) serverArgs.push('--no-persist');
  const server = spawn(process.execPath, serverArgs, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, RAPIDELOOP_WORKER_URL: workerUrl }
  });
  children.push(server);
  server.on('error', (error) => {
    console.error(`无法启动 Node 地图服务：${error.message}`);
    stopAll(1);
  });
  server.on('exit', (code) => stopAll(code ?? 0));
}

main().catch((error) => {
  console.error(error);
  stopAll(1);
});
