// LOCAL / CI TEST ONLY (infra/scripts/local-smoke.sh with SMOKE_BROWSER=1). Two real browsers
// play the production build behind Caddy, with its Content Security Policy and other headers:
// one hosts, the other joins by link, the host starts, and both must reach the in-game HUD with
// no page errors, CSP violations or failed requests. Catches what curl can't, such as a header
// that blanks the game (the Basis texture transcoder needs 'unsafe-eval', for example).
//
//   node infra/scripts/browser-check.mjs https://localhost
//
// Uses the repo's `playwright` (pnpm install, then `pnpm exec playwright install chromium`).
import { chromium } from 'playwright';

const site = (process.argv[2] ?? '').replace(/\/+$/, '');
if (!site) {
  console.error('usage: node browser-check.mjs <site url, e.g. https://localhost>');
  process.exit(2);
}
const TIMEOUT = 45_000;
const problems = [];

const browser = await chromium.launch({
  // WebGL in headless Chromium without a GPU.
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

async function openPlayer(name, path) {
  // A `localhost` site has a certificate from Caddy's internal CA.
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1100, height: 650 },
  });
  const page = await context.newPage();
  await page.addInitScript(() =>
    document.addEventListener('securitypolicyviolation', (e) =>
      console.error(`CSP violation: ${e.violatedDirective} by ${e.sourceFile}:${e.lineNumber}`),
    ),
  );
  page.on('console', (m) => {
    // zod probes for eval support inside a try/catch, which Chromium reports; that one is fine.
    if (
      m.type() === 'error' &&
      !/^CSP violation: script-src by \S+\/assets\/index-/.test(m.text())
    ) {
      problems.push(`${name}: console error: ${m.text()}`);
    }
  });
  page.on('pageerror', (e) => problems.push(`${name}: page error: ${e.message}`));
  page.on('requestfailed', (r) =>
    problems.push(`${name}: request failed: ${r.url()} (${r.failure()?.errorText})`),
  );
  await page.goto(`${site}${path}`);
  // A fresh browser shows the 18+ content warning first: confirm it like a player would.
  await page.getByTestId('age-confirm').click({ timeout: TIMEOUT });
  await page.getByTestId('display-name').fill(name);
  return page;
}

try {
  const ana = await openPlayer('Ana', '/');
  await ana.getByTestId('menu-host').click();
  await ana.waitForFunction(
    () =>
      /^[A-Z0-9]{6}$/.test(
        document.querySelector('[data-testid=lobby-code]')?.textContent?.trim() ?? '',
      ),
    null,
    { timeout: TIMEOUT },
  );
  const code = (await ana.getByTestId('lobby-code').textContent()).trim();

  const bo = await openPlayer('Bo', `/join/${code}`);
  await bo.getByTestId('join-submit').click();
  for (const page of [ana, bo]) {
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid=lobby-player]').length === 2,
      null,
      { timeout: TIMEOUT },
    );
  }
  await bo.getByTestId('lobby-ready').click();
  await ana.getByTestId('lobby-start').click({ timeout: TIMEOUT });
  for (const page of [ana, bo]) {
    await page.getByTestId('game-hud').waitFor({ timeout: TIMEOUT });
  }
  // Let the world, the textures (Basis transcoder) and the physics finish loading.
  await ana.waitForTimeout(8_000);
  if (process.env.BROWSER_CHECK_SCREENSHOT) {
    await ana.screenshot({ path: process.env.BROWSER_CHECK_SCREENSHOT });
  }
  if (problems.length) throw new Error(`problems in the browser:\n  ${problems.join('\n  ')}`);
  console.log(`two browsers played game ${code} at ${site} with no errors`);
  await browser.close();
} catch (error) {
  console.error(String(error instanceof Error ? error.message : error));
  if (problems.length) console.error(problems.join('\n'));
  await browser.close();
  process.exit(1);
}
