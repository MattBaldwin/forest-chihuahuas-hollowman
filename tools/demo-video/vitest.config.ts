import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // The sound tests synthesize seconds of audio sample by sample. On a shared CI runner, with
    // every package's tests running at once, that can take longer than vitest's 5 s default.
    testTimeout: 30_000,
  },
});
