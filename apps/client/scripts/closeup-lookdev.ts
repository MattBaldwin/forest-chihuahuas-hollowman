/**
 * Close-up review captures for #211 that the game camera cannot frame: the held flashlight and
 * the grip from the side, front, over the shoulder, inside and the owner's rear three-quarter, and the head in profile and
 * three-quarter, at night by the look-dev campfire with the flashlight on. Look-dev renders the
 * same character, hold and flashlight code as the game; the gameplay-distance captures come from
 * the game itself (`closeup-shots.ts`).
 *
 * Every image is a full frame at 1600×900 CSS px and device scale 2 (3200×1800), never cropped
 * and scaled. Serve a build with look-dev on (a frozen build, so no reload lands mid-capture):
 *   VITE_LOOKDEV=on pnpm --filter @fch/client exec vite build --outDir dist-review
 *   pnpm --filter @fch/client exec vite preview --outDir dist-review --port 5274
 * then `pnpm --filter @fch/client closeup:lookdev -- <out dir> [base URL] [name filter]`.
 */
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const out = resolve(process.argv[2] ?? 'closeup-lookdev');
const base = process.argv[3] ?? 'http://localhost:5274';
const only = process.argv[4];
await mkdir(out, { recursive: true });

/** Cameras in the player's frame: [right, up, forward] for the position and the target. */
const SHOTS: Record<string, { position: number[]; target: number[] }> = {
  // The hand on the flashlight (#211 targets): side, front, over the shoulder, inside, and the
  // owner's angle (rear three-quarter).
  'grip-side': { position: [0.75, 1.05, 0.45], target: [0.18, 0.98, 0.42] },
  'grip-front': { position: [0.4, 1.05, 1.05], target: [0.18, 0.98, 0.42] },
  'grip-shoulder': { position: [0.4, 1.6, -0.15], target: [0.18, 0.97, 0.45] },
  'grip-inside': { position: [-0.25, 1.15, 0.8], target: [0.18, 0.98, 0.42] },
  'grip-owner': { position: [0.85, 1.4, -0.55], target: [0.18, 0.98, 0.4] },
  'head-profile': { position: [-0.75, 1.62, 0.05], target: [0, 1.6, 0.05] },
  'head-three-quarter': { position: [-0.45, 1.65, 0.62], target: [0, 1.6, 0.02] },
  'head-back': { position: [0.35, 1.75, -0.7], target: [0, 1.6, 0.0] },
};

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
for (const body of ['masculine', 'feminine']) {
  for (const [name, shot] of Object.entries(SHOTS)) {
    const file = `${name}-${body}.png`;
    if (only && !file.includes(only)) continue;
    const page = await browser.newPage({
      viewport: { width: 1600, height: 900 },
      deviceScaleFactor: 2,
    });
    // Outside dev, look-dev opens only once 18+ is confirmed (#93).
    await page.addInitScript(() => localStorage.setItem('fch.age-confirmed.v1', 'true'));
    page.on('pageerror', (e) => console.error(`${file}: ${e.message}`));
    await page.goto(`${base}/lookdev?quality=high&phase=NIGHT&panel=0&stats=0&body=${body}`);
    await page.waitForFunction(
      () => (globalThis as { __lookdev?: { ready: boolean } }).__lookdev?.ready,
      null,
      { timeout: 240_000 },
    );
    // Stand beside the fire, facing out from it, and let the hold ease in.
    for (let i = 0; i < 12; i++) {
      await page.evaluate(
        ([p, t]) =>
          (
            globalThis as unknown as {
              __lookdev: { step: (dt: number, drive: object) => void };
            }
          ).__lookdev.step(1 / 12, {
            x: 2.2,
            z: 1.6,
            speed: 0,
            yaw: -0.9,
            pitch: -0.05,
            orbit: { position: p, target: t, yaw: -0.9 },
          }),
        [shot.position, shot.target],
      );
    }
    await page.screenshot({ path: join(out, file), type: 'png', timeout: 300_000 });
    console.log(`wrote ${file}`);
    await page.close();
  }
}
await browser.close();
