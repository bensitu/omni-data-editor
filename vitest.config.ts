import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: [
      'packages/core/test/**/*.test.ts',
      'tests/persistence-http/**/*.test.ts',
      'tests/release/**/*.test.mjs',
    ],
  },
});
