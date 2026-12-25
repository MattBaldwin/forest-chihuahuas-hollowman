/** The skeleton in motion: quaternions, two-bone legs, and a pose solved to local rotations. */
import type { Vec3 } from './field';
import { JAW_OPEN, SKELETON, joint, EYE } from './sculpt';

export type Quat = readonly [number, number, number, number];
export const IDENTITY: Quat = [0, 0, 0, 1];
export const mul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const inv = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
export const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [
  a[0] + b[0] * k,
  a[1] + b[1] * k,
  a[2] + b[2] * k,
];
export const turn = (q: Quat, v: Vec3): Vec3 => {
  const t = mul(mul(q, [v[0], v[1], v[2], 0]), inv(q));
  return [t[0], t[1], t[2]];
};
export const about = (axis: Vec3, angle: number): Quat => {
  const l = Math.hypot(...axis) || 1;
  const s = Math.sin(angle / 2) / l;
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
};
/** Yaw, then pitch (nose down positive), then roll. */
export const euler = (pitch = 0, yaw = 0, roll = 0): Quat =>
  mul(mul(about([0, 1, 0], yaw), about([1, 0, 0], pitch)), about([0, 0, 1], roll));
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function fromTo(a: Vec3, b: Vec3): Quat {
  const c = cross(a, b);
  const w = Math.hypot(...a) * Math.hypot(...b) + dot(a, b);
  const l = Math.hypot(...c, w) || 1;
  return [c[0] / l, c[1] / l, c[2] / l, w / l];
}

export type Foot = 'FL' | 'FR' | 'HL' | 'HR';
export const FEET: readonly Foot[] = ['FL', 'FR', 'HL', 'HR'];
/** Where each foot stands in the bind pose (the ball of the paw, on the ground). */
export const STAND: Readonly<Record<Foot, Vec3>> = {
  FL: [0.031, 0, 0.088],
  FR: [-0.031, 0, 0.088],
  HL: [0.033, 0, -0.09],
  HR: [-0.033, 0, -0.09],
};

/** Everything a frame of animation says. Angles in radians, distances in metres. */
export interface Pose {
  /** The whole body: used to fall over. */
  root?: { at?: Vec3; turn?: Quat };
  hips?: { at?: Vec3; pitch?: number; yaw?: number; roll?: number };
  spine?: Turn;
  chest?: Turn;
  neck?: Turn;
  head?: Turn;
  /** 0 shut, 1 as wide as it is sculpted. */
  jaw?: number;
  /** 0 the everyday glare, 1 shut. */
  lids?: number;
  /** Ears: `back` lays them back, `out` spreads them. */
  ears?: { back?: number; out?: number };
  earL?: number;
  tail?: { up?: number; yaw?: number; curl?: number };
  /** Feet, as offsets from where they stand; `curl` folds the paw back. */
  feet?: Partial<Record<Foot, { at: Vec3; curl?: number }>>;
}
interface Turn {
  pitch?: number;
  yaw?: number;
  roll?: number;
}
const q = (t?: Turn) => euler(t?.pitch, t?.yaw, t?.roll);

export interface Frame {
  rotations: Map<string, Quat>;
  root: Vec3;
  hips: Vec3;
}

/** Solve a pose into every bone's local rotation. */
export function solve(pose: Pose): Frame {
  const local = new Map<string, Quat>(SKELETON.map((b) => [b.name, IDENTITY]));
  const hipsAt = add(joint('Hips'), pose.hips?.at ?? [0, 0, 0]);
  local.set('Root', pose.root?.turn ?? IDENTITY);
  local.set('Hips', q(pose.hips));
  for (const [name, t] of [
    ['Spine', pose.spine],
    ['Chest', pose.chest],
    ['Neck', pose.neck],
    ['Head', pose.head],
  ] as const)
    local.set(name, q(t));
  local.set('Jaw', euler(-JAW_OPEN * (1 - (pose.jaw ?? 0)) * 0.98));
  const tail = pose.tail ?? {};
  local.set('Tail1', euler(tail.up ?? 0, tail.yaw ?? 0));
  for (const n of ['Tail2', 'Tail3', 'Tail4'])
    local.set(n, euler(tail.curl ?? 0, (tail.yaw ?? 0) * 0.7));
  for (const [tag, s] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    const back = (pose.ears?.back ?? 0) + (tag === 'L' ? (pose.earL ?? 0) : 0);
    const out = pose.ears?.out ?? 0;
    local.set(`Ear.${tag}`, euler(-back, s * back * 0.7, -s * (out + back * 0.25)));
    local.set(`EarTip.${tag}`, euler(-back * 0.35, 0, -s * out * 0.3));
    const axis: Vec3 = [EYE.look[2], 0, -s * EYE.look[0]];
    local.set(`Lid.${tag}`, about(axis, LID_SHUT * (pose.lids ?? 0)));
  }
  // The trunk's place, in the root's space, for the legs to hang from.
  const rot = new Map<string, Quat>();
  const at = new Map<string, Vec3>();
  const place = (name: string) => {
    const b = SKELETON.find((k) => k.name === name)!;
    if (!b.parent || b.parent === 'Root') {
      rot.set(name, local.get(name)!);
      at.set(name, name === 'Hips' ? hipsAt : b.at);
      return;
    }
    const pr = rot.get(b.parent)!;
    rot.set(name, mul(pr, local.get(name)!));
    at.set(name, add(at.get(b.parent)!, turn(pr, add(b.at, joint(b.parent), -1))));
  };
  for (const n of ['Hips', 'Spine', 'Chest']) place(n);
  for (const foot of FEET) {
    const front = foot[0] === 'F';
    const tag = foot[1]!;
    const goal = pose.feet?.[foot] ?? { at: [0, 0, 0] as Vec3 };
    const [up, low, end] = (front ? ['UpperArm', 'Forearm', 'Paw'] : ['Thigh', 'Shin', 'Hock']).map(
      (n) => `${n}.${tag}`,
    ) as [string, string, string];
    if (front) {
      // The shoulder blade swings with the leg.
      local.set(`Shoulder.${tag}`, euler(Math.max(-0.4, Math.min(0.4, -3.2 * goal.at[2]))));
      place(`Shoulder.${tag}`);
    }
    const parent = SKELETON.find((b) => b.name === up)!.parent!;
    const paw = euler(goal.curl ?? 0);
    const ball = add(STAND[foot], goal.at);
    const wrist = add(ball, turn(paw, add(joint(end), STAND[foot], -1)));
    const pr = rot.get(parent)!;
    const a = add(at.get(parent)!, turn(pr, add(joint(up), joint(parent), -1)));
    const t = turn(inv(pr), add(wrist, a, -1));
    const [d1, d2] = [add(joint(low), joint(up), -1), add(joint(end), joint(low), -1)];
    const [l1, l2] = [Math.hypot(...d1), Math.hypot(...d2)];
    const reach = Math.min(Math.hypot(...t), (l1 + l2) * 0.995);
    const angle = Math.acos(
      Math.max(-1, Math.min(1, (reach * reach - l1 * l1 - l2 * l2) / (2 * l1 * l2))),
    );
    const bind = Math.acos(dot(d1, d2) / (l1 * l2));
    const bend = about(cross(d1, d2), angle - bind);
    local.set(up, fromTo(add(d1, turn(bend, d2)), t));
    local.set(low, bend);
    place(up);
    place(low);
    local.set(end, mul(inv(rot.get(low)!), paw));
  }
  return { rotations: local, root: pose.root?.at ?? [0, 0, 0], hips: hipsAt };
}
/** How far an upper lid turns to shut the eye. */
export const LID_SHUT = 1.55;
