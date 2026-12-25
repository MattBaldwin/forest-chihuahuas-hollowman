/**
 * Ears and tail arrive a beat late. Each loose bone's tip is a weight on a damped spring, pulled
 * toward where the clip puts it, in the animal's own space; the bone then points at the weight.
 * It runs on top of whatever is playing, so every start, stop and hit carries through.
 */
import { Quaternion, Vector3, type Object3D } from 'three';

export interface LooseBone {
  bone: string;
  /** Its tip, in its own space (metres). */
  tip: readonly [number, number, number];
  /** Swings per second, and how quickly they die down (1 stops dead). */
  rate: number;
  damping: number;
}
/** Agent's choice: ears are stiff and quick, the tail is a whip. */
export const LOOSE_BONES: readonly LooseBone[] = [
  ...(['L', 'R'] as const).flatMap((tag): LooseBone[] => {
    const s = tag === 'L' ? 1 : -1;
    return [
      { bone: `Ear${tag}`, tip: [s * 0.022, 0.044, -0.004], rate: 6.5, damping: 0.42 },
      { bone: `EarTip${tag}`, tip: [s * 0.03, 0.047, -0.008], rate: 5, damping: 0.36 },
    ];
  }),
  { bone: 'Tail1', tip: [0, 0.029, -0.027], rate: 6, damping: 0.5 },
  { bone: 'Tail2', tip: [0, 0.036, -0.01], rate: 5, damping: 0.42 },
  { bone: 'Tail3', tip: [0, 0.032, 0.011], rate: 4.2, damping: 0.38 },
  { bone: 'Tail4', tip: [0, 0.025, 0.024], rate: 3.6, damping: 0.34 },
];
/** The furthest a tip may trail, as a share of its bone's length. */
export const MAX_TRAIL = 0.65;
const STEP = 1 / 120;
/** Seconds to fade in or out. */
const FADE = 0.3;

interface Spring {
  node: Object3D;
  tip: Vector3;
  length: number;
  omega: number;
  damping: number;
  /** The clip's own rotation, put back before the mixer runs (it skips unchanged tracks). */
  rest: Quaternion;
  at: Vector3;
  velocity: Vector3;
}

const base = new Vector3();
const goal = new Vector3();
const from = new Vector3();
const to = new Vector3();
const parentQ = new Quaternion();
const rootQ = new Quaternion();
const swing = new Quaternion();
const still = new Quaternion();

export class FollowThrough {
  private readonly springs: Spring[] = [];
  private started = false;
  /** How much of the swing shows (0..1): it fades out with distance, so it never snaps. */
  private shown = 1;

  private readonly root: Object3D;

  constructor(root: Object3D, bones: readonly LooseBone[] = LOOSE_BONES) {
    this.root = root;
    for (const b of bones) {
      const node = root.getObjectByName(b.bone);
      if (!node) throw new Error(`FollowThrough: no bone "${b.bone}"`);
      const tip = new Vector3(...b.tip);
      this.springs.push({
        node,
        tip,
        length: tip.length(),
        omega: b.rate * Math.PI * 2,
        damping: b.damping,
        rest: node.quaternion.clone(),
        at: new Vector3(),
        velocity: new Vector3(),
      });
    }
  }

  /** Before the mixer: hand the bones back as the clips left them. */
  release(): void {
    if (this.started) for (const s of this.springs) s.node.quaternion.copy(s.rest);
  }

  /** After the mixer: trail behind the pose it set. Turned off, it fades and then costs nothing. */
  apply(dt: number, on = true): void {
    this.shown = Math.min(1, Math.max(0, this.shown + (on ? dt : -dt) / FADE));
    if (this.shown === 0) {
      this.started = false;
      return;
    }
    this.root.updateWorldMatrix(true, true);
    this.root.getWorldQuaternion(rootQ).invert();
    for (const s of this.springs) {
      s.rest.copy(s.node.quaternion);
      // Parents were turned a moment ago, so the chain is read root to tip.
      s.node.updateWorldMatrix(false, false);
      this.root.worldToLocal(base.setFromMatrixPosition(s.node.matrixWorld));
      this.root.worldToLocal(goal.copy(s.tip).applyMatrix4(s.node.matrixWorld));
      if (!this.started) {
        s.at.copy(goal);
        s.velocity.set(0, 0, 0);
        continue;
      }
      for (let left = Math.min(dt, 0.1); left > 1e-6; left -= STEP) {
        const h = Math.min(left, STEP);
        s.velocity.addScaledVector(from.copy(goal).sub(s.at), s.omega * s.omega * h);
        s.velocity.multiplyScalar(Math.exp(-2 * s.damping * s.omega * h));
        s.at.addScaledVector(s.velocity, h);
      }
      const reach = s.length * MAX_TRAIL;
      from.copy(s.at).sub(goal);
      if (from.length() > reach) s.at.copy(goal).addScaledVector(from.normalize(), reach);
      from.copy(goal).sub(base).normalize();
      to.copy(s.at).sub(base).normalize();
      swing.setFromUnitVectors(from, to);
      if (this.shown < 1) swing.slerp(still, 1 - this.shown);
      // The swing is in the root's space: carry it into the parent's.
      s.node.parent!.getWorldQuaternion(parentQ).premultiply(rootQ);
      s.node.quaternion.premultiply(parentQ).premultiply(swing).premultiply(parentQ.invert());
      s.node.updateWorldMatrix(false, true);
    }
    this.started = true;
  }
}
