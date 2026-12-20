/**
 * The Hollowman stand-in, rigged for stop-motion (#137, art direction → Cast). About 2.8 m tall
 * even in his predatory stoop: over-long legs, arms that hang past his knees and fingers longer
 * than a hand. His head is pushed forward of his hunched shoulders and is never upright. His
 * chest is a dark hollow of dead leaves and roots with no light of its own. His small cold eyes
 * are his only light; a fainter second pair sits deeper in the split of his face and shows only
 * up close.
 *
 * The rig is plain joint groups, so `HollowmanPuppet` can pose the head, eyes and fingers from
 * the stop-motion rules in `@fch/sim`. A final model replaces it in the art issues; it should keep
 * the same joints.
 */
import {
  createStalker,
  stepStalker,
  type Point3,
  type StalkerState,
  type StalkerStep,
  type StopMotionConfig,
} from '@fch/sim';
import { createRng } from '@fch/shared';
import {
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { mergeStatic } from '../engine/look/merge-static';
import { PALETTE } from '../engine/palette';
import { glow } from './stand-ins';

/** Proportions (metres, radians): agent's choice within the issue's 2.6–3 m. */
export const HOLLOWMAN_BUILD = {
  thigh: 0.96,
  shin: 0.96,
  /** Spine length and its forward lean from vertical: the predatory stoop. */
  spine: 1.0,
  stoop: 0.72,
  /** The neck juts further forward still, pushing the head out ahead of the shoulders. */
  neck: 0.4,
  neckLean: 0.85,
  upperArm: 0.86,
  forearm: 0.84,
  /** Finger segment lengths, knuckle to tip: 0.44 m fingers. */
  finger: [0.17, 0.15, 0.12],
  fingersPerHand: 4,
} as const;

export interface HollowmanRig {
  readonly root: Group;
  /** The eyes: HDR, bright enough to bloom. His only light. */
  readonly eyes: MeshBasicMaterial;
  /** The faint second pair deeper in the face; `opacity` fades them in only up close. */
  readonly deepEyes: MeshBasicMaterial;
  /** Rotated by head tracking (yaw, pitch, roll relative to the body's facing). */
  readonly headAim: Group;
  /** Rotated by eye tracking. */
  readonly eyePivots: readonly Group[];
  /** Per finger, its joints from knuckle to tip. */
  readonly fingers: readonly (readonly Group[])[];
}

/** A limb segment: a joint group with its mesh along local -y (hanging) or +y (rising). */
function bone(len: number, r0: number, r1: number, mat: Material, up = false): Group {
  const joint = new Group();
  const mesh = new Mesh(new CylinderGeometry(up ? r1 : r0, up ? r0 : r1, len, 6), mat);
  mesh.position.y = up ? len / 2 : -len / 2;
  joint.add(mesh);
  return joint;
}

/** Attach `child` at the far end of `parent` (a `bone`). */
function tip(parent: Group, len: number, child: Object3D, up = false): Object3D {
  child.position.y = up ? len : -len;
  parent.add(child);
  return child;
}

export function createHollowman(): HollowmanRig {
  const B = HOLLOWMAN_BUILD;
  const root = new Group();
  root.name = 'hollowman';
  // Dark, but not pure black: a flashlight finds bark texture; the fire and moon barely do.
  const body = new MeshStandardMaterial({ color: '#090807', roughness: 1 });
  const bark = new MeshStandardMaterial({ color: '#1f1a14', roughness: 1 });

  // Legs: knees pushed forward, shins raked back, long splayed feet.
  const thighLean = -0.22;
  const shinBend = 0.42;
  const hipY = B.thigh * Math.cos(thighLean) + B.shin * Math.cos(thighLean + shinBend) + 0.03;
  const pelvis = new Group();
  pelvis.position.y = hipY;
  root.add(pelvis);
  for (const s of [-1, 1]) {
    const thigh = bone(B.thigh, 0.055, 0.04, body);
    thigh.position.x = s * 0.13;
    thigh.rotation.set(thighLean, 0, s * 0.05);
    pelvis.add(thigh);
    const shin = bone(B.shin, 0.04, 0.026, body);
    shin.rotation.x = shinBend;
    tip(thigh, B.thigh, shin);
    const foot = bone(0.34, 0.03, 0.012, body);
    foot.rotation.x = -Math.PI / 2 - (thighLean + shinBend);
    tip(shin, B.shin, foot);
  }

  // Spine: leaning forward into the stoop.
  const spine = bone(B.spine, 0.11, 0.2, body, true);
  spine.rotation.x = B.stoop;
  (spine.children[0] as Mesh).scale.z = 0.7;
  pelvis.add(spine);

  // The open chest: a dark hollow (pure black, no light of its own) ringed by dead leaves,
  // with roots threaded through it.
  const chest = new Group();
  chest.position.set(0, B.spine * 0.62, 0.12);
  const hollow = new Mesh(new SphereGeometry(0.1, 12, 8), new MeshBasicMaterial({ color: '#000' }));
  hollow.scale.set(1, 1.5, 0.45);
  chest.add(hollow);
  const leaf = new MeshStandardMaterial({ color: '#2a2216', roughness: 1, side: DoubleSide });
  const rootBark = new MeshStandardMaterial({ color: '#16120d', roughness: 1 });
  const rng = createRng('hollow-leaves');
  for (let i = 0; i < 24; i++) {
    const l = new Mesh(new PlaneGeometry(0.06, 0.035), leaf);
    const a = rng.float(0, Math.PI * 2);
    const r = rng.float(0.09, 0.14);
    l.position.set(Math.cos(a) * r, Math.sin(a) * r * 1.45, 0.01 + rng.float(-0.02, 0.03));
    l.rotation.set(rng.float(0, 3), rng.float(0, 3), rng.float(0, 3));
    chest.add(l);
  }
  for (let i = 0; i < 6; i++) {
    const r = new Mesh(new CylinderGeometry(0.004, 0.009, rng.float(0.18, 0.32), 4), rootBark);
    r.position.set(rng.float(-0.07, 0.07), rng.float(-0.12, 0.12), 0.02);
    r.rotation.set(rng.float(-0.4, 0.4), 0, rng.float(-1.2, 1.2));
    chest.add(r);
  }
  spine.add(chest);

  const shoulders = new Group();
  tip(spine, B.spine, shoulders, true);
  // Bony shoulder blades hunched up around the neck.
  for (const s of [-1, 1]) {
    const blade = new Mesh(new CylinderGeometry(0.012, 0.07, 0.34, 5), body);
    blade.position.set(s * 0.19, 0.1, -0.05);
    blade.rotation.set(-B.stoop * 0.6, 0, -s * 0.38);
    shoulders.add(blade);
  }

  // Neck and head, pushed forward. The head pivot cancels the lean so tracking angles are
  // relative to the body's facing.
  const neck = bone(B.neck, 0.045, 0.032, body, true);
  neck.rotation.x = B.neckLean;
  neck.position.set(0, -0.02, 0.02);
  shoulders.add(neck);
  const headPivot = new Group();
  headPivot.rotation.x = -(B.stoop + B.neckLean);
  tip(neck, B.neck, headPivot, true);
  const headAim = new Group();
  headPivot.add(headAim);
  const head = new Group();
  head.position.set(0, 0.1, 0.04);
  headAim.add(head);
  const headGeo = new SphereGeometry(0.13, 10, 8);
  for (const s of [-1, 1]) {
    // Split-bark mask: two long halves, touching at the brow and parting toward the jaw.
    const half = new Mesh(headGeo, bark);
    half.scale.set(0.46, 1.6, 0.92);
    half.position.set(s * 0.05, 0, 0);
    half.rotation.z = s * 0.1;
    head.add(half);
  }
  const eyes = new MeshBasicMaterial({ color: glow(PALETTE.hollowEyes, 4) });
  const eyePivots: Group[] = [];
  for (const s of [-1, 1]) {
    // Each eye sits on a short stalk from a pivot inside the socket, so turning the pivot moves
    // the point of light: the eyes visibly follow a player.
    const pivot = new Group();
    pivot.position.set(s * 0.045, 0.05, 0.065);
    const e = new Mesh(new SphereGeometry(0.012, 8, 6), eyes);
    e.position.z = 0.05;
    pivot.add(e);
    head.add(pivot);
    eyePivots.push(pivot);
  }
  const deepEyes = new MeshBasicMaterial({
    color: glow(PALETTE.hollowEyes, 1.6),
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  for (const s of [-1, 1]) {
    const e = new Mesh(new SphereGeometry(0.006, 6, 4), deepEyes);
    e.position.set(s * 0.014, -0.08, 0.075);
    e.castShadow = false;
    head.add(e);
  }

  // Arms hang forward of the stooped body, past the knees.
  const fingers: Group[][] = [];
  for (const s of [-1, 1]) {
    const upper = bone(B.upperArm, 0.045, 0.026, body);
    upper.position.set(s * 0.27, -0.03, 0);
    upper.rotation.set(-B.stoop - 0.25, 0, s * 0.24);
    shoulders.add(upper);
    const fore = bone(B.forearm, 0.03, 0.02, body);
    fore.rotation.set(-0.55, 0, -s * 0.12);
    tip(upper, B.upperArm, fore);
    const hand = bone(0.1, 0.03, 0.024, body);
    hand.rotation.x = 0.25;
    tip(fore, B.forearm, hand);
    for (let f = 0; f < B.fingersPerHand; f++) {
      const spread = (f - (B.fingersPerHand - 1) / 2) * 0.022;
      const joints: Group[] = [];
      let parent: Group = hand;
      let parentLen = 0.1;
      B.finger.forEach((len, k) => {
        const seg = bone(len, 0.009 - k * 0.002, 0.007 - k * 0.002, body);
        if (k === 0) {
          seg.position.x = spread;
          seg.rotation.z = spread * 2.5;
        }
        tip(parent, parentLen, seg);
        joints.push(seg);
        parent = seg;
        parentLen = len;
      });
      fingers.push(joints);
    }
  }

  // The chest decoration never moves relative to the spine: merge it to save draw calls.
  const merged = mergeStatic(chest);
  spine.remove(chest);
  merged.position.copy(chest.position);
  spine.add(merged);

  root.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  return { root, eyes, deepEyes, headAim, eyePivots, fingers };
}

/** How far each finger joint curls at full flex (radians), knuckle to tip. */
const CURL = [0.55, 0.75, 0.85];
/** The deep eyes fade in between these camera distances (metres). */
export const DEEP_EYES_NEAR = 2.2;
export const DEEP_EYES_FAR = 4;

/** Apply a stalker's head, eye and finger state to the rig. */
export function poseHollowman(rig: HollowmanRig, s: StalkerState): void {
  const [yaw, pitch, roll] = s.head.value as [number, number, number];
  rig.headAim.rotation.set(-pitch, yaw, roll, 'YXZ');
  for (const p of rig.eyePivots) p.rotation.set(-s.eyes[1], s.eyes[0], 0, 'YXZ');
  rig.fingers.forEach((joints, i) => {
    const curl = s.fingers.value[i] ?? 0;
    joints.forEach((j, k) => (j.rotation.x = -curl * CURL[k]!));
  });
}

/**
 * Drives the rig from the stop-motion rules (`@fch/sim`) and a `stop-motion` content definition.
 * With `follow`, it also owns his position and facing (he jerks toward `goal`). Without it,
 * someone else places `root` (the #132 demo director) and only the head, eyes and fingers move.
 */
export class HollowmanPuppet {
  readonly state: StalkerState;
  follow = true;
  goal: { x: number; z: number } | null = null;
  private readonly head = new Vector3();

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
    this.state = createStalker(seed, at, rig.fingers.length, motion);
    this.place(at.x, at.z, at.yaw);
  }

  /** Put him somewhere at once (a cut), holding still. */
  place(x: number, z: number, yaw: number): void {
    const t = this.state.travel;
    t.value = [x, z, yaw];
    t.from = [x, z, yaw];
    t.to = [x, z, yaw];
    t.snapT = -1;
    this.applyRoot();
  }

  private applyRoot(): void {
    const [x, z, yaw] = this.state.travel.value as [number, number, number];
    this.rig.root.position.set(x, this.ground(x, z), z);
    this.rig.root.rotation.set(0, yaw, 0);
  }

  /** Step one tick. `players` are the points players look from; `camera` fades the deep eyes. */
  update(dt: number, players: readonly Point3[], camera: Point3): StalkerStep {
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
    poseHollowman(this.rig, this.state);
    const d = Math.hypot(camera.x - this.head.x, camera.y - this.head.y, camera.z - this.head.z);
    const k = (DEEP_EYES_FAR - d) / (DEEP_EYES_FAR - DEEP_EYES_NEAR);
    this.rig.deepEyes.opacity = Math.min(1, Math.max(0, k)) * 0.9;
    this.rig.deepEyes.visible = this.rig.deepEyes.opacity > 0;
    return step;
  }
}
