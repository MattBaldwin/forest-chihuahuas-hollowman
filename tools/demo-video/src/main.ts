/**
 * Render the prototype demo video (#132): `pnpm demo:video`.
 *
 * 1. Mix the sounds with ffmpeg (`audio`): the recorded library by default (#138), or the old
 *    synthesized placeholders with `--sound=synth`.
 * 2. Start the game server and the client dev server (the look-dev director is dev-only).
 * 3. Capture every frame offline (`frames`), then the vertical cut's frames (`vertical`).
 * 4. Encode both videos with ffmpeg (`encode`).
 *
 * Options: `--steps=audio,frames,vertical,encode` (default: all; add `clean` to start over),
 * `--sound=recorded|synth` (default `recorded`), `--out=<dir>` (default
 * `tools/demo-video/out`). Frames already captured are kept, so a rerun resumes; delete the
 * output folder to render from scratch. Needs ffmpeg with libx264 on the PATH (or `FFMPEG`).
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
  AUDIO,
  DEMO_DURATION,
  DEMO_FPS,
  DEMO_SIZE,
  SEGMENTS,
  type SoundId,
  VERTICAL_CUT,
} from '../../../apps/client/src/lookdev/demo/timeline';
import { captureBuilder, captureLobby, captureLookdev, frameRange, lookdevFrames } from './capture';
import { encodeWav } from './dsp';
import { mixArgs } from './mix';
import { parseSoundSource, RECORDED, recordedPath, type SoundSource } from './recorded';
import { renderSound } from './sounds';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';
const CLIENT_PORT = 5173;
const SERVER_PORT = 2567;
const BASE = `http://localhost:${CLIENT_PORT}`;
/** The issue's size budget for the main video. */
const MAX_VIDEO_BYTES = 60 * 1024 * 1024;
/**
 * The builder and lobby are captured at a smaller CSS viewport scaled up to the video size,
 * so their UI reads at 1080p (at 1920 CSS pixels wide it is small and mostly empty space).
 */
const UI_VIEWPORT = { width: 1152, height: 648, deviceScaleFactor: DEMO_SIZE.width / 1152 };

export const VIDEO_NAME = 'hollowman-prototype-demo.mp4';
export const VERTICAL_NAME = 'hollowman-prototype-demo-vertical.mp4';

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit?.slice(name.length + 3);
}

