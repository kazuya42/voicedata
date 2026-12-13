import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
  resolve: {
    alias: {
      '../../../src/lib/types': path.resolve(import.meta.dirname, 'test/mocks/types.ts'),
      '../../../src/lib/llm': path.resolve(import.meta.dirname, 'test/mocks/llm.ts'),
      '../../../src/lib/http': path.resolve(import.meta.dirname, 'test/mocks/http.ts'),
    },
  },
});
