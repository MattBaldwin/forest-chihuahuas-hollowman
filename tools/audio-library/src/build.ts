/**
 * pnpm audio:build [name ...] — render every sound in SOUNDS (or the named ones) with ffmpeg,
 * peak-normalize it, and write `<name>.ogg` (Opus) and `<name>.aac.m4a` (AAC) to
 * apps/client/public/assets/audio/<category>/. Run `pnpm audio:fetch` first.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { encodeArgs, normalizeGain, renderArgs } from './graph';
import { outputFiles, SOUNDS, SOURCES } from './library';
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
for (const sound of sounds) {
  const inputs = sound.layers.map((l) => sourcePath(SOURCES[l.source]));
  for (const input of inputs) {
    if (!existsSync(input)) throw new Error(`${input} is missing: run pnpm audio:fetch`);
  }
  const wav = join(OUT_DIR, 'render', `${sound.name}.wav`);
  ffmpeg(renderArgs(sound, inputs, wav));
  const gain = normalizeGain(sound, measurePeak(wav, sound.channels));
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
  console.log(`${sound.name.padEnd(24)} ${sound.length}s  gain ${gain} dB  ${sizes.join(', ')}`);
}
console.log(`Built ${sounds.length} sound(s), ${kb(total)} of Opus. List new files in ASSETS.md.`);
