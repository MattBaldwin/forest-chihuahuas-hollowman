/**
 * Capture the lighting screenshots (#28) into docs/screenshots/lighting/<set>/: the held
 * flashlight and its beam on both body frames (close up, at gameplay distance and walking), the
 * beam over the shoulder and from the side, the campfire (and a close view of it), and the in-game camp with remote players' flashlights.
 * Also prints the whole-frame draw calls and shader programs for each capture (look-dev: its
 * renderer counters; game: the F3 overlay). Captured at 1600×900 and deviceScaleFactor 2
 * (docs/design/visual-quality-bar.md).
 *
 * Start the dev server first (`pnpm dev`), then run
 * `pnpm --filter @fch/client lighting:shots -- <set> [base URL]`, e.g. `after`.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const set = process.argv[2] ?? 'after';
const base = process.argv[3] ?? 'http://localhost:5173';
const out = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../docs/screenshots/lighting',
  set,
);
await mkdir(out, { recursive: true });

const BODIES = ['masculine', 'feminine'] as const;
const SHOTS: Record<string, string> = {
  'fire-medium': 'shot=fire&quality=medium',
  'fire-high': 'shot=fire&quality=high',
  'fire-close': 'shot=fireClose&quality=high',
};
for (const body of BODIES) {
  SHOTS[`beam-${body}`] = `shot=flashlight&body=${body}`;
  SHOTS[`beam-side-${body}`] = `shot=beamSide&body=${body}`;
  SHOTS[`held-close-${body}`] = `shot=heldClose&body=${body}`;
  SHOTS[`held-mid-${body}`] = `shot=heldMid&body=${body}`;
  SHOTS[`held-walk-${body}`] = `shot=heldWalk&body=${body}`;
}
const only = process.env.SHOTS?.split(',');

// GPU flags help headless Chromium on machines without a display; a real GPU is used when present.
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const VIEW = { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 };
// Merge into an existing counts file, so a partial run (`SHOTS=a,b`) keeps the other numbers.
const countsFile = join(out, 'counts.json');
const counts = JSON.parse(await readFile(countsFile, 'utf8').catch(() => '{}')) as Record<
  string,
  unknown
>;
for (const [name, query] of Object.entries(SHOTS)) {
  if (only && !only.includes(name)) continue;
  const page = await browser.newPage(VIEW);
  await page.goto(`${base}/lookdev?${query}&panel=0&stats=0`);
  await page.waitForFunction(
    () => (globalThis as { __lookdev?: { ready: boolean } }).__lookdev?.ready,
    null,
    { timeout: 120_000 },
  );
  await page.waitForTimeout(3000);
  await page.screenshot({
    path: join(out, `${name}.jpg`),
    type: 'jpeg',
    quality: 88,
    timeout: 240_000,
  });
  counts[name] = await page.evaluate(() =>
    (globalThis as { __lookdev?: { info?: () => unknown } }).__lookdev?.info?.(),
  );
  console.log(`wrote ${name}.jpg`, JSON.stringify(counts[name]));
  await page.close();
}
// The game: single player with the full test crowd (`bots=9`, #261: none unless asked; the local
// player plus 9 scripted players, each with a flashlight), at the camp. `dynres=0` pins native resolution; `stats=1` shows the F3 overlay, read for the counts.
for (const quality of ['low', 'medium', 'high', 'ultra']) {
  const name = `game-camp-${quality}`;
  if (only && !only.includes(name)) continue;
  const page = await browser.newPage(VIEW);
  await page.goto(`${base}/?quality=${quality}&dynres=0&stats=1&bots=9`);
  await page.getByTestId('age-confirm').click(); // the 18+ content warning (#93)
  await page.getByTestId('display-name').fill('Ana');
  await page.getByTestId('menu-single-player').click();
  await page.getByTestId('game-hud').waitFor({ timeout: 120_000 });
  await page.waitForTimeout(8000);
  const read = async () =>
    (await page.getByTestId('stats-overlay').textContent())?.split('\n').slice(1).join(' · ');
  const overlay = await read();
  // Switch the flashlight on and off again (it starts off by day, #397): the shader program count
  // must not move.
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(1500);
  const on = await read();
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(1500);
  counts[name] = { overlay, afterFlashlightOn: on, afterFlashlightOff: await read() };
  await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('[data-testid="stats-overlay"]');
    if (el) el.style.display = 'none';
  });
  await page.screenshot({
    path: join(out, `${name}.jpg`),
    type: 'jpeg',
    quality: 88,
    timeout: 240_000,
  });
  console.log(`wrote ${name}.jpg`, counts[name]);
  await page.close();
}
await writeFile(countsFile, `${JSON.stringify(counts, null, 2)}\n`);
await browser.close();
