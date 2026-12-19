import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts'],
      // Bible: 100% coverage of the RNG and the view-cone test.
      thresholds: { lines: 100, functions: 100, branches: 100, statements: 100 },
    },
  },
});
