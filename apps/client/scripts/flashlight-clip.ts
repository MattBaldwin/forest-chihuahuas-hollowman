/**
 * Render the held-flashlight clip (#28): a player walking into the treeline with the flashlight
 * raised, the beam swaying with the hand, once per body frame. Offline and frame by frame (the
 * look-dev `__lookdev.step` hook at a fixed 1/30 s), so a software renderer never drops frames.
 * Output: 1920×1080 at 30 fps, H.264, captured at native size (never upscaled).
 *
 * `pnpm --filter @fch/client flashlight:clip -- [out.mp4] [base URL]`, with the dev server running.
 * Needs ffmpeg on the PATH (or `FFMPEG`).
 */
import { execFileSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(
  process.argv[2] ?? join(here, '../../../docs/screenshots/lighting/after/held-walk.mp4'),
);
const base = process.argv[3] ?? 'http://localhost:5173';
const FPS = 30;
const SECONDS_PER_BODY = 5;
const WALK_SPEED = 1.4; // a careful walk
const frames = join(dirname(out), '.clip-frames');

await rm(frames, { recursive: true, force: true });
await mkdir(frames, { recursive: true });
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
let n = 0;
for (const body of ['masculine', 'feminine']) {
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  });
  await page.goto(`${base}/lookdev?quality=high&panel=0&stats=0&body=${body}`);
  await page.waitForFunction(
    () => (globalThis as { __lookdev?: { ready: boolean } }).__lookdev?.ready,
    null,
    { timeout: 120_000 },
  );
  // From near the camp towards the treeline, sweeping the beam slowly side to side.
  const baseYaw = Math.PI + 0.5;
  let x = 3;
  let z = 4.5;
  // `CLIP_FRAMES=1` previews the framing without rendering the whole clip.
  const total = Number(process.env.CLIP_FRAMES ?? SECONDS_PER_BODY * FPS);
  // A second of warm-up so the hold has eased in and the camera has settled.
  for (let i = -FPS; i < total; i++) {
    const t = i / FPS;
    const yaw = baseYaw + 0.32 * Math.sin(t * 0.9);
    const pitch = -0.06 + 0.05 * Math.sin(t * 1.3 + 0.4);
    if (i >= 0) {
      x += -Math.sin(baseYaw) * WALK_SPEED * (1 / FPS);
      z += -Math.cos(baseYaw) * WALK_SPEED * (1 / FPS);
    }
    await page.evaluate(
      ([dt, d]) =>
        (
          globalThis as unknown as {
            __lookdev: { step: (dt: number, d: unknown) => void };
          }
        ).__lookdev.step(dt, d),
      [
        1 / FPS,
        {
          x,
          z,
          speed: i >= 0 ? WALK_SPEED : 0,
          yaw,
          pitch,
          // Three-quarter front-right, following: the hand, the flashlight and the beam in view.
          orbit: { position: [2.1, 1.55, 2.5], target: [0.1, 1.1, 1.3], yaw: baseYaw },
        },
      ] as const,
    );
    if (i < 0) continue;
    await page.screenshot({
      path: join(frames, `${String(n++).padStart(5, '0')}.png`),
      timeout: 240_000,
    });
  }
  await page.close();
  console.log(`rendered ${body}`);
}
await browser.close();
execFileSync(
  process.env.FFMPEG ?? 'ffmpeg',
  [
    '-y',
    '-framerate',
    String(FPS),
    '-i',
    join(frames, '%05d.png'),
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '23',
    '-preset',
    'slow',
    '-movflags',
    '+faststart',
    out,
  ],
  { stdio: 'inherit' },
);
if (!process.env.CLIP_FRAMES) await rm(frames, { recursive: true, force: true });
console.log(`wrote ${out}`);
