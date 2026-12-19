import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { CLIENT_PORT, CLIENT_URL, SERVER_PORT, SERVER_URL } from './support/env';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const ci = Boolean(process.env.CI);

/**
 * Starts the real game server (built: `pnpm build` first) and the client dev server, then
 * drives several browsers against them. The client runs in development mode because the specs
 * read game state through its dev-only debugging handles (`window.__FCH__`, `__FCH_SESSION__`).
 *
 * Traces are off by default (`--trace off` in CI); CI re-runs failures with traces on.
 */
export default defineConfig({
  testDir: './specs',
  timeout: 60_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: 0,
  reporter: ci ? [['github'], ['list']] : 'list',
  use: {
    baseURL: CLIENT_URL,
    viewport: { width: 1100, height: 650 },
    // WebGL in headless Chromium without a GPU.
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: [
    {
      command: 'node apps/server/dist/main.js',
      cwd: repoRoot,
      url: `${SERVER_URL}/health`,
      env: {
        PORT: String(SERVER_PORT),
        HOST: '0.0.0.0',
        ALLOWED_ORIGINS: CLIENT_URL,
        LOG_LEVEL: 'warn',
      },
      reuseExistingServer: !ci,
      timeout: 60_000,
    },
    {
      command: `pnpm --filter @fch/client exec vite --port ${CLIENT_PORT} --strictPort --bypass-lock`,
      cwd: repoRoot,
      url: CLIENT_URL,
      env: { VITE_SERVER_URL: SERVER_URL },
      reuseExistingServer: !ci,
      timeout: 120_000,
    },
  ],
});
