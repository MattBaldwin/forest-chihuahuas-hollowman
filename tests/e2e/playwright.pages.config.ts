import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { PAGES_BASE, PAGES_ORIGIN, PAGES_PORT } from './support/pages-env';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const ci = Boolean(process.env.CI);

/**
 * Smoke test of the GitHub Pages preview build (#163): the static single-player client served
 * under a sub-path, with no game server. It runs against `vite preview --base <sub-path>`.
 *
 * - By default it builds the client like the Pages workflow does (base path, no sourcemaps,
 *   multiplayer off, look-dev on) into `dist-pages`.
 * - `PAGES_DIST=<dir>` tests a build that already exists instead: the workflow builds once and
 *   tests the very files it uploads.
 *
 * Traces are off by default (`--trace off` in CI).
 */
const dist = process.env.PAGES_DIST ?? 'dist-pages';
const build = process.env.PAGES_DIST
  ? ''
  : 'pnpm --filter @fch/client exec vite build --outDir dist-pages --emptyOutDir --logLevel warn && ';

export default defineConfig({
  testDir: './pages',
  timeout: 90_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: 0,
  reporter: ci ? [['github'], ['list']] : 'list',
  outputDir: './test-results-pages',
  use: {
    baseURL: `${PAGES_ORIGIN}${PAGES_BASE}`,
    // WebGL in headless Chromium without a GPU.
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command:
      build +
      `pnpm --filter @fch/client exec vite preview --outDir ${dist} --base ${PAGES_BASE}` +
      ` --port ${PAGES_PORT} --strictPort`,
    cwd: repoRoot,
    url: `${PAGES_ORIGIN}${PAGES_BASE}`,
    env: {
      FCH_BASE_PATH: PAGES_BASE,
      FCH_SOURCEMAPS: 'false',
      VITE_MULTIPLAYER: 'off',
      VITE_LOOKDEV: 'on',
      // `?kit=1`, `?spawn=` and `?phase=`, as the Pages workflow builds it (the WebKit guard, #215).
      VITE_TEST_KIT: 'on',
    },
    reuseExistingServer: !ci,
    timeout: 180_000,
  },
});
