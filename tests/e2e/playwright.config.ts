import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { CLIENT_PORT, CLIENT_URL, SERVER_PORT, SERVER_URL } from './support/env';
import { portsInUse } from './support/ports-free';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const ci = Boolean(process.env.CI);
/**
 * Reuse servers already running on the test ports only when asked (`E2E_REUSE_SERVER=1`, #393):
 * otherwise a server left over from another checkout or an older run would be tested instead of
 * this tree. Without it, a run stops at once when either port is taken. Checked once, in the
 * runner: the workers load this file too, while the servers it started are up.
 */
const reuse = process.env.E2E_REUSE_SERVER === '1';
if (!reuse && process.env.TEST_WORKER_INDEX === undefined) {
  const taken = portsInUse([SERVER_PORT, CLIENT_PORT]);
  if (taken.length > 0)
    throw new Error(
      `End-to-end ports already in use: ${taken.join(', ')}. Something else (often the servers of ` +
        'an earlier or another checkout’s run) is listening there, and its code would be tested ' +
        'instead of this tree. Stop it first, or set E2E_REUSE_SERVER=1 to test it on purpose.',
    );
}

/**
 * Builds and starts the real game server and a production build of the client, then drives
 * several browsers against them. A build, not the dev server: nothing is compiled on demand
 * mid-test (the dev server re-optimizes dependencies it discovers late, such as the sim worker's,
 * and reloads the page), and it is what players load. The build differs from a release only by
 * `VITE_DEBUG_HANDLES=true`, which exposes the state handles the specs read
 * (`window.__FCH__`, `__FCH_SESSION__`), and it goes to its own folder (`dist-e2e`).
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
    // Chromium's own headless mode, not Playwright's default headless shell (#352): with the
    // pointer locked, the shell's compositor thread is fed a stream of zero-movement mouse moves
    // that takes more of it the longer a test runs, so frames grow from about 0.45 s to 5 s and
    // more within a minute. Every spec that locks the pointer slowed down with it.
    channel: 'chromium',
    // WebGL in headless Chromium without a GPU.
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: [
    {
      command: 'pnpm --filter @fch/server build && node apps/server/dist/main.js',
      cwd: repoRoot,
      url: `${SERVER_URL}/health`,
      env: {
        PORT: String(SERVER_PORT),
        HOST: '0.0.0.0',
        ALLOWED_ORIGINS: CLIENT_URL,
        // Lootable containers are off in every preset until their art passes review (#37).
        LOOT_CONTAINERS: 'on',
        // The downed rules too (#42), until their screens pass review.
        DOWNED_RULES: 'on',
        LOG_LEVEL: 'warn',
        // The Hollowman in chat (#230): the rehearsal arc (he wakes only when a player asks who
        // he is, so other specs never see him) and the API stand-in. Never a real model call.
        HOLLOWMAN_ARC: 'infiltrator-arc.rehearsal',
        HOLLOWMAN_VOICE: 'mock',
        ANTHROPIC_API_KEY: '',
      },
      reuseExistingServer: reuse,
      timeout: 120_000,
    },
    {
      command:
        'pnpm --filter @fch/client exec vite build --outDir dist-e2e --emptyOutDir --logLevel warn' +
        ` && pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port ${CLIENT_PORT} --strictPort`,
      cwd: repoRoot,
      url: CLIENT_URL,
      env: { VITE_SERVER_URL: SERVER_URL, VITE_DEBUG_HANDLES: 'true' },
      reuseExistingServer: reuse,
      timeout: 180_000,
    },
  ],
});
