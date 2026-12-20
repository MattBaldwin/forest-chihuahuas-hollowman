/**
 * Render the Hollowman look-dev clip and review stills (#137):
 * `pnpm --filter @fch/tools-demo-video hollowman-clip`.
 *
 * 1. `audio`: the clip's sound, mixed from the recorded library (#138) to the same frames as
 *    the picture (`hollowman-mix.ts`).
 * 2. `frames`: every frame from `/lookdev?clip=hollowman`, offline on a fixed 1/30 s step.
 * 3. `stills`: the three review screenshots into `docs/screenshots/lookdev/` on Medium and on
 *    High (`<still>-medium.jpg`, `<still>-high.jpg`), one on an iPhone 13 viewport on Medium
 *    (`hollowman-iphone13-medium.jpg`, where the owner reviews, with iOS Safari's WebGL
 *    texture-filtering rules emulated: `tests/e2e/support/ios-webgl.ts`), and the model sheet
 *    (`/lookdev?sheet=hollowman`, studio light) as `hollowman-sheet.jpg`.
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
import { chromium, devices, type Browser, type BrowserContextOptions } from 'playwright';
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
/** Every capture renders at native 2x resolution (never upscaled). */
const SCALE = 2;
/** The presets the stills are reviewed on (the visual quality bar holds from Medium up). */
const STILL_QUALITIES = ['medium', 'high'] as const;
type CaptureQuality = (typeof STILL_QUALITIES)[number];
/** The clip renders on High. */
const CLIP_QUALITY: CaptureQuality = 'high';
/** The owner reviews on a phone: one still on an iPhone 13 (landscape, its own 3x scale). */
const PHONE = { device: 'iPhone 13 landscape', still: 'hollowman-flashlight-edge' } as const;
/**
 * Only the Hollowman, the game's campfire and the forest: the placeholder tent and chihuahua
 * stay out of every frame (`standins=0`). The look-dev page draws no HUD.
 */
const captureQuery = (quality: CaptureQuality) => `quality=${quality}&standins=0`;
export const CLIP_NAME = 'hollowman-lookdev-clip.mp4';
const REVIEW_DIR = join(repoRoot, 'docs/screenshots/lookdev');
/**
 * The e2e suite's iOS Safari WebGL emulation (#191), loaded at run time: that file is typed
 * against the e2e project's DOM types, not this tool's.
 */
const IOS_WEBGL = join(repoRoot, 'tests/e2e/support/ios-webgl.ts');
async function iosFloatFilteringScript(): Promise<string> {
  const mod = (await import(IOS_WEBGL)) as { IOS_FLOAT_FILTERING_SCRIPT: string };
  return mod.IOS_FLOAT_FILTERING_SCRIPT;
}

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

async function openClip(
  browser: Browser,
  context: BrowserContextOptions,
  quality: CaptureQuality,
  t?: number,
  ios = false,
) {
  const page = await browser.newPage(context);
  if (ios) await page.addInitScript({ content: await iosFloatFilteringScript() });
  page.on('pageerror', (e) => console.error(`clip page error: ${e.message}`));
  const still = t === undefined ? '' : `&t=${t}`;
  await page.goto(`${BASE}/lookdev?clip=hollowman&${captureQuery(quality)}${still}`);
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
  const page = await openClip(
    browser,
    {
      viewport: { width: CLIP_SIZE.width / SCALE, height: CLIP_SIZE.height / SCALE },
      deviceScaleFactor: SCALE,
    },
    CLIP_QUALITY,
  );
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
  type Still = keyof typeof CLIP_STILLS;
  const still = async (
    context: BrowserContextOptions,
    q: CaptureQuality,
    name: Still,
    file: string,
    ios = false,
  ) => {
    const t = CLIP_STILLS[name];
    const page = await openClip(browser, context, q, t, ios);
    await page.screenshot({ path: join(REVIEW_DIR, file), type: 'jpeg', quality: 90 });
    console.log(`  still: ${file} (t = ${t} s)`);
    await page.close();
  };
  for (const q of STILL_QUALITIES) {
    for (const name of Object.keys(CLIP_STILLS) as Still[]) {
      const context = { viewport: STILL_VIEWPORT, deviceScaleFactor: SCALE };
      await still(context, q, name, `${name}-${q}.jpg`);
    }
  }
  await still(devices[PHONE.device]!, 'medium', PHONE.still, 'hollowman-iphone13-medium.jpg', true);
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
