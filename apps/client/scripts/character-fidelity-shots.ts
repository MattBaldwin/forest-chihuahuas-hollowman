/**
 * Review captures for issue #151 (player-character fidelity), checked against
 * `docs/design/visual-quality-bar.md`: every hairstyle and every facial hair style on both body
 * frames at the four fixed angles (the `/portraits` page), and the skin-tone lineup by firelight
 * and moonlight, whole and in close-up. Every image is a full-frame render at 1600×900 CSS pixels
 * and device scale factor 2 (3200×1800), with multisampling: nothing is cropped or scaled up.
 * Writes docs/screenshots/character-fidelity/.
 *
 * Start the dev server first (`pnpm dev`), then run
 * `pnpm --filter @fch/client character-fidelity-shots` (optionally with a base URL).
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FACIAL_HAIR_STYLES, HAIR_STYLES } from '@fch/protocol';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5173';
const out = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../docs/screenshots/character-fidelity',
);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/** The lineup close-ups captured: the lightest, a middle and the darkest pair of skin tones. */
const CLOSE_UPS = [1, 4, 7];

async function capture(path: string, file: string): Promise<void> {
  const page = await browser.newPage({
    viewport: { width: 1600, height: 900 },
    deviceScaleFactor: 2,
  });
  page.on('pageerror', (e) => console.error(`${file}: ${e.message}`));
  await page.goto(`${base}${path}`);
  await page.waitForFunction(
    () => {
      const w = globalThis as { __portraits?: { ready: boolean }; __lookdev?: { ready: boolean } };
      return w.__portraits?.ready || w.__lookdev?.ready;
    },
    null,
    { timeout: 240_000 },
  );
  await page.waitForTimeout(2000);
  await page.screenshot({ path: join(out, file), type: 'jpeg', quality: 85 });
  await page.close();
  console.log(file);
}

for (const hair of HAIR_STYLES) {
  await capture(`/portraits?hair=${hair}`, `hair-${hair.toLowerCase()}.jpg`);
}
for (const facialHair of FACIAL_HAIR_STYLES) {
  await capture(
    `/portraits?hair=SHORT&facialHair=${facialHair}`,
    `facial-hair-${facialHair.toLowerCase()}.jpg`,
  );
}
for (const light of ['fire', 'moon'] as const) {
  const lookdev = `/lookdev?skins=${light}&panel=0&stats=0&quality=ULTRA`;
  await capture(lookdev, `skin-${light}.jpg`);
  for (const group of CLOSE_UPS) {
    await capture(`${lookdev}&close=${group}`, `skin-${light}-close-${group}.jpg`);
  }
}
await browser.close();
