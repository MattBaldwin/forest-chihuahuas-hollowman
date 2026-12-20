/**
 * Capture zone streaming (#31) in the real game: the benchmark's camera pinned (`?benchAt=`) on
 * the trail just before and just after each ring boundary it crosses (ring 1 → 2 at about 220 m,
 * ring 2 → 3 at about 460 m), looking out, without stand-ins. Run it against a build with and
 * without streaming for same-view pairs. Captured at 1600×900 and deviceScaleFactor 2
 * (docs/design/visual-quality-bar.md).
 *
 *   pnpm --filter @fch/client build && pnpm --filter @fch/client exec vite preview --port 4173
 *   pnpm --filter @fch/client streaming:shots -- http://127.0.0.1:4173 <out-dir> [suffix]
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const base = (process.argv[2] ?? 'http://127.0.0.1:4173').replace(/\/$/, '');
const out =
  process.argv[3] ??
  join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/zone-streaming');
const suffix = process.argv[4] ? `-${process.argv[4]}` : '';
await mkdir(out, { recursive: true });

/** Path time (s) → name. The flight covers 26–587 m over 10–50 s, about 14 m/s. */
const SHOTS: Record<string, number> = {
  'ring1-to-2-before-208m': 23.3,
  'ring1-to-2-after-231m': 25,
  'ring2-to-3-before-451m': 40.5,
  'ring2-to-3-after-472m': 42,
};

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
for (const quality of ['medium', 'high']) {
  for (const [name, t] of Object.entries(SHOTS)) {
    const context = await browser.newContext({
      viewport: { width: 1600, height: 900 },
      deviceScaleFactor: 2,
    });
    await context.addInitScript(() => localStorage.setItem('fch.age-confirmed.v1', 'true'));
    const page = await context.newPage();
    await page.goto(`${base}/?bench=1&benchAt=${t}&standins=0&dynres=0&quality=${quality}`);
    await page.waitForFunction(
      () =>
        (globalThis as { __FCH_BENCH__?: { state: string } }).__FCH_BENCH__?.state === 'running',
      null,
      { timeout: 180_000 },
    );
    // A few frames at the pinned pose (the software GPU is slow at 3200×1800).
    await page.waitForTimeout(6000);
    const file = join(out, `${quality}-${name}${suffix}.png`);
    await page.screenshot({ path: file });
    console.log(`wrote ${file}`);
    await context.close();
  }
}
await browser.close();
