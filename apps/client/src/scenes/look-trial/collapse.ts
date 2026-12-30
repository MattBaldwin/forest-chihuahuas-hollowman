import {
  type AnimationClip,
  AnimationMixer,
  MathUtils,
  Matrix4,
  type Object3D,
  PropertyBinding,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from 'three';

/** A direction for a lying body: towards its head, out to its left, and up. */
type Way = readonly [on: number, out: number, up: number];

/**
 * Where a bone lies along, and where its own +z looks (the back of a leg, the face of a head). With a next joint named, that ends as
 * far above or below the hips as `along` says (metres), however they came to lie.
 */
type Lay = readonly [bone: string, along: Way, looks: Way, next?: string];

/**
 * Someone who went down and stayed there, not a figure laid out straight: the left knee is drawn up
 * to the side, both feet have fallen outward, and the head rests on its cheek, towards that knee.
 */
const LAID: readonly Lay[] = [
  ['UpperLeg.L', [-0.52, 0.85, -0.06], [-0.8, -0.5, 0.35], 'LowerLeg.L'],
  ['LowerLeg.L', [-0.86, -0.5, -0.07], [0.5, -0.8, 0.35], 'Foot.L'],
  ['Foot.L', [-0.95, 0.2, -0.16], [-0.18, -0.9, 0.35]],
  ['UpperLeg.R', [-0.97, -0.18, -0.07], [-0.1, 0.45, 0.89], 'LowerLeg.R'],
  ['LowerLeg.R', [-0.99, 0.06, -0.05], [0, 0.6, 0.8], 'Foot.R'],
  ['Foot.R', [-0.75, -0.64, -0.1], [0.08, 0.68, 0.73]],
  ['Neck', [0.98, 0.1, 0], [0, 0.5, -0.86]],
  ['Head', [0.97, 0.2, 0], [0, 0.9, -0.42]],
];
/** How far its back is from upright as it begins to go limp, and once it all has (the cosine). */
const LIMP = [0.45, 0.1] as const;

/** The game's death fall, ending as `LAID` for the body of `source` (#326). */
export function collapsing(source: Object3D, fall: AnimationClip): AnimationClip {
  const bone = (name: string) => source.getObjectByName(PropertyBinding.sanitizeNodeName(name))!;
  const was: (readonly [Object3D, Vector3, Quaternion])[] = [];
  source.traverse((o) => was.push([o, o.position.clone(), o.quaternion.clone()]));
  const clip = fall.clone();
  const mixer = new AnimationMixer(source);
  mixer.clipAction(fall).play();
  const pose = (t: number) => {
    mixer.setTime(Math.min(t, fall.duration - 1e-3));
    source.updateMatrixWorld(true);
  };
  const axis = (o: Object3D, i: number) =>
    new Vector3().setFromMatrixColumn(o.matrixWorld, i).normalize();
  const torso = bone('Torso');
  const limp = new Map<number, number>();
  const limpAt = (t: number) => {
    let much = limp.get(t);
    if (much === undefined) {
      pose(t);
      much = 1 - MathUtils.smoothstep(axis(torso, 1).y, LIMP[1], LIMP[0]);
      limp.set(t, much);
    }
    return much;
  };

  const times = clip.tracks
    .filter((t) => LAID.some(([name]) => t.name === key(name)))
    .map((t) => [...t.times].map(limpAt));
  pose(fall.duration);
  const on = axis(torso, 1).setY(0).normalize();
  const out = new Vector3(0, 1, 0).cross(on);
  const world = ([a, b, c]: Way) =>
    new Vector3(0, c, 0).addScaledVector(on, a).addScaledVector(out, b).normalize();
  const gives = new Map<string, Quaternion>();
  const at = (o: Object3D) => new Vector3().setFromMatrixPosition(o.matrixWorld);
  const level = at(bone('Hips')).y;
  for (const [name, along, looks, next] of LAID) {
    const b = bone(name);
    const y = world(along);
    if (next) {
      const [from, long] = [at(b), at(b).distanceTo(at(bone(next)))];
      const rise = MathUtils.clamp((level + along[2] - from.y) / long, -0.7, 0.7);
      y.setY(0)
        .setLength(Math.sqrt(1 - rise * rise))
        .setY(rise);
    }
    const x = y.clone().cross(world(looks)).normalize();
    const lies = new Quaternion().setFromRotationMatrix(
      new Matrix4().makeBasis(x, y, x.clone().cross(y)),
    );
    const own = b.quaternion.clone();
    b.quaternion.copy(b.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(lies));
    b.updateMatrixWorld(true);
    gives.set(key(name), own.invert().multiply(b.quaternion));
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(source);
  for (const [o, at, turn] of was) {
    o.position.copy(at);
    o.quaternion.copy(turn);
  }
  source.updateMatrixWorld(true);

  const own = new Quaternion();
  const none = new Quaternion();
  clip.tracks
    .filter((t) => gives.has(t.name))
    .forEach((track, n) => {
      if (!(track instanceof QuaternionKeyframeTrack)) return;
      track.times.forEach((_, i) => {
        none.identity().slerp(gives.get(track.name)!, times[n]![i]!);
        own
          .fromArray(track.values, i * 4)
          .multiply(none)
          .toArray(track.values, i * 4);
      });
    });
  return clip;
}

const key = (name: string) => `${PropertyBinding.sanitizeNodeName(name)}.quaternion`;
