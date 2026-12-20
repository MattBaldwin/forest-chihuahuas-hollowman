/**
 * Builds the ffmpeg command that mixes the sound cues in `AUDIO` (timeline.ts) into one
 * stereo track: each cue is trimmed, faded, set to its level and delayed to its start time.
 */
import type { SoundCue, SoundId } from '../../../apps/client/src/lookdev/demo/timeline';

/** Output limiter ceiling (about -1 dBFS) so stacked cues never clip. */
export const LIMIT = 0.89;

const fmt = (n: number) => Number(n.toFixed(4)).toString();

/**
 * ffmpeg arguments (without the binary) that read one audio file per cue (`wavFor(sound)`) and
 * write a `duration`-second mix to `out`. Sounds for which `loops(sound)` is true are seamless
 * loops and repeat for as long as their cue needs.
 */
export function mixArgs(
  cues: readonly SoundCue[],
  wavFor: (sound: SoundId) => string,
  duration: number,
  out: string,
  loops: (sound: SoundId) => boolean = () => false,
): string[] {
  const args = ['-y', '-hide_banner', '-loglevel', 'error'];
  for (const cue of cues) {
    if (loops(cue.sound)) args.push('-stream_loop', '-1');
    args.push('-i', wavFor(cue.sound));
  }
  const chains = cues.map((cue, i) => {
    const filters = [
      'aresample=48000',
      'aformat=channel_layouts=stereo',
      `atrim=0:${fmt(cue.duration)}`,
      'asetpts=PTS-STARTPTS',
    ];
    if (cue.fadeIn > 0) filters.push(`afade=t=in:st=0:d=${fmt(cue.fadeIn)}`);
    if (cue.fadeOut > 0)
      filters.push(`afade=t=out:st=${fmt(cue.duration - cue.fadeOut)}:d=${fmt(cue.fadeOut)}`);
    filters.push(`volume=${cue.gainDb}dB`);
    const ms = Math.round(cue.at * 1000);
    filters.push(`adelay=${ms}|${ms}`);
    return `[${i}:a]${filters.join(',')}[c${i}]`;
  });
  const inputs = cues.map((_, i) => `[c${i}]`).join('');
  const graph = [
    ...chains,
    `${inputs}amix=inputs=${cues.length}:normalize=0:duration=longest,` +
      `apad=whole_dur=${fmt(duration)},atrim=0:${fmt(duration)},alimiter=limit=${LIMIT}:level=false[mix]`,
  ].join(';');
  args.push('-filter_complex', graph, '-map', '[mix]', '-ar', '48000', '-ac', '2', out);
  return args;
}
