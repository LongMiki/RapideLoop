import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Vite/esbuild occasionally fails to clean up its temp directory when the
// process TEMP points at a locked/user profile location. Point both TypeScript
// and Vite at a project-local temp directory so `npm run build` is repeatable.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = path.join(root, 'node_modules', '.cache', 'rapideloop-build');
mkdirSync(tempDir, { recursive: true });
const env = { ...process.env, TEMP: tempDir, TMP: tempDir, TMPDIR: tempDir };

function run(relativeBin, args) {
  const result = spawnSync(process.execPath, [path.join(root, 'node_modules', relativeBin), ...args], {
    cwd: root,
    env,
    stdio: 'inherit'
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run('typescript/bin/tsc', ['--noEmit']);
// Vite 7 leaves hashed files from earlier builds behind in this checkout.
// Clear the served directory explicitly so a committed prebuilt build is lean
// and every asset URL belongs to the current source. Node's fs.rmSync is a
// no-op for this checkout's non-ASCII Windows path, so use PowerShell there.
const distDir = path.join(root, 'dist');
if (process.platform === 'win32' && existsSync(distDir)) {
  const cleanup = spawnSync('powershell.exe', [
    '-NoProfile',
    '-Command',
    'Remove-Item -LiteralPath $env:RAPIDELOOP_DIST -Recurse -Force -ErrorAction Stop'
  ], {
    env: { ...env, RAPIDELOOP_DIST: distDir },
    stdio: 'inherit'
  });
  if (cleanup.status !== 0) process.exit(cleanup.status ?? 1);
} else {
  rmSync(distDir, { recursive: true, force: true });
}
run('vite/bin/vite.js', ['build']);
