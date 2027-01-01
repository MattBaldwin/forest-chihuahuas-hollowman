/**
 * One who claws at somebody never swings its back to them (#372), and does not whirl back (#326). The
 * wide blow is a captured one, and its follow-through carries hips and shoulders 120° and more round:
 * the attacker stood there with its back to whom it had just struck, and was square to them again six
 * pictures later without having taken a step. Once the blow has landed the body comes back to where
 * its chest is towards them instead, and home no faster than somebody turns on the spot. Its feet stay where they are.
 *
 * On the skeleton, over the pose. Allocates nothing per frame.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import { setWorldRotation } from './ik';
import type { LegRig } from './leg-rig';

/**
 * Until the blow has landed hips and shoulders turn freely as far as this from the way it faces, and
 * in all no further than this more (rad). From there on they give way to the second pair.
 */
const INTO_IT = [(85 * Math.PI) / 180, (22 * Math.PI) / 180] as const;
const AFTER = [(24 * Math.PI) / 180, (16 * Math.PI) / 180] as const;
/** A turn past this the other way round is one that has gone past the back (rad). */
const ROUND = (110 * Math.PI) / 180;
/** It comes home at most so fast (rad/s), and slower the nearer it is (1/s). */
const HOME = (190 * Math.PI) / 180;
const EASES = 12;
/** So near the pose under it (rad), it lets go. */
const THERE = 0.008;

const UP = new Vector3(0, 1, 0);
const left = new Vector3();
const right = new Vector3();
const ahead = new Vector3();
const still = new Vector3();
const leans = new Vector3();
const now = new Vector3();
const turn = new Quaternion();
const soles = [new Quaternion(), new Quaternion()] as const;
const q = new Quaternion();

/** How much of a turn of `angle` (rad) is left, before the blow has landed or after. */
export function capped(angle: number, landed: boolean): number {
  const [free, more] = landed ? AFTER : INTO_IT;
  const a = Math.abs(angle);
  if (a <= free) return angle;
  return Math.sign(angle) * (free + more * (1 - Math.exp(-(a - free) / more)));
}

type Pair = readonly [left: Object3D, right: Object3D];

export class TurnCap {
  private readonly root: Object3D;
  private readonly arms: Pair;
  private readonly thighs: Pair;
  private readonly rig: LegRig;
  /** Its back, from the hips up to where the shoulders branch off. */
  private readonly back: Object3D[] = [];
  /** How far hips [0] and shoulders [1] are drawn turned (rad); [2]: 1 while it has hold of them. */
  private readonly shown = new Float64Array(3);

  constructor(root: Object3D, rig: LegRig, arms: Pair) {
    this.root = root;
    this.arms = arms;
    this.rig = rig;
    this.thighs = [rig.legs[0][0], rig.legs[1][0]];
    const both = new Set<Object3D>();
    for (let b = arms[0].parent; b && b !== rig.hips; b = b.parent) both.add(b);
    for (let b = arms[1].parent; b && b !== rig.hips; b = b.parent)
      if (both.has(b)) this.back.unshift(b);
  }

  get active(): boolean {
    return this.shown[2]! > 0;
  }

  /** It falls: which way the shoulders of a lying body face says nothing. Held on to, one arm of the dead stood up in the air. */
  drop(): void {
    this.shown[2] = 0;
  }

  /** How far a pair of joints is turned from the way it faces (rad; the wide blow takes them below 0). */
  private turned(pair: Pair): number {
    pair[0].getWorldPosition(left);
    pair[1].getWorldPosition(right);
    left.sub(right);
    // (A character looks down its own -z.)
    this.root.getWorldDirection(ahead).negate();
    // (Ahead of the shoulders: square to the line from right to left.)
    const x = -left.z;
    const z = left.x;
    let angle = Math.atan2(z * ahead.x - x * ahead.z, x * ahead.x + z * ahead.z);
    if (angle > ROUND) angle -= 2 * Math.PI;
    return angle;
  }

  /** From the foot of its back to between the shoulders. */
  private lean(out: Vector3): Vector3 {
    this.arms[0].getWorldPosition(out);
    out.add(this.arms[1].getWorldPosition(right)).multiplyScalar(0.5);
    return out.sub(this.back[0]!.getWorldPosition(left)).normalize();
  }

  /** Where hips (0) or shoulders (1), posed at `angle`, are drawn this frame. */
  private next(i: 0 | 1, angle: number, dt: number, out: boolean): number {
    // Out into the blow as the swing has it; only what comes after is held back.
    if (out) return capped(angle, false);
    if (this.shown[2] === 0) return angle;
    const to = capped(angle, true);
    const was = this.shown[i]!;
    const step = (to - was) * (1 - Math.exp(-EASES * dt));
    return was + Math.min(HOME * dt, Math.max(-HOME * dt, step));
  }

  /** `dt`: real seconds (s); `out`: the swing is on its way to whom it strikes. */
  update(dt: number, out: boolean): void {
    const { back, rig, shown } = this;
    if (back.length === 0) return;
    const hips = this.turned(this.thighs);
    const chest = this.turned(this.arms);
    const hipsTo = this.next(0, hips, dt, out);
    const chestTo = this.next(1, chest, dt, out);
    const off = Math.max(Math.abs(hips - hipsTo), Math.abs(chest - chestTo));
    shown[0] = hipsTo;
    shown[1] = chestTo;
    shown[2] = out || off > THERE ? 1 : 0;
    if (off === 0) return;
    this.lean(leans);
    if (hips !== hipsTo) {
      for (let i = 0; i < 2; i++) rig.legs[i]![2].getWorldPosition(rig.goal(i));
      const [l, r] = [rig.legs[0][2], rig.legs[1][2]];
      l.getWorldQuaternion(soles[0]);
      r.getWorldQuaternion(soles[1]);
      rig.moveHips(still, hips - hipsTo);
      for (let i = 0; i < 2; i++) {
        setWorldRotation(rig.legs[i]![2], soles[i]!);
        rig.reach(rig.legs[i]!, rig.goal(i));
      }
    }
    const over = this.turned(this.arms) - chestTo;
    turn.setFromAxisAngle(UP, over / back.length);
    for (let i = 0; i < back.length; i++) {
      const bone = back[i]!;
      bone.getWorldQuaternion(q).premultiply(turn);
      setWorldRotation(bone, q);
      bone.updateMatrixWorld(true);
    }
    // Bent over, it goes on leaning the way the swing has it: turned along, that took its chest 20 cm
    // out of reach of whoever struck back at it.
    turn.setFromUnitVectors(this.lean(now), leans);
    setWorldRotation(back[0]!, back[0]!.getWorldQuaternion(q).premultiply(turn));
    back[0]!.updateMatrixWorld(true);
    // (That turned it a little again: about the line it leans along, which leaves it there.)
    turn.setFromAxisAngle(leans, this.turned(this.arms) - chestTo);
    setWorldRotation(back[0]!, back[0]!.getWorldQuaternion(q).premultiply(turn));
    back[0]!.updateMatrixWorld(true);
  }
}
