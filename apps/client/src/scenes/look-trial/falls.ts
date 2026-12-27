import {
  type AnimationClip,
  Euler,
  MathUtils,
  type Object3D,
  PropertyBinding,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from 'three';
import { groundToBody } from '../../characters/body-ground';
import type { LoadedRig } from '../../characters/rig-loader';

/** The part of the fall it spends on its knees, swaying (seconds of the clip), and how long that takes here. */
const KNEELS = [0.4, 1.1] as const;
const KNEELS_FOR = 0.2;
/** While it pitches forward from there the feet go from standing on their toes to lying on the ground. */
const PITCHES = [1.2, 1.5] as const;
/** How far a foot then points on along its shin (0 as it was, 1 all the way). */
const POINTS = 0.8;

/** When a moment of the clip comes, with the kneeling cut short. */
const comes = (t: number): number => {
  const [from, to] = KNEELS;
  if (t <= from) return t;
  return t < to ? from + ((t - from) / (to - from)) * KNEELS_FOR : t - (to - from) + KNEELS_FOR;
};

/** What joints give when a body lies: about the bone's own x, and round its own length (radians). */
export type Lies = Readonly<Record<string, readonly [number, number?]>>;

/**
 * The game's fall and roll for a body of its own shape (#326). The fall ends on the tips of the toes,
 * which holds the whole body a hand's breadth or two over the ground: here the feet lie down as well.
 */
export function fitFalls(
  source: Object3D,
  clips: LoadedRig['combatClips'],
  lies: Lies,
): LoadedRig['combatClips'] {
  if (!clips) return clips;
  const fall = clips.defeated.clone();
  for (const name of ['Foot.L', 'Foot.R'].map((n) => PropertyBinding.sanitizeNodeName(n)))
    lieDown(fall, name);
  for (const [name, give] of Object.entries(lies)) settle(fall, name, give);
  for (const track of fall.tracks) track.times = track.times.map(comes);
  fall.resetDuration();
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
    const much = MathUtils.smoothstep(t, ...PITCHES);
    turn.setFromEuler(by.set(bend * much, round * much, 0));
    own
      .fromArray(track.values, i * 4)
      .multiply(turn)
      .toArray(track.values, i * 4);
  });
}

function lieDown(fall: AnimationClip, name: string): void {
  const track = fall.tracks.find((t) => t.name === `${name}.quaternion`);
  if (!(track instanceof QuaternionKeyframeTrack)) return;
  const own = new Quaternion();
  const turn = new Quaternion();
  const none = new Quaternion();
  const toes = new Vector3();
  const along = new Vector3();
  track.times.forEach((t, i) => {
    const much = MathUtils.smoothstep(t, ...PITCHES);
    if (!much) return;
    own.fromArray(track.values, i * 4);
    // (A bone lies along its own y: in the shin's space the foot's is `toes`, and the shin's is up.)
    toes.set(0, 1, 0).applyQuaternion(own);
    along
      .set(0, 1, 0)
      .multiplyScalar(POINTS)
      .addScaledVector(toes, 1 - POINTS)
      .normalize();
    turn.setFromUnitVectors(toes, along);
    none.identity().slerp(turn, much);
    own.premultiply(none).toArray(track.values, i * 4);
  });
}
