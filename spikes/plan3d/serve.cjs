#!/usr/bin/env node
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8'
};

function safePath(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0]);
  const requested = decoded === '/' ? '/plan3d/' : decoded;
  const target = path.resolve(ROOT, '.' + requested);
  const rootPrefix = ROOT + path.sep;
  if (target !== ROOT && !target.startsWith(rootPrefix)) return null;
  return target;
}

function createServer() {
  return http.createServer((req, res) => {
    let target;
    try { target = safePath(req.url || '/'); } catch { target = null; }
    if (!target) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Bad request');
    }
    fs.stat(target, (err, stat) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not found');
      }
      if (stat.isDirectory()) {
        const index = path.join(target, 'index.html');
        if (!fs.existsSync(index)) {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end('Directory listing disabled');
        }
        target = index;
      }
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, {
        'Content-Type': TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      fs.createReadStream(target).pipe(res);
    });
  });
}

if (require.main === module) {
  const portArg = process.argv.indexOf('--port');
  const port = Number(portArg >= 0 ? process.argv[portArg + 1] : (process.env.PORT || 4182));
  const server = createServer();
  server.listen(port, '127.0.0.1', () => {
    console.log('RapideLoop plan/3D validation: http://127.0.0.1:' + port + '/plan3d/');
  });
}

module.exports = { createServer, ROOT };
