/**
 * The Hollowman, rigged for stop-motion (#137, art direction → Cast). One continuous skinned
 * mesh on one skeleton (`hollowman-body.ts`): a heavy hunch, a long neck that juts and dips, a
 * gaunt ribbed chest around a dark hollow of roots and dead leaves, a split-bark mask, twig
 * fingers and roots trailing from his limbs and back. About 2.9 m tall even stooped. His small
 * cold eyes are his only light.
 *
 * `HollowmanPuppet` poses the whole skeleton from the stop-motion rules in `@fch/sim`: on every
 * travel jerk the WHOLE body snaps to a new pose in the same frames (it never glides, and no part
 * moves on its own), the split in his mask snaps wider, and close to a player he leans down over
 * them. Head tracking twists the whole neck, past what a human neck can do.
 */
import {
  createStalker,
  snapEase,
  stepStalker,
  type Point3,
  type StalkerState,
  type StalkerStep,
  type StopMotionConfig,
} from '@fch/sim';
import { createRng, type Rng } from '@fch/shared';
import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Euler,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Vector3,
} from 'three';
import { createBarkMaterial } from '../engine/look/bark-material';
import { PALETTE } from '../engine/palette';
import {
  BONE_NAMES,
  buildHollowmanBody,
  FINGER_SEGMENTS,
  FINGERS_PER_HAND,
  type BoneName,
} from './hollowman-body';
import { glow } from './stand-ins';

export { FINGER_SEGMENTS, FINGERS_PER_HAND };

export interface HollowmanRig {
  readonly root: Group;
  /** The body: one skinned mesh. */
  readonly mesh: SkinnedMesh;
  readonly skeleton: Skeleton;
  readonly bones: Readonly<Record<BoneName, Bone>>;
  /** The eyes: HDR, bright enough to bloom. His only light. */
  readonly eyes: MeshBasicMaterial;
  /** The head bone (head tracking ends here). */
  readonly headAim: Bone;
  /** Rotated by eye tracking. */
  readonly eyePivots: readonly Group[];
  /** Per finger, its bones from knuckle to tip. */
  readonly fingers: readonly (readonly Bone[])[];
  /** Where his breath leaves the split in his mask (rides the head). */
  readonly mouth: Object3D;
}

