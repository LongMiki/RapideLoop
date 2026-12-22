import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(root, 'src'),
      '@contracts': path.resolve(root, '..', 'spikes', 'shared', 'twin-contracts.ts')
    }
  },
  test: {
    environment: 'node',
    include: ['src/test/**/*.test.ts'],
    restoreMocks: true
  }
});
