/**
 * Review captures for issue #151 (player-character fidelity), checked against
 * `docs/design/visual-quality-bar.md`: every hairstyle and every facial hair style on both body
 * frames at the four fixed angles (the `/portraits` page), every hairstyle again in face
 * close-up on both frames by firelight and three-quarter on each frame by moonlight, face sheets of every builder skin
 * tone on both frames (`/portraits?faces=1|2`), face close-ups of every tone on both frames by
 * firelight and by moonlight (`/portraits?close=N&light=…`), a three-quarter face of each frame
 * (`/portraits?hero=…&yaw=three-quarter`), and the skin-tone lineup in the look-dev forest by
 * firelight and moonlight, whole and in close-up, and every main hairstyle at gameplay distance
 * (`game-*`: the look-dev camp, default camera, by the fire and by moonlight). Every image is a
 * full-frame render at 1600×900 CSS pixels and device scale factor 2 (3200×1800), with
 * multisampling, never scaled up. The crops (`*-crop-100.png`: a face, the fringe and the jaw
 * outline against a pale backdrop, `bg=bright`; the hairline edge; the side of the long style)
 * are 1:1 pixel cut-outs (no resampling, lossless).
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
import { SKIN_TONE_SWATCHES } from '@fch/content';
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
  const name = hair.toLowerCase();
  await capture(`/portraits?hair=${hair}`, `hair-${name}.jpg`);
  // Every style up close on both frames (by firelight), and three-quarter on each frame by
  // firelight and by moonlight: hair is judged where it meets the face.
  await capture(`/portraits?close=1&light=fire&hair=${hair}`, `hair-${name}-close-fire.jpg`);
  for (const [hero, frame] of [
    [1, 'male'],
    [2, 'female'],
  ] as const) {
    for (const light of ['fire', 'moon'] as const) {
      await capture(
        `/portraits?hero=${hero}&yaw=three-quarter&light=${light}&hair=${hair}`,
        `hair-${name}-three-quarter-${frame}-${light}.jpg`,
      );
    }
  }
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
/** Close-up pages: four skin tones each, as `/portraits` lays them out (CLOSE_UPS_PER_PAGE). */
const CLOSE_UP_PAGES = Math.ceil(SKIN_TONE_SWATCHES.length / 4);
for (const light of ['fire', 'moon'] as const) {
  for (let page = 1; page <= CLOSE_UP_PAGES; page++) {
    await capture(`/portraits?close=${page}&light=${light}`, `faces-close-${light}-${page}.jpg`);
  }
  for (const [hero, name] of [
    [1, 'male'],
    [2, 'female'],
  ] as const) {
    await capture(
      `/portraits?hero=${hero}&yaw=three-quarter&light=${light}`,
      `faces-three-quarter-${name}-${light}.jpg`,
    );
  }
}
// One male face (the first skin tone, by firelight) at 100%: a 1:1 cut of its close-up cell.
await capture('/portraits?close=1&light=fire', 'faces-crop-100.png', {
  x: 0,
  y: 0,
  width: 400,
  height: 450,
});
// The fringe at 100%: a 1:1 cut of a front close-up (male, short style) against the pale
// backdrop, where every strand end shows.
await capture('/portraits?hero=1&bg=bright&hair=SHORT', 'hair-fringe-crop-100.png', {
  x: 400,
  y: 0,
  width: 800,
  height: 420,
});
// The hairline edge at 100%: where the short style tucks onto the temple and forehead and the
// sideburn meets the ear (three-quarter, male, by moonlight).
await capture(
  '/portraits?hero=1&yaw=three-quarter&light=moon&hair=SHORT',
  'hair-hairline-crop-100.png',
  {
    x: 450,
    y: 40,
    width: 850,
    height: 460,
  },
);
// The side of the long style at 100%: over the ear, the face-framing lock and the ends
// (three-quarter, female, by firelight).
await capture(
  '/portraits?hero=2&yaw=three-quarter&light=fire&hair=LONG',
  'hair-long-side-crop-100.png',
  {
    x: 480,
    y: 0,
    width: 820,
    height: 780,
  },
);
// The jaw and cheek outline against the pale backdrop, three-quarter, both frames (1:1 cuts).
for (const [hero, frame] of [
  [1, 'male'],
  [2, 'female'],
] as const) {
  await capture(
    `/portraits?hero=${hero}&yaw=three-quarter&bg=bright&hair=BUZZ`,
    `jaw-silhouette-${frame}-crop-100.png`,
    { x: 500, y: 300, width: 900, height: 600 },
  );
}
for (const light of ['fire', 'moon'] as const) {
  const lookdev = `/lookdev?skins=${light}&panel=0&stats=0&quality=ULTRA`;
  await capture(lookdev, `skin-${light}.jpg`);
  for (const group of CLOSE_UPS) {
    await capture(`${lookdev}&close=${group}`, `skin-${light}-close-${group}.jpg`);
  }
}

// Gameplay distance: the default over-the-shoulder camera at the camp, by the fire and out in
// the moonlight, at Medium and High. Each style on the local player and on a second player
// 5 m ahead of them, facing the camera; no placeholder stand-ins in frame.
const GAMEPLAY_STYLES = ['SHORT', 'LONG', 'MESSY', 'PONYTAIL', 'BUN'] as const;
for (const quality of ['medium', 'high'] as const) {
  for (const light of ['fire', 'moon'] as const) {
    for (const hair of GAMEPLAY_STYLES) {
      const shot = light === 'fire' ? 'campFire' : 'campMoon';
      await capture(
        `/lookdev?shot=${shot}&quality=${quality}&hair=${hair}&other=${hair}&otherAt=5,1.2&standins=0&panel=0&stats=0`,
        `game-${light}-${quality}-${hair.toLowerCase()}.jpg`,
      );
    }
  }
}
await browser.close();
