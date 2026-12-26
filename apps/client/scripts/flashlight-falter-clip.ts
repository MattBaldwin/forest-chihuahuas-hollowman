/**
 * Render the failing-flashlight clip (#380): a player walking at night as their flashlight runs
 * low, falters and dies. Offline and frame by frame on the look-dev page (its `__lookdev.step`
 * hook at a fixed 1/30 s), so a software renderer never drops a frame and every falter shows.
 * The beam's brightness each frame is the game's own `falterLevel`, in the stretches a player
 * sees in real time:
 *   1. full, then turning low (the stutter) — 4 s;
 *   2. half way through its last minute — 3 s;
 *   3. its last 6 s, then out, and 2 s of the dark it leaves — 8 s.
 * With `REDUCED=1` it renders what a player with reduced motion sees (dimming only).
 * Output: 1920×1080 at 30 fps, H.264, captured at native size (never upscaled).
 *
 * `pnpm --filter @fch/client flashlight:falter-clip -- [out.mp4] [base URL]`, with the dev server
 * running. Needs ffmpeg on the PATH (or `FFMPEG`).
 */
import { execFileSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { falterLevel } from '../src/engine/lighting/flashlight-falter';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2).filter((a) => a !== '--');
const reduced = process.env.REDUCED === '1';
const out = resolve(
  args[0] ??
    join(here, `../../../docs/screenshots/flashlight-380/falter${reduced ? '-reduced' : ''}.mp4`),
);
const base = args[1] ?? 'http://localhost:5173';
const FPS = 30;
/** The flashlight's low line (content `light.flashlight` `low.secondsLeft`). */
const LINE = 60;
const WALK_SPEED = 1.2;
const SEED = 7;

/** Each frame's beam: on, and how bright. `t` is seconds since the light turned low. */
interface Beat {
  on: boolean;
  level: number;
}
const beats: Beat[] = [];
const lowAt = (t: number): Beat => ({ on: true, level: falterLevel(t / LINE, t, SEED, reduced) });
// 1. Two seconds full, then the turn: two seconds from the moment it turns low.
for (let i = 0; i < 2 * FPS; i++) beats.push({ on: true, level: 1 });
for (let i = 0; i < 2 * FPS; i++) beats.push(lowAt(i / FPS));
// 2. Half way through its last minute.
for (let i = 0; i < 3 * FPS; i++) beats.push(lowAt(LINE / 2 + i / FPS));
// 3. Its last six seconds, then out, and the dark.
for (let i = 0; i < 6 * FPS; i++) beats.push(lowAt(LINE - 6 + i / FPS));
for (let i = 0; i < 2 * FPS; i++) beats.push({ on: false, level: 1 });

const frames = join(dirname(out), `.falter-frames${reduced ? '-reduced' : ''}`);
await rm(frames, { recursive: true, force: true });
await mkdir(frames, { recursive: true });
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
});
await page.goto(`${base}/lookdev?quality=high&panel=0&stats=0&body=masculine`);
await page.waitForFunction(
  () => (globalThis as { __lookdev?: { ready: boolean } }).__lookdev?.ready,
  null,
  { timeout: 120_000 },
);
// From near the camp towards the treeline, the beam sweeping slowly ahead.
const baseYaw = Math.PI + 0.5;
let x = 3;
let z = 4.5;
const total = Number(process.env.CLIP_FRAMES ?? beats.length);
let n = 0;
// A second of warm-up so the hold has eased in and the camera has settled.
for (let i = -FPS; i < total; i++) {
  const t = i / FPS;
  const beat = beats[Math.max(0, i)]!;
  const yaw = baseYaw + 0.28 * Math.sin(t * 0.8);
  const pitch = -0.08 + 0.04 * Math.sin(t * 1.1 + 0.4);
  if (i >= 0) {
    x += -Math.sin(baseYaw) * WALK_SPEED * (1 / FPS);
    z += -Math.cos(baseYaw) * WALK_SPEED * (1 / FPS);
  }
  await page.evaluate(
    ([dt, d, b]) => {
      const lookdev = (
        globalThis as unknown as {
          __lookdev: {
            step: (dt: number, d: unknown) => void;
            flashlight: { on: boolean; level: number };
          };
        }
      ).__lookdev;
      lookdev.flashlight.on = b.on;
      lookdev.flashlight.level = b.level;
      lookdev.step(dt, d);
    },
    [
      1 / FPS,
      {
        x,
        z,
        speed: i >= 0 ? WALK_SPEED : 0,
        yaw,
        pitch,
        // Behind and to the right, following: the hand, the beam and what it lights ahead.
        orbit: { position: [1.4, 1.9, -3.2], target: [0, 1.0, 4.0], yaw: baseYaw },
      },
      beat,
    ] as const,
  );
  if (i < 0) continue;
  await page.screenshot({
    path: join(frames, `${String(n++).padStart(5, '0')}.png`),
    timeout: 240_000,
  });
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
