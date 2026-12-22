import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: '/app/',
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(root, 'src'),
      '@contracts': path.resolve(root, '..', 'spikes', 'shared', 'twin-contracts.ts')
    }
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    fs: { allow: [path.resolve(root, '..')] },
    // API and frozen fixture reads stay on the existing Node server. This
    // proxy is only for Vite dev; the production demo is served from /app/.
    proxy: {
      '/api': 'http://127.0.0.1:4173',
      '/output': 'http://127.0.0.1:4173'
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false
  }
});
