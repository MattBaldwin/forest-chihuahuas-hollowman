/**
 * pnpm audio:build [name ...] — render every sound in SOUNDS, BLOWS and SCREAMS (or the named ones) with
 * ffmpeg (blows and screams with dsp.ts), set its level, and write `<name>.ogg` (Opus) and `<name>.aac.m4a` (AAC) to
 * apps/client/public/assets/audio/<category>/. Run `pnpm audio:fetch` first.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { BLOWS, HEADROOM_DB, makeBlow } from './blows';
import { RATE, type Samples } from './dsp';
import { encodeArgs, normalizeGain, renderArgs } from './graph';
import { type Encoded, outputFiles, type Sound, type SourceKey, SOUNDS, SOURCES } from './library';
import { makeScream, SCREAMS } from './screams';
import { FFMPEG, OUT_DIR, PUBLIC_DIR, sourcePath } from './paths';

function ffmpeg(args: string[]): string {
  const r = spawnSync(FFMPEG, args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg failed (${r.status}): ${r.stderr}`);
  return r.stderr;
}

/** Peak level (dBFS, unclipped: the render is float) of a file once mixed to `channels`. */
export function measurePeak(file: string, channels: number): number {
  const log = ffmpeg([
    '-hide_banner',
    '-i',
    file,
    '-ac',
    String(channels),
    '-af',
    'astats=measure_perchannel=none:measure_overall=Peak_level',
    '-f',
    'null',
    '-',
  ]);
  const m = /Peak level dB: (-?[\d.]+|-inf)/.exec(log);
  if (!m || m[1] === '-inf') throw new Error(`could not measure the peak of ${file}`);
  return Number(m[1]);
}

const only = new Set(process.argv.slice(2));
const sounds = SOUNDS.filter((s) => only.size === 0 || only.has(s.name));
await mkdir(join(OUT_DIR, 'render'), { recursive: true });
const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;
let total = 0;

const input = (key: SourceKey): string => {
  const path = sourcePath(SOURCES[key]);
  if (!existsSync(path)) throw new Error(`${path} is missing: run pnpm audio:fetch`);
  return path;
};

async function encode(
  sound: Pick<Sound, 'name' | 'category'> & Encoded,
  seconds: number,
  wav: string,
  gain: number,
): Promise<void> {
  const files = outputFiles(sound);
  const sizes: string[] = [];
  for (const [format, rel] of [
    ['opus', files.ogg],
    ['aac', files.aac],
  ] as const) {
    const out = join(PUBLIC_DIR, rel);
    await mkdir(dirname(out), { recursive: true });
    ffmpeg(encodeArgs(sound, wav, gain, format, out));
    const size = (await stat(out)).size;
    if (format === 'opus') total += size;
    sizes.push(`${format} ${kb(size)}`);
  }
  console.log(`${sound.name.padEnd(24)} ${seconds}s  gain ${gain} dB  ${sizes.join(', ')}`);
}

for (const sound of sounds) {
  const wav = join(OUT_DIR, 'render', `${sound.name}.wav`);
  ffmpeg(
    renderArgs(
      sound,
      sound.layers.map((l) => input(l.source)),
      wav,
    ),
  );
  await encode(sound, sound.length, wav, normalizeGain(sound, measurePeak(wav, sound.channels)));
}

/** Decoded recordings the blows and screams are cut from. */
const decoded = new Map<SourceKey, Samples>();
function recording(key: SourceKey): Samples {
  let x = decoded.get(key);
  if (!x) {
    const raw = ['-v', 'error', '-i', input(key), '-ac', '1', '-ar', String(RATE), '-f', 'f32le'];
    const r = spawnSync(FFMPEG, [...raw, '-'], { maxBuffer: 1 << 28 });
    if (r.status !== 0) throw new Error(`ffmpeg failed (${r.status}): ${String(r.stderr)}`);
    const bytes = new Uint8Array(r.stdout);
    x = Float64Array.from(new Float32Array(bytes.buffer, 0, bytes.length >> 2));
    decoded.set(key, x);
  }
  return x;
}

const wanted = ({ name }: { name: string }) => only.size === 0 || only.has(name);
const made = [
  ...BLOWS.filter(wanted).map((b) => [b, () => makeBlow(b, recording)] as const),
  ...SCREAMS.filter(wanted).map((s) => [s, () => makeScream(s, recording)] as const),
];
for (const [blow, make] of made) {
  const samples = make();
  const base = join(OUT_DIR, 'render', blow.name);
  await writeFile(`${base}.f32`, Buffer.from(Float32Array.from(samples).buffer));
  const wav = `${base}.wav`;
  const raw = ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1'];
  ffmpeg([...raw, '-i', `${base}.f32`, '-c:a', 'pcm_f32le', wav]);
  await encode(blow, Number((samples.length / RATE).toFixed(2)), wav, -HEADROOM_DB);
}
console.log(
  `Built ${sounds.length + made.length} sound(s), ${kb(total)} of Opus. List new files in ASSETS.md.`,
);