function ffmpeg(args: string[]): void {
  const r = spawnSync(FFMPEG, args, { stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`ffmpeg failed (${r.status}): ${args.join(' ')}`);
}

async function up(url: string): Promise<boolean> {
  try {
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
}

async function waitUp(url: string, seconds: number): Promise<void> {
  for (let i = 0; i < seconds * 2; i++) {
    if (await up(url)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`demo video: ${url} did not come up`);
}

/** Start the game server and the client dev server unless they are already running. */
async function startServers(): Promise<ChildProcess[]> {
  const children: ChildProcess[] = [];
  const serverHealth = `http://localhost:${SERVER_PORT}/health`;
  if (!(await up(serverHealth))) {
    console.log('Building and starting the game server…');
    const build = spawnSync('pnpm', ['--filter', '@fch/server', 'build'], {
      cwd: repoRoot,
      stdio: 'inherit',
    });
    if (build.status !== 0) throw new Error('demo video: server build failed');
    children.push(
      spawn('node', ['apps/server/dist/main.js'], {
        cwd: repoRoot,
        stdio: 'inherit',
        env: {
          ...process.env,
          PORT: String(SERVER_PORT),
          ALLOWED_ORIGINS: BASE,
          LOG_LEVEL: 'warn',
        },
      }),
    );
    await waitUp(serverHealth, 60);
  }
  if (!(await up(BASE))) {
    console.log('Starting the client dev server…');
    children.push(
      spawn(
        'pnpm',
        ['--filter', '@fch/client', 'exec', 'vite', '--port', String(CLIENT_PORT), '--strictPort'],
        {
          cwd: repoRoot,
          stdio: 'inherit',
        },
      ),
    );
    await waitUp(BASE, 90);
  }
  return children;
}

async function renderAudio(out: string, source: SoundSource): Promise<string> {
  const ids = [...new Set(AUDIO.map((c) => c.sound))] as SoundId[];
  const mix = join(out, 'mix.wav');
  if (source === 'recorded') {
    for (const id of ids) {
      const file = recordedPath(repoRoot, id);
      if (!existsSync(file)) throw new Error(`demo video: ${file} is missing (pnpm audio:build)`);
      console.log(`  sound: ${id} ← ${RECORDED[id].name}`);
    }
    ffmpeg(
      mixArgs(
        AUDIO,
        (id) => recordedPath(repoRoot, id),
        DEMO_DURATION,
        mix,
        (id) => RECORDED[id].loop,
      ),
    );
  } else {
    const dir = join(out, 'audio');
    await mkdir(dir, { recursive: true });
    const wavFor = (id: SoundId) => join(dir, `${id}.wav`);
    for (const id of ids) {
      await writeFile(wavFor(id), encodeWav(renderSound(id)));
      console.log(`  sound: ${id} (synthesized)`);
    }
    ffmpeg(mixArgs(AUDIO, wavFor, DEMO_DURATION, mix));
  }
  console.log(`  mix: ${mix}`);
  return mix;
}

async function captureFrames(out: string, steps: Set<string>): Promise<void> {
  const children = await startServers();
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    if (steps.has('frames')) {
      const dir = join(out, 'frames');
      console.log('Capturing look-dev frames…');
      await captureLookdev(browser, BASE, dir, lookdevFrames(), DEMO_SIZE);
      for (const s of SEGMENTS) {
        if (s.kind === 'builder') {
          console.log('Capturing the builder…');
          await captureBuilder(browser, BASE, dir, UI_VIEWPORT);
        } else if (s.kind === 'lobby') {
          console.log('Capturing the lobby…');
          await captureLobby(browser, BASE, dir, UI_VIEWPORT);
        }
      }
    }
    if (steps.has('vertical')) {
      console.log('Capturing the vertical cut…');
      const first = Math.round(VERTICAL_CUT.start * DEMO_FPS);
      const frames = frameRange(VERTICAL_CUT.start, VERTICAL_CUT.end);
      await captureLookdev(
        browser,
        BASE,
        join(out, 'vertical'),
        frames,
        { width: VERTICAL_CUT.width, height: VERTICAL_CUT.height },
        { vertical: true, name: (f) => `${String(f - first).padStart(5, '0')}.jpg` },
      );
    }
  } finally {
    await browser.close();
    for (const c of children) c.kill();
  }
}

async function encode(out: string): Promise<void> {
  const mix = join(out, 'mix.wav');
  const total = Math.round(DEMO_DURATION * DEMO_FPS);
  for (let f = 0; f < total; f++) {
    await stat(join(out, 'frames', `${String(f).padStart(5, '0')}.jpg`)).catch(() => {
      throw new Error(`demo video: frame ${f} is missing; run the frames step`);
    });
  }
  const video = join(out, VIDEO_NAME);
  const x264 = ['-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-pix_fmt', 'yuv420p'];
  const aac = ['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'];
  ffmpeg([
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-framerate',
    String(DEMO_FPS),
    '-i',
    join(out, 'frames', '%05d.jpg'),
    '-i',
    mix,
    ...x264,
    '-crf',
    '20',
    '-maxrate',
    '4500k',
    '-bufsize',
    '9000k',
    ...aac,
    '-t',
    String(DEMO_DURATION),
    video,
  ]);
  const size = (await stat(video)).size;
  console.log(`  ${video}: ${(size / 1024 / 1024).toFixed(1)} MB`);
  if (size > MAX_VIDEO_BYTES) throw new Error('demo video: over the 60 MB budget');

  const len = VERTICAL_CUT.end - VERTICAL_CUT.start;
  ffmpeg([
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-framerate',
    String(DEMO_FPS),
    '-i',
    join(out, 'vertical', '%05d.jpg'),
    '-ss',
    String(VERTICAL_CUT.start),
    '-t',
    String(len),
    '-i',
    mix,
    '-af',
    `afade=t=in:d=0.3,afade=t=out:st=${len - 0.4}:d=0.4`,
    ...x264,
    '-crf',
    '20',
    '-maxrate',
    '6000k',
    '-bufsize',
    '12000k',
    ...aac,
    '-t',
    String(len),
    join(out, VERTICAL_NAME),
  ]);
  console.log(`  ${join(out, VERTICAL_NAME)}`);
}

async function main(): Promise<void> {
  const out = resolve(arg('out') ?? join(here, '..', 'out'));
  const steps = new Set((arg('steps') ?? 'audio,frames,vertical,encode').split(','));
  if (steps.has('clean')) await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  if (steps.has('audio')) {
    const source = parseSoundSource(arg('sound'));
    console.log(`Mixing sound (${source})…`);
    await renderAudio(out, source);
  }
  if (steps.has('frames') || steps.has('vertical')) await captureFrames(out, steps);
  if (steps.has('encode')) {
    console.log('Encoding…');
    await encode(out);
  }
}

await main();
