/**
 * Review captures for issue #151 (player-character fidelity), checked against
 * `docs/design/visual-quality-bar.md`: every hairstyle and every facial hair style on both body
 * frames at the four fixed angles (the `/portraits` page), face close-ups of every builder skin
 * tone on both frames (`/portraits?faces=1|2`), and the skin-tone lineup by firelight and
 * moonlight, whole and in close-up. Every image is a full-frame render at 1600×900 CSS pixels
 * and device scale factor 2 (3200×1800), with multisampling, never scaled up. The one crop,
 * `faces-crop-100.png`, is a 1:1 pixel cut-out of a face sheet (no resampling, lossless).
 * Writes docs/screenshots/character-fidelity/.
 *
 * Start the dev server first (`pnpm dev`), then run
 * `pnpm --filter @fch/client character-fidelity-shots` (optionally with a base URL, then a file
 * name prefix to capture only some of the set, e.g. `skin-`).
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FACIAL_HAIR_STYLES, HAIR_STYLES } from '@fch/protocol';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5173';
const only = process.argv[3];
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

/** A clip in CSS pixels (captured at the device scale factor, so 2 image pixels per unit). */
interface Clip {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function capture(path: string, file: string, clip?: Clip): Promise<void> {
  if (only && !file.startsWith(only)) return;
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
  await page.screenshot(
    clip
      ? { path: join(out, file), type: 'png', clip, timeout: 240_000 }
      : { path: join(out, file), type: 'jpeg', quality: 85, timeout: 240_000 },
  );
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
for (const page of [1, 2]) {
  await capture(`/portraits?faces=${page}`, `faces-${page}.jpg`);
}
// Both frames with one mid skin tone (#f1c27d), at 100%: the second row of the first face sheet.
await capture('/portraits?faces=1', 'faces-crop-100.png', {
  x: 0,
  y: 225,
  width: 800,
  height: 225,
});
for (const light of ['fire', 'moon'] as const) {
  const lookdev = `/lookdev?skins=${light}&panel=0&stats=0&quality=ULTRA`;
  await capture(lookdev, `skin-${light}.jpg`);
  for (const group of CLOSE_UPS) {
    await capture(`${lookdev}&close=${group}`, `skin-${light}-close-${group}.jpg`);
  }
}
await browser.close();
