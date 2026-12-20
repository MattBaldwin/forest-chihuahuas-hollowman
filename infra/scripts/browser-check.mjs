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
const started = Date.now();
const elapsed = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;
const log = (message) => console.log(`  [${elapsed()}] ${message}`);
const players = [];

/**
 * The game scene's load marks (apps/client/src/engine/perf/load-marks.ts) as
 * "phase +ms" steps from load-start, so a slow or stuck load shows where its time went.
 */
async function loadMarks(page) {
  try {
    return await page.evaluate(() => {
      const startedAt = window.__smokeStartClicked ?? 0;
      const slow = (window.__smokeLongTasks ?? [])
        .filter(([at]) => at >= startedAt)
        .map(([at, ms]) => `${Math.round(ms)} ms at +${Math.round(at - startedAt)}`);
      const tasks = `; long tasks since start: ${slow.join(', ') || 'none'}`;
      const marks = performance
        .getEntriesByType('mark')
        .filter((m) => m.name.startsWith('fch:game:'))
        .sort((a, b) => a.startTime - b.startTime);
      if (!marks.length) return `no game load marks yet${tasks}`;
      let previous = startedAt || marks[0].startTime;
      return marks
        .map((m) => {
          const step = `${m.name.slice('fch:game:'.length)} +${Math.round(m.startTime - previous)} ms`;
          previous = m.startTime;
          return step;
        })
        .join(', ')
        .concat(`; load ${Math.round(previous - marks[0].startTime)} ms${tasks}`);
    });
  } catch (error) {
    return `marks unavailable (${error instanceof Error ? error.message : error})`;
  }
}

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
  players.push({ name, page });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) =>
      console.error(`CSP violation: ${e.violatedDirective} by ${e.sourceFile}:${e.lineNumber}`),
    );
    // Main-thread tasks over 250 ms, to see what holds up a slow start.
    window.__smokeLongTasks = [];
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries())
          if (e.duration > 250) window.__smokeLongTasks.push([e.startTime, e.duration]);
      }).observe({ type: 'longtask', buffered: true });
    } catch {
      // No Long Tasks API: the report just has none.
    }
  });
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
  log(`Ana hosted game ${code}`);

  const bo = await openPlayer('Bo', `/join/${code}`);
  await bo.getByTestId('join-submit').click();
  for (const page of [ana, bo]) {
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid=lobby-player]').length === 2,
      null,
      { timeout: TIMEOUT },
    );
  }
  log('Bo joined; both lobbies list two players');
  await bo.getByTestId('lobby-ready').click();
  // Time origin for each page's report: just before the start (each page has its own clock).
  for (const { page } of players)
    await page.evaluate(() => (window.__smokeStartClicked = performance.now()));
  await ana.getByTestId('lobby-start').click({ timeout: TIMEOUT });
  log('Ana started the game');
  // Both load at once (as they do for real players), each against the same deadline.
  await Promise.all(
    players.map(async ({ name, page }) => {
      await page.getByTestId('game-hud').waitFor({ timeout: TIMEOUT });
      log(`${name} reached the game HUD`);
      // Readiness: the first game frame has been drawn (shaders compiled, world, textures and
      // physics loaded, since the scene awaits them before the HUD shows).
      await page.waitForFunction(
        () => performance.getEntriesByName('fch:game:first-frame').length > 0,
        null,
        { timeout: TIMEOUT },
      );
      log(`${name} drew its first game frame: ${await loadMarks(page)}`);
    }),
  );
  // A few more frames on each page, so an error in the first moments of play is reported.
  for (const { page } of players) {
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          let frames = 30;
          const next = () => (--frames > 0 ? requestAnimationFrame(next) : resolve());
          requestAnimationFrame(next);
        }),
    );
  }
  if (process.env.BROWSER_CHECK_SCREENSHOT) {
    await ana.screenshot({ path: process.env.BROWSER_CHECK_SCREENSHOT });
  }
  if (problems.length) throw new Error(`problems in the browser:\n  ${problems.join('\n  ')}`);
  console.log(`two browsers played game ${code} at ${site} with no errors`);
  await browser.close();
} catch (error) {
  console.error(String(error instanceof Error ? error.message : error));
  for (const { name, page } of players) console.error(`  ${name}: ${await loadMarks(page)}`);
  if (problems.length) console.error(problems.join('\n'));
  await browser.close();
  process.exit(1);
}
