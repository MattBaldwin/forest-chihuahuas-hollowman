/**
 * The demo's sounds from the recorded library (#138, tools/audio-library). This is the default;
 * the synthesized sounds in sounds.ts stay as a fallback behind `--sound=synth`.
 */
import { join } from 'node:path';
import type { SoundId } from '../../../apps/client/src/lookdev/demo/timeline';

/** Library sound (`apps/client/public/assets/audio/<category>/<name>.ogg`) for each demo cue. */
export const RECORDED: Record<SoundId, { name: string; loop: boolean }> = {
  drone: { name: 'music/dread-drone', loop: true },
  ambience: { name: 'ambience/forest-night', loop: true },
  fire: { name: 'foley/campfire-near', loop: true },
  growl: { name: 'creature/hollowman-growl-distant', loop: false },
  bark: { name: 'creature/chihuahua-bark', loop: false },
  click: { name: 'foley/flashlight-click', loop: false },
  // Its reversed swell leads into the hit at 0.5 s, like the cue expects.
  stinger: { name: 'stinger/stinger-slam', loop: false },
};

export type SoundSource = 'recorded' | 'synth';

export function parseSoundSource(value: string | undefined): SoundSource {
  if (value === undefined || value === 'recorded') return 'recorded';
  if (value === 'synth') return 'synth';
  throw new Error(`--sound must be "recorded" or "synth", not "${value}"`);
}

export function recordedPath(repoRoot: string, id: SoundId): string {
  return join(repoRoot, 'apps/client/public/assets/audio', `${RECORDED[id].name}.ogg`);
}
