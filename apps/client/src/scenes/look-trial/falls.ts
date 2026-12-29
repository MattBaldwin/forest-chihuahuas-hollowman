import {
  type AnimationClip,
  Euler,
  MathUtils,
  type Object3D,
  PropertyBinding,
  Quaternion,
  QuaternionKeyframeTrack,
} from 'three';
import { groundToBody } from '../../characters/body-ground';
import type { LoadedRig } from '../../characters/rig-loader';

/** The joints give from when the hip is down until the body lies (seconds of the clip). */
export const COMES_TO_LIE = [0.56, 1] as const;

/** What joints give when a body lies: about the bone's own x, and round its own length (radians). */
export type Lies = Readonly<Record<string, readonly [number, number?]>>;

/**
 * The game's fall and roll for a body of its own shape (#326). The fall is as the clip has it; only
 * where another body's hands, head or clothes would hold it off the ground, its joints give.
 */
export function fitFalls(
  source: Object3D,
  clips: LoadedRig['combatClips'],
  lies: Lies = {},
): LoadedRig['combatClips'] {
  if (!clips) return clips;
  const fall = clips.defeated.clone();
  for (const [name, give] of Object.entries(lies)) settle(fall, name, give);
  return {
    ...clips,
    defeated: groundToBody(source, fall),
    dodge: groundToBody(source, clips.dodge),
  };
}

/** The joints give as it comes down. */
function settle(
  fall: AnimationClip,
  bone: string,
  [bend, round = 0]: readonly [number, number?],
): void {
  const name = PropertyBinding.sanitizeNodeName(bone);
  const track = fall.tracks.find((t) => t.name === `${name}.quaternion`);
  if (!(track instanceof QuaternionKeyframeTrack)) return;
  const own = new Quaternion();
  const turn = new Quaternion();
  const by = new Euler();
  track.times.forEach((t, i) => {
    const much = MathUtils.smoothstep(t, ...COMES_TO_LIE);
    turn.setFromEuler(by.set(bend * much, round * much, 0));
    own
      .fromArray(track.values, i * 4)
      .multiply(turn)
      .toArray(track.values, i * 4);
  });
}
