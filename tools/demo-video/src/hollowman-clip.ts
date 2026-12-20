/**
 * Render the Hollowman look-dev clip and review stills (#137):
 * `pnpm --filter @fch/tools-demo-video hollowman-clip`.
 *
 * 1. `audio`: the clip's sound, mixed from the recorded library (#138) to the same frames as
 *    the picture (`hollowman-mix.ts`).
 * 2. `frames`: every frame from `/lookdev?clip=hollowman`, offline on a fixed 1/30 s step.
 * 3. `stills`: the three review screenshots into `docs/screenshots/lookdev/`, plus the model
 *    sheet (`/lookdev?sheet=hollowman`, studio light) as `hollowman-sheet.jpg`.
 * 4. `encode`: H.264 + AAC into `out/hollowman-lookdev-clip.mp4`, and a copy for review at
 *    `docs/screenshots/lookdev/hollowman-clip.mp4`.
 *
 * Options: `--steps=audio,frames,stills,encode` (default: all; add `clean` to start over).
 * Starts the client dev server on port 5173 unless one is running. Needs ffmpeg (or `FFMPEG`).
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from 'playwright';
import {
  CLIP_DURATION,
  CLIP_FPS,
  CLIP_FRAMES,
  CLIP_SIZE,
  CLIP_STILLS,
  clipContent,
  simulateClip,
} from '../../../apps/client/src/lookdev/hollowman-clip/script';
import { encodeWav } from './dsp';
import { decodeWithFfmpeg, libraryFile, mixClipSound } from './hollowman-mix';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';
const BASE = 'http://localhost:5173';
/** Stills: a 1600×900 viewport at deviceScaleFactor 2, so 3200×1800 native pixels. */
const STILL_VIEWPORT = { width: 1600, height: 900 };
/** Every capture renders at native 2x resolution (never upscaled) with a multisampled composer. */
const SCALE = 2;
const CAPTURE_QUERY = 'quality=ultra&msaa=4';
export const CLIP_NAME = 'hollowman-lookdev-clip.mp4';
const REVIEW_DIR = join(repoRoot, 'docs/screenshots/lookdev');

function arg(name: string): string | undefined {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
}

function ffmpeg(args: string[]): void {
  const r = spawnSync(FFMPEG, args, { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`ffmpeg failed (${r.status})`);
}

async function up(url: string): Promise<boolean> {
  try {
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
}

async function startClient(): Promise<ChildProcess | null> {
  if (await up(BASE)) return null;
  const child = spawn(
    'pnpm',
    ['--filter', '@fch/client', 'exec', 'vite', '--port', '5173', '--strictPort'],
    { cwd: repoRoot, stdio: 'inherit' },
  );
  for (let i = 0; i < 180; i++) {
    if (await up(BASE)) return child;
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error('hollowman clip: the client dev server did not come up');
}

async function openClip(browser: Browser, viewport: { width: number; height: number }, t?: number) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: SCALE });
  page.on('pageerror', (e) => console.error(`clip page error: ${e.message}`));
  const still = t === undefined ? '' : `&t=${t}`;
  await page.goto(`${BASE}/lookdev?clip=hollowman&${CAPTURE_QUERY}${still}`);
  await page.waitForFunction(
    () => (globalThis as { __clip?: { ready: boolean } }).__clip?.ready,
    null,
    {
      timeout: 300_000,
    },
  );
  return page;
}

async function captureFrames(browser: Browser, dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  const name = (f: number) => join(dir, `${String(f).padStart(5, '0')}.jpg`);
  if (existsSync(name(CLIP_FRAMES - 1))) return;
  const page = await openClip(browser, {
    width: CLIP_SIZE.width / SCALE,
    height: CLIP_SIZE.height / SCALE,
  });
  const started = Date.now();
  for (let f = 0; f < CLIP_FRAMES; f++) {
    await page.evaluate((frame) => {
      (globalThis as unknown as { __clip: { goto(f: number): void } }).__clip.goto(frame);
    }, f);
    await page.screenshot({ path: name(f), type: 'jpeg', quality: 92 });
    if (f % 30 === 29) {
      console.log(
        `  frames: ${f + 1}/${CLIP_FRAMES} (${((Date.now() - started) / 1000).toFixed(0)} s)`,
      );
    }
  }
  await page.close();
}

async function captureStills(browser: Browser): Promise<void> {
  await mkdir(REVIEW_DIR, { recursive: true });
  for (const [name, t] of Object.entries(CLIP_STILLS)) {
    const page = await openClip(browser, STILL_VIEWPORT, t);
    await page.screenshot({ path: join(REVIEW_DIR, `${name}.jpg`), type: 'jpeg', quality: 88 });
    console.log(`  still: ${name}.jpg (t = ${t} s)`);
    await page.close();
  }
  const sheet = await browser.newPage({ viewport: STILL_VIEWPORT, deviceScaleFactor: SCALE });
  sheet.on('pageerror', (e) => console.error(`sheet page error: ${e.message}`));
  await sheet.goto(`${BASE}/lookdev?sheet=hollowman`);
  await sheet.waitForFunction(
    () => (globalThis as { __sheet?: { ready: boolean } }).__sheet?.ready,
    null,
    { timeout: 300_000 },
  );
  await sheet.screenshot({
    path: join(REVIEW_DIR, 'hollowman-sheet.jpg'),
    type: 'jpeg',
    quality: 88,
  });
  console.log('  still: hollowman-sheet.jpg (model sheet)');
  await sheet.close();
}

async function main(): Promise<void> {
  const out = resolve(arg('out') ?? join(here, '..', 'out', 'hollowman-clip'));
  const steps = new Set((arg('steps') ?? 'audio,frames,stills,encode').split(','));
  if (steps.has('clean')) await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const wav = join(out, 'sound.wav');
  if (steps.has('audio')) {
    console.log('Mixing the sound from the recorded library…');
    const content = clipContent();
    const sound = mixClipSound(
      simulateClip(content),
      CLIP_FPS,
      { snapSounds: content.motion.snapSounds, loopSound: content.presence.loopSound },
      (ref) => decodeWithFfmpeg(libraryFile(repoRoot, ref), FFMPEG),
    );
    await writeFile(wav, encodeWav(sound));
  }
  if (steps.has('frames') || steps.has('stills')) {
    const client = await startClient();
    const browser = await chromium.launch({
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    try {
      if (steps.has('frames')) {
        console.log('Capturing frames…');
        await captureFrames(browser, join(out, 'frames'));
      }
      if (steps.has('stills')) {
        console.log('Capturing review stills…');
        await captureStills(browser);
      }
    } finally {
      await browser.close();
      client?.kill();
    }
  }
  if (steps.has('encode')) {
    console.log('Encoding…');
    const video = join(out, CLIP_NAME);
    ffmpeg([
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-framerate',
      String(CLIP_FPS),
      '-i',
      join(out, 'frames', '%05d.jpg'),
      '-i',
      wav,
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '23',
      '-af',
      `afade=t=in:d=0.4,afade=t=out:st=${CLIP_DURATION - 0.5}:d=0.5`,
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart',
      '-t',
      String(CLIP_DURATION),
      video,
    ]);
    await copyFile(video, join(REVIEW_DIR, 'hollowman-clip.mp4'));
    console.log(`  ${video}`);
  }
}

await main();
