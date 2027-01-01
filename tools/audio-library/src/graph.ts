/**
 * Turns a `Sound` (library.ts) into ffmpeg arguments. Pure functions, so they are unit-tested
 * without ffmpeg; build.ts runs them.
 *
 * 1. `renderArgs`: every layer is trimmed, re-pitched, filtered, reverberated, reversed, faded,
 *    levelled and delayed; the layers are summed; the mix gets its own post filters and reverb;
 *    then it is either looped (the tail crossfaded into the head) or padded and cut to length.
 *    Output: 48 kHz float WAV.
 * 2. `encodeArgs`: peak-normalize that WAV and encode it to Opus-in-Ogg or AAC-in-MP4.
 */
import type { Layer, Reverb, Sound } from './library';
import { bitrates } from './library';

export const SAMPLE_RATE = 48000;

const fmt = (n: number) => Number(n.toFixed(4)).toString();

/** Filters that build a stereo, decaying, damped noise impulse response into `[label]`. */
export function impulseResponse(reverb: Reverb, seed: number, label: string): string {
  const d = fmt(reverb.seconds);
  const noise = (s: number, l: string) =>
    `anoisesrc=d=${d}:c=pink:r=${SAMPLE_RATE}:a=0.5:s=${s}[${l}]`;
  return [
    noise(seed, `${label}l`),
    noise(seed + 1, `${label}r`),
    `[${label}l][${label}r]join=inputs=2:channel_layout=stereo,` +
      `afade=t=out:st=0:d=${d}:curve=exp,lowpass=f=${reverb.damp}[${label}]`,
  ].join(';');
}

/**
 * Graph statements that add reverb to `[input]` and write `[output]`. The input is padded by the
 * tail length so the tail rings out.
 */
export function reverbChain(reverb: Reverb, input: string, output: string, seed: number): string[] {
  const ir = `${output}ir`;
  return [
    impulseResponse(reverb, seed, ir),
    `[${input}]apad=pad_dur=${fmt(reverb.seconds)},asplit[${output}d][${output}w]`,
    `[${output}w][${ir}]afir=gtype=gn[${output}wet]`,
    `[${output}d][${output}wet]amix=inputs=2:normalize=0:weights=${fmt(reverb.dry)} ${fmt(reverb.wet)}[${output}]`,
  ];
}

/** Length of a layer in the sound before its reverb, reversal and `after` filters. */
export function layerLength(layer: Layer): number {
  return (layer.end - layer.start) / (layer.pitch ?? 1);
}

/** Graph statements for one layer: reads input `index`, writes `[L<index>]`. */
export function layerChain(layer: Layer, index: number): string[] {
  const out = `L${index}`;
  const head = [
    `aresample=${SAMPLE_RATE}`,
    'aformat=sample_fmts=fltp:channel_layouts=stereo',
    `atrim=start=${fmt(layer.start)}:end=${fmt(layer.end)}`,
    'asetpts=PTS-STARTPTS',
  ];
  if (layer.pitch !== undefined && layer.pitch !== 1) {
    head.push(`asetrate=${Math.round(SAMPLE_RATE * layer.pitch)}`, `aresample=${SAMPLE_RATE}`);
  }
  head.push(...(layer.filters ?? []));
  const statements: string[] = [];
  let label = `${out}a`;
  statements.push(`[${index}:a]${head.join(',')}[${label}]`);
  if (layer.reverb) {
    statements.push(...reverbChain(layer.reverb, label, `${out}r`, 100 + index * 2));
    label = `${out}r`;
  }
  const tail: string[] = [];
  if (layer.reverse) tail.push('areverse');
  tail.push(...(layer.after ?? []));
  if (layer.fadeIn) tail.push(`afade=t=in:st=0:d=${fmt(layer.fadeIn)}`);
  if (layer.fadeOut) {
    // Fade the end of the dry part (a reverb tail, if any, rings on after it).
    const end = layerLength(layer);
    tail.push(`afade=t=out:st=${fmt(Math.max(0, end - layer.fadeOut))}:d=${fmt(layer.fadeOut)}`);
  }
  tail.push(`volume=${fmt(layer.gainDb ?? 0)}dB`);
  const ms = Math.round((layer.at ?? 0) * 1000);
  if (ms > 0) tail.push(`adelay=${ms}:all=1`);
  statements.push(`[${label}]${tail.join(',')}[${out}]`);
  return statements;
}