export function createHollowman(seed = 'hollowman'): HollowmanRig {
  const body = buildHollowmanBody(seed);
  const root = new Group();
  root.name = 'hollowman';

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(body.positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(body.normals, 3));
  geometry.setAttribute('color', new BufferAttribute(body.colors, 3));
  geometry.setAttribute('skinIndex', new BufferAttribute(body.skinIndex, 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(body.skinWeight, 4));
  geometry.setIndex(new BufferAttribute(body.indices, 1));
  // Bark: dark, rough and matte. The colour lives in the vertices (crevices and the chest
  // hollow are baked darker); the material adds fine bark relief and no light of its own.
  const material = createBarkMaterial();
  const mesh = new SkinnedMesh(geometry, material);
  mesh.name = 'hollowman-body';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // He leans and reaches well outside his bind-pose bounds.
  mesh.frustumCulled = false;
  root.add(mesh);

  const bones = {} as Record<BoneName, Bone>;
  const list = body.bones.map((def) => {
    const b = new Bone();
    b.name = def.name;
    bones[def.name] = b;
    return b;
  });
  body.bones.forEach((def, i) => {
    const b = list[i]!;
    if (def.parent < 0) {
      b.position.set(...def.at);
      mesh.add(b);
    } else {
      const p = body.bones[def.parent]!.at;
      b.position.set(def.at[0] - p[0], def.at[1] - p[1], def.at[2] - p[2]);
      list[def.parent]!.add(b);
    }
  });
  root.updateMatrixWorld(true);
  const skeleton = new Skeleton(list);
  mesh.bind(skeleton);
  skeleton.update();

  const eyes = new MeshBasicMaterial({ color: glow(PALETTE.hollowEyes, 4) });
  const eyeGeo = new SphereGeometry(0.011, 8, 6);
  const eyePivots = body.eyes.map(({ at, bone }) => {
    const parent = list[bone]!;
    const pivot = new Group();
    const origin = body.bones[bone]!.at;
    // Each eye sits on a short stalk from a pivot inside the socket, so turning the pivot moves
    // the point of light: the eyes visibly follow a player.
    pivot.position.set(at[0] - origin[0], at[1] - origin[1], at[2] - origin[2] - 0.03);
    const e = new Mesh(eyeGeo, eyes);
    e.position.z = 0.03;
    e.castShadow = false;
    pivot.add(e);
    parent.add(pivot);
    return pivot;
  });
  const mouth = new Object3D();
  const headAt = body.bones[BONE_NAMES.indexOf('head')]!.at;
  mouth.position.set(
    body.mouth[0] - headAt[0],
    body.mouth[1] - headAt[1],
    body.mouth[2] - headAt[2],
  );
  bones.head.add(mouth);

  return {
    root,
    mesh,
    skeleton,
    bones,
    eyes,
    headAim: bones.head,
    eyePivots,
    fingers: body.fingers.map((f) => f.map((i) => list[i]!)),
    mouth,
  };
}

// ---------------------------------------------------------------------------------------------
// Poses (agent's choice). Each is a set of bone rotations (radians, local x/y/z) on top of the
// rest stoop. The rest pose is already menacing; these keep him from ever repeating a pose.

type Rot = readonly [number, number, number];
export type BodyPose = Partial<Record<BoneName, Rot>>;

function mirror(p: BodyPose): BodyPose {
  const out: BodyPose = {};
  for (const [k, [x, y, z]] of Object.entries(p) as [BoneName, Rot][]) {
    const m = k.replace(/L$|R$|L(?=\d)|R(?=\d)/, (s) => (s === 'L' ? 'R' : 'L')) as BoneName;
    out[m] = [x, -y, -z];
  }
  return out;
}

const REACH: BodyPose = {
  spine2: [0.06, -0.12, 0.03],
  spine3: [0.05, -0.1, 0],
  clavicleR: [0, 0, 0.12],
  upperArmR: [-0.6, 0.1, 0.08],
  forearmR: [-0.4, 0, 0],
  upperArmL: [0.12, 0, -0.05],
  thighL: [-0.25, 0, 0],
  shinL: [0.3, 0, 0],
};
const HUNCH: BodyPose = {
  spine1: [0.1, 0.05, 0],
  spine2: [0.1, 0, 0],
  clavicleL: [0, 0, -0.16],
  clavicleR: [0, 0, 0.16],
  upperArmL: [-0.15, 0, 0.1],
  upperArmR: [-0.05, 0, -0.06],
  forearmL: [-0.2, 0, 0],
  thighL: [-0.18, 0, 0],
  thighR: [-0.22, 0, 0],
  shinL: [0.28, 0, 0],
  shinR: [0.34, 0, 0],
};
const SPLAY: BodyPose = {
  spine2: [0.03, 0.14, -0.04],
  spine3: [0, 0.08, 0],
  upperArmL: [-0.35, 0, -0.25],
  upperArmR: [-0.3, 0, 0.3],
  forearmL: [-0.3, 0, 0],
  forearmR: [-0.25, 0, 0],
  thighR: [-0.3, 0, 0],
  shinR: [0.32, 0, 0],
};

/** Stalking poses he snaps between, one per travel jerk. */
export const BODY_POSES: readonly BodyPose[] = [{}, REACH, HUNCH, mirror(REACH), SPLAY];

/**
 * Close to a player he leans down over them: the spine folds, the neck drops and stretches, and
 * his arms spread wide around them like a cage.
 */
export const LOOM_POSE: BodyPose = {
  spine1: [0.14, 0, 0],
  spine2: [0.2, 0, 0],
  spine3: [0.12, 0, 0],
  neck0: [0.24, 0, 0],
  neck1: [0.1, 0, 0],
  clavicleL: [0, 0, -0.2],
  clavicleR: [0, 0, 0.2],
  upperArmL: [-0.45, 0.3, -0.75],
  upperArmR: [-0.4, -0.3, 0.8],
  forearmL: [-0.65, 0, 0.35],
  forearmR: [-0.7, 0, -0.35],
  thighL: [-0.3, 0, 0],
  thighR: [-0.22, 0, 0],
  shinL: [0.42, 0, 0],
  shinR: [0.36, 0, 0],
};
/** Within this distance of the player he tracks, a jerk lands him in `LOOM_POSE`. */
export const LOOM_DISTANCE = 3.5;

/**
 * Head tracking twists the whole neck: each joint takes a share of the head's yaw, pitch and
 * roll, so the neck corkscrews and the head can turn and tilt past a human's range.
 */
const NECK_SHARE: readonly [BoneName, number, number][] = [
  // bone, share of yaw and pitch, share of roll (the twist)
  ['spine3', 0.08, 0.05],
  ['neck0', 0.2, 0.15],
  ['neck1', 0.22, 0.25],
  ['neck2', 0.22, 0.25],
  ['head', 0.28, 0.3],
];

/** The bones whose forward bend (x) the head counters. */
const BEND_CHAIN: readonly BoneName[] = ['spine1', 'spine2', 'spine3', 'neck0', 'neck1', 'neck2'];

/** How far each finger joint curls at full flex (radians), knuckle to tip. */
const CURL = [0.55, 0.75, 0.85];

/** The split in the mask: its rest opening and its opening after a snap (radians per half). */
export const SPLIT = { rest: 0.04, open: 0.26, holdSeconds: 1.1 } as const;

/** A travel jerk this far or more counts as a snap when someone else places him. */
const MOVED = 0.05;

const euler = new Euler(0, 0, 0, 'YXZ');

/**
 * Pose the skeleton: a body pose (stoop variations), the head's yaw/pitch/roll spread down the
 * neck, the mask's split, eyes and finger curl. Then lower the hips so his feet stay planted.
 */
export function poseHollowman(
  rig: HollowmanRig,
  s: StalkerState,
  body: BodyPose,
  split: number,
  restAnkle: number,
): void {
  const rot = new Map<BoneName, [number, number, number]>();
  for (const name of BONE_NAMES) rot.set(name, [0, 0, 0]);
  for (const [k, v] of Object.entries(body) as [BoneName, Rot][]) {
    const r = rot.get(k)!;
    r[0] += v[0];
    r[1] += v[1];
    r[2] += v[2];
  }
  // Like a stalking bird, the head holds its gaze while the body bends: it takes back most of
  // the chain's forward fold, so the face stays on the player.
  const fold = BEND_CHAIN.reduce((sum, n) => sum + (body[n]?.[0] ?? 0), 0);
  rot.get('head')![0] -= fold * 0.85;
  const [yaw, pitch, roll] = s.head.value as [number, number, number];
  for (const [bone, share, twist] of NECK_SHARE) {
    const r = rot.get(bone)!;
    r[0] -= pitch * share;
    r[1] += yaw * share;
    r[2] += roll * twist;
  }
  rot.get('maskL')![2] -= split;
  rot.get('maskL')![1] -= split * 0.4;
  rot.get('maskR')![2] += split;
  rot.get('maskR')![1] += split * 0.4;
  rig.fingers.forEach((joints, i) => {
    const curl = s.fingers.value[i] ?? 0;
    joints.forEach((j, k) => (rot.get(j.name as BoneName)![0] -= curl * CURL[k]!));
  });
  for (const [name, [x, y, z]] of rot) rig.bones[name].quaternion.setFromEuler(euler.set(x, y, z));
  for (const p of rig.eyePivots) p.rotation.set(-s.eyes[1], s.eyes[0], 0, 'YXZ');

  // Keep his feet on the ground: drop the hips by however far bent knees lifted the ankles.
  const hips = rig.bones.hips;
  hips.position.y = hipsRestY(rig);
  rig.root.updateMatrixWorld(true);
  const local = new Vector3();
  const lowest = Math.min(
    ...(['footL', 'footR'] as const).map(
      (n) => rig.root.worldToLocal(rig.bones[n].getWorldPosition(local)).y,
    ),
  );
  hips.position.y -= lowest - restAnkle;
  rig.root.updateMatrixWorld(true);
}

const hipsRest = new WeakMap<HollowmanRig, number>();
function hipsRestY(rig: HollowmanRig): number {
  let y = hipsRest.get(rig);
  if (y === undefined) {
    y = rig.bones.hips.position.y;
    hipsRest.set(rig, y);
  }
  return y;
}

function blendPose(a: BodyPose, b: BodyPose, t: number): BodyPose {
  const out: BodyPose = {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as BoneName[]);
  for (const k of keys) {
    const x = a[k] ?? [0, 0, 0];
    const y = b[k] ?? [0, 0, 0];
    out[k] = [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
  }
  return out;
}

/**
 * Drives the rig from the stop-motion rules (`@fch/sim`) and a `stop-motion` content definition.
 * With `follow`, it also owns his position and facing (he jerks toward `goal`). Without it,
 * someone else places `root` (the #132 demo director, the #137 clip); a jump in his position
 * then counts as a travel jerk, so the body still snaps with it.
 */
export class HollowmanPuppet {
  readonly state: StalkerState;
  follow = true;
  goal: { x: number; z: number } | null = null;
  /** Seconds since the last travel jerk (drives the split in his mask). */
  sinceSnap = Infinity;
  /** The body pose he is in (or snapping to). */
  pose: BodyPose = BODY_POSES[0]!;
  private from: BodyPose = BODY_POSES[0]!;
  private poseT = 1;
  private poseIndex = 0;
  private readonly poseRng: Rng;
  private readonly head = new Vector3();
  private readonly last = new Vector3(NaN, NaN, NaN);
  /** Ankle height at rest: posing lowers the hips so the feet stay on the ground. */
  readonly restAnkle: number;

  readonly rig: HollowmanRig;
  readonly motion: StopMotionConfig;
  private readonly ground: (x: number, z: number) => number;

  constructor(
    rig: HollowmanRig,
    motion: StopMotionConfig,
    seed: string,
    at: { x: number; z: number; yaw: number },
    ground: (x: number, z: number) => number,
  ) {
    this.rig = rig;
    this.motion = motion;
    this.ground = ground;
    this.poseRng = createRng(`${seed}/body`);
    this.state = createStalker(seed, at, rig.fingers.length, motion);
    rig.root.updateMatrixWorld(true);
    const p = new Vector3();
    this.restAnkle = rig.root.worldToLocal(rig.bones.footL.getWorldPosition(p)).y;
    this.place(at.x, at.z, at.yaw);
    poseHollowman(rig, this.state, this.pose, SPLIT.rest, this.restAnkle);
  }

  /** Put him somewhere at once (a cut), holding still. */
  place(x: number, z: number, yaw: number): void {
    const t = this.state.travel;
    t.value = [x, z, yaw];
    t.from = [x, z, yaw];
    t.to = [x, z, yaw];
    t.snapT = -1;
    this.applyRoot();
    this.last.copy(this.rig.root.position);
  }

  private applyRoot(): void {
    const [x, z, yaw] = this.state.travel.value as [number, number, number];
    this.rig.root.position.set(x, this.ground(x, z), z);
    this.rig.root.rotation.set(0, yaw, 0);
  }

  /** The whole body snaps to its next pose, over the same frames as the travel jerk. */
  private snap(distance: number): void {
    this.sinceSnap = 0;
    this.from = blendPose(this.from, this.pose, snapEase(this.poseT));
    if (distance < LOOM_DISTANCE) {
      this.pose = LOOM_POSE;
    } else {
      let next = this.poseRng.int(0, BODY_POSES.length - 2);
      if (next >= this.poseIndex) next++;
      this.poseIndex = next;
      this.pose = BODY_POSES[next]!;
    }
    this.poseT = 0;
  }

  /** Step one tick. `players` are the points players look from. */
  update(dt: number, players: readonly Point3[]): StalkerStep {
    const root = this.rig.root;
    if (!this.follow) {
      this.state.travel.value = [root.position.x, root.position.z, root.rotation.y];
      this.state.travel.snapT = -1;
    }
    root.updateMatrixWorld(true);
    this.rig.headAim.getWorldPosition(this.head);
    const step = stepStalker(this.state, this.motion, {
      dt,
      goal: this.follow ? this.goal : null,
      headPosition: this.head,
      players,
    });
    if (this.follow) this.applyRoot();
    const moved = Number.isFinite(this.last.x) && root.position.distanceTo(this.last) >= MOVED;
    this.last.copy(root.position);
    this.sinceSnap += dt;
    const snapTime = Math.max(this.motion.travel.snapSeconds, 1e-3);
    // A placed jerk spans a few frames of movement; only its first frame starts the snap.
    const snapped = this.follow ? step.snapped : moved && this.sinceSnap > snapTime + 1e-3;
    const target = this.state.tracked >= 0 ? players[this.state.tracked]! : null;
    const d = target
      ? Math.hypot(target.x - root.position.x, target.z - root.position.z)
      : Infinity;
    if (snapped) this.snap(d);
    // A jerk that lands him close enough (seen on its later frames) still ends in the loom.
    else if (this.poseT < 1 && d < LOOM_DISTANCE) this.pose = LOOM_POSE;
    this.poseT = Math.min(1, this.poseT + dt / snapTime);
    const body = blendPose(this.from, this.pose, snapEase(this.poseT));
    if (this.poseT >= 1) this.from = this.pose;
    // The split in the mask snaps open with the jerk, holds, then snaps back.
    const split = this.sinceSnap < SPLIT.holdSeconds ? SPLIT.open : SPLIT.rest;
    poseHollowman(this.rig, this.state, body, split, this.restAnkle);
    return { snapped };
  }
}
