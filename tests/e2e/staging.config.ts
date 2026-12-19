import { defineConfig } from '@playwright/test';

/**
 * Smoke test for a deployed staging environment (`pnpm e2e:staging`). Starts nothing: it
 * drives the deployed client and server named by `STAGING_CLIENT_URL` and
 * `STAGING_SERVER_URL` (see docs/deployment.md). The deployed build has no debug handles,
 * so the spec only uses the UI and plain HTTP.
 */
export default defineConfig({
  testDir: './staging',
  timeout: 90_000,
  expect: { timeout: 30_000 },
  workers: 1,
  retries: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: process.env.STAGING_CLIENT_URL,
    viewport: { width: 1100, height: 650 },
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
});