/** ffmpeg arguments that render `sound` from `inputs` (one path per layer) to a float WAV. */
export function renderArgs(sound: Sound, inputs: readonly string[], out: string): string[] {
  if (inputs.length !== sound.layers.length) {
    throw new Error(`${sound.name}: ${sound.layers.length} layers but ${inputs.length} inputs`);
  }
  const args = ['-y', '-hide_banner', '-loglevel', 'error'];
  for (const input of inputs) args.push('-i', input);
  const graph: string[] = sound.layers.flatMap((layer, i) => layerChain(layer, i));
  const layers = sound.layers.map((_, i) => `[L${i}]`).join('');
  const post = sound.post?.length ? `,${sound.post.join(',')}` : '';
  graph.push(
    sound.layers.length > 1
      ? `${layers}amix=inputs=${sound.layers.length}:normalize=0:duration=longest${post}[mix]`
      : `${layers}anull${post}[mix]`,
  );
  let label = 'mix';
  if (sound.reverb) {
    graph.push(...reverbChain(sound.reverb, label, 'rev', 1));
    label = 'rev';
  }
  const len = sound.length;
  if (sound.loop) {
    const x = sound.loop.crossfade;
    // Render length + crossfade, then blend the tail into the head: the output ends where the
    // source was at `x` seconds, which is exactly where it starts, so the loop is seamless.
    // (An equal-power crossfade by hand: ffmpeg 6's acrossfade stalls behind asplit.)
    const ms = Math.round((len - x) * 1000);
    graph.push(
      `[${label}]apad,atrim=0:${fmt(len + x)},asplit[body0][head0]`,
      `[body0]atrim=${fmt(x)}:${fmt(len + x)},asetpts=PTS-STARTPTS,` +
        `afade=t=out:st=${fmt(len - x)}:d=${fmt(x)}:curve=qsin[body]`,
      `[head0]atrim=0:${fmt(x)},asetpts=PTS-STARTPTS,` +
        `afade=t=in:st=0:d=${fmt(x)}:curve=qsin,adelay=${ms}:all=1[head]`,
      `[body][head]amix=inputs=2:normalize=0:duration=longest,atrim=0:${fmt(len)}[out]`,
    );
  } else {
    graph.push(`[${label}]apad,atrim=0:${fmt(len)},afade=t=out:st=${fmt(len - 0.05)}:d=0.05[out]`);
  }
  args.push(
    '-filter_complex',
    graph.join(';'),
    '-map',
    '[out]',
    '-ar',
    String(SAMPLE_RATE),
    '-ac',
    '2',
    '-c:a',
    'pcm_f32le',
    out,
  );
  return args;
}

/** Gain (dB) that brings a measured peak to the sound's target peak. */
export function normalizeGain(sound: Sound, measuredPeakDb: number): number {
  return Number((sound.peakDb - measuredPeakDb).toFixed(2));
}

/** ffmpeg arguments that level and encode a rendered WAV. */
export function encodeArgs(
  sound: Pick<Sound, 'channels'>,
  wav: string,
  gainDb: number,
  format: 'opus' | 'aac',
  out: string,
): string[] {
  const rates = bitrates(sound);
  const codec =
    format === 'opus'
      ? ['-c:a', 'libopus', '-b:a', `${rates.opus}k`, '-vbr', 'on', '-application', 'audio']
      : ['-c:a', 'aac', '-b:a', `${rates.aac}k`, '-movflags', '+faststart'];
  return [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    wav,
    '-af',
    `volume=${gainDb}dB,alimiter=limit=0.98:level=false:attack=1:release=20`,
    '-ac',
    String(sound.channels),
    '-ar',
    String(SAMPLE_RATE),
    ...codec,
    '-map_metadata',
    '-1',
    '-fflags',
    '+bitexact',
    '-flags:a',
    '+bitexact',
    out,
  ];
}
