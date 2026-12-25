/**
 * What a struck body's legs do (#310). The sim pushes the body back; without this its feet would
 * slide along with it, and it would tip like a plank. Here the feet stay where they stood, then
 * step to where the body now is, one after the other, the one it falls towards first. The hips
 * turn with the blow and sink, so the knees give. A heavy blow makes it stagger: wider steps,
 * lower hips, and two more steps to stand again.
 *
 * It plays over whatever poses the body, on its skeleton alone, and allocates nothing.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import { aimBone, setWorldRotation, solveTwoBone } from './ik';

type Leg = readonly [thigh: Object3D, shin: Object3D, foot: Object3D];

/** One step: when the foot is in the air (s), and how far past the body it comes down (m). */
type Step = readonly [from: number, to: number, past: number];
/** The steps of the foot that goes first and of the other: back, and home again. */
const LIGHT: readonly [readonly Step[], readonly Step[]] = [
  [
    [0.05, 0.18, 0.26],
    [0.34, 0.47, 0],
  ],
  [[0.19, 0.33, 0]],
];
/** After a heavy blow the body goes on moving: the feet keep catching up with it. */
const HEAVY: readonly [readonly Step[], readonly Step[]] = [
  [
    [0.02, 0.13, 0.4],
    [0.26, 0.38, 0.34],
    [0.72, 0.88, 0],
  ],
  [
    [0.13, 0.26, 0.38],
    [0.39, 0.53, 0.12],
    [0.9, 1.04, 0],
  ],
];
const LIFT = 0.06;
/** A leg is never stretched past this share of its length. */
const STRAIGHTEST = 0.99;
/** Hips: how far they sink (m) and turn with the blow (rad), light and heavy. */
const DIP = [0.07, 0.16] as const;
const TURN = [0.55, 0.3] as const;
const LIGHT_SECONDS = 0.56;
const HEAVY_SECONDS = 1.1;
/** Already moving on the frame the blow lands (s). */
const FIRST = 0.02;
/** Further than this from where it stood (m), a foot is let go: the body was moved, not pushed. */
const FARTHEST = 1.5;
/** How fast it lets go when the body has something else to do (1/s). */
const LET_GO = 14;

const hip = new Vector3();
const knee = new Vector3();
const ankle = new Vector3();
const want = new Vector3();
const ahead = new Vector3();
const pole = new Vector3();
const kneeTo = new Vector3();
const ankleTo = new Vector3();
const q = new Quaternion();
const p = new Quaternion();
const sole = new Quaternion();
const UP = new Vector3(0, 1, 0);

const ease = (u: number): number => {
  const v = Math.min(1, Math.max(0, u));
  return v * v * (3 - 2 * v);
};
/** How far through a step (0..1). */
const through = (t: number, w: Step): number =>
  Math.min(1, Math.max(0, (t - w[0]) / (w[1] - w[0])));
/** A foot is over its new place before it comes down on it. */
const TRAVEL = 0.78;

export class HitStep {
  private readonly hips: Object3D;
  private readonly legs: readonly [Leg, Leg];
  /** Where each foot stood when the blow landed (world). */
  private readonly stood = [new Vector3(), new Vector3()] as const;
  /** The way the blow pushes (world, level, length 1). */
  private readonly push = new Vector3();
  private twist = 0;
  private strength = 0;
  private heavy = 0;
  /** The foot that steps first. */
  private first: 0 | 1 = 0;
  /** The step each foot is on. */
  private readonly step = [0, 0];
  /** Where it is coming down, once it is over the place. */
  private readonly land = [new Vector3(), new Vector3()] as const;
  private readonly over = [false, false];
  private t = Number.POSITIVE_INFINITY;
  private weight = 0;

  constructor(hips: Object3D, legs: readonly [Leg, Leg]) {
    this.hips = hips;
    this.legs = legs;
  }

  get active(): boolean {
    return this.t < (this.heavy ? HEAVY_SECONDS : LIGHT_SECONDS) && this.weight > 0.01;
  }

  /** A blow along (x, z) of `strength` 0..1 lands on the pose now shown; `twist` as in the jolt. */
  hit(x: number, z: number, strength: number, twist: number): void {
    const n = Math.hypot(x, z);
    if (n < 1e-6) return;
    this.push.set(x / n, 0, z / n);
    this.twist = twist;
    this.strength = strength;
    this.heavy = 0;
    this.t = FIRST;
    this.weight = 1;
    this.hips.updateWorldMatrix(true, true);
    for (let i = 0; i < 2; i++) this.legs[i]![2].getWorldPosition(this.stood[i]!);
    const [l, r] = this.stood;
    this.step[0] = 0;
    this.step[1] = 0;
    this.over[0] = false;
    this.over[1] = false;
    this.first = l!.dot(this.push) >= r!.dot(this.push) ? 0 : 1;
  }

  /** The blow just landed was a heavy one: it staggers. */
  stagger(): void {
    if (this.t < LIGHT[0][0]![0] + FIRST) this.heavy = 1;
  }

  /** `free`: it stands, with nothing else for its legs to do. */
  update(dt: number, free: boolean): void {
    if (!this.active) return;
    this.t += dt;
    if (!free) this.weight = Math.max(0, this.weight - LET_GO * dt);
    if (!this.active) return;
    const { t, hips, push, weight, heavy } = this;
    const end = heavy ? HEAVY_SECONDS : LIGHT_SECONDS;
    hips.updateWorldMatrix(true, true);
    // Out fast, back slowly, at rest at both ends.
    const give = ease(t / 0.1) * (1 - ease((t - 0.12) / (end - 0.12))) * this.strength * weight;
    for (let i = 0; i < 2; i++) this.legs[i]![2].getWorldPosition(this.goal(i));

    want.copy(push).multiplyScalar(give * 0.12);
    want.y -= give * DIP[heavy]!;
    this.moveHips(want, this.twist * give * TURN[heavy]!);

    let sink = 0;
    for (let i = 0; i < 2; i++) {
      const order = i === this.first ? 0 : 1;
      const from = this.stood[i]!;
      const to = this.goal(i);
      const steps = (heavy ? HEAVY : LIGHT)[order]!;
      let step = steps[this.step[i]!];
      if (step && t >= step[1]) {
        // Down: it stays here until its next step.
        from.copy(this.over[i] ? this.land[i]! : want.copy(to).addScaledVector(push, step[2]));
        this.over[i] = false;
        step = steps[++this.step[i]!];
      }
      if (step) {
        const out = through(t, step);
        want.copy(to).addScaledVector(push, step[2]);
        // Over its place, it comes straight down, whatever the body does meanwhile.
        if (this.over[i]) want.copy(this.land[i]!);
        else if (out >= TRAVEL) {
          this.over[i] = true;
          this.land[i]!.copy(want);
        }
        const gap = Math.hypot(from.x - to.x, from.z - to.z);
        const hold = gap > FARTHEST ? 0 : 1 - ease(out / TRAVEL);
        want.x += (from.x - want.x) * hold;
        want.z += (from.z - want.z) * hold;
        want.y += LIFT * Math.sin(Math.PI * out);
      } else want.copy(to);
      to.lerp(want, weight);
      sink = Math.max(sink, this.beyond(this.legs[i]!, to));
    }
    // Feet this far apart need the hips lower, or a leg would hang short of the ground.
    if (sink > 0) this.moveHips(want.set(0, -sink, 0), 0);
    for (let i = 0; i < 2; i++) this.reach(this.legs[i]!, this.goal(i));
  }

  /**
   * Move the hips by `by` (world) and turn them by `yaw`. Some skeletons hang the thighs beside
   * the hips rather than from them: those go along.
   */
  private moveHips(by: Vector3, yaw: number): void {
    const { hips, legs } = this;
    hips.getWorldPosition(hip);
    p.setFromAxisAngle(UP, yaw);
    for (let i = 0; i < 2; i++) {
      const thigh = legs[i]![0];
      if (thigh.parent === hips) continue;
      thigh.getWorldPosition(knee).sub(hip).applyQuaternion(p).add(hip).add(by);
      thigh.parent?.worldToLocal(knee);
      thigh.position.copy(knee);
      thigh.updateMatrixWorld(true);
    }
    hip.add(by);
    hips.parent?.worldToLocal(hip);
    hips.position.copy(hip);
    if (yaw !== 0) {
      hips.getWorldQuaternion(q);
      setWorldRotation(hips, q.premultiply(p));
    }
    hips.updateMatrixWorld(true);
  }

  /** How far the hips must come down for a leg to reach `to` (m). */
  private beyond([thigh, shin, foot]: Leg, to: Vector3): number {
    thigh.getWorldPosition(hip);
    shin.getWorldPosition(knee);
    foot.getWorldPosition(ankle);
    const length = (hip.distanceTo(knee) + knee.distanceTo(ankle)) * STRAIGHTEST;
    const flat = Math.hypot(hip.x - to.x, hip.z - to.z);
    return hip.y - to.y - Math.sqrt(Math.max(0, length * length - flat * flat));
  }

  private readonly goals = [new Vector3(), new Vector3()] as const;
  /** Where the animation has a foot (world), before anything is moved. */
  private goal(i: number): Vector3 {
    return this.goals[i]!;
  }

  private reach([thigh, shin, foot]: Leg, to: Vector3): void {
    thigh.getWorldPosition(hip);
    shin.getWorldPosition(knee);
    foot.getWorldPosition(ankle);
    foot.getWorldQuaternion(sole);
    // The knee goes on bending the way it does.
    pole.copy(knee).multiplyScalar(2).sub(hip).sub(ankle);
    // A leg all but straight says little about which way that is: forwards, as the foot points.
    ahead.set(0, 0, 1).applyQuaternion(this.hips.getWorldQuaternion(q)).setY(0);
    pole.addScaledVector(ahead, 0.12);
    solveTwoBone(hip, hip.distanceTo(knee), knee.distanceTo(ankle), to, pole, kneeTo, ankleTo);
    aimBone(thigh, hip, knee, kneeTo);
    shin.getWorldPosition(knee);
    foot.getWorldPosition(ankle);
    aimBone(shin, knee, ankle, ankleTo);
    setWorldRotation(foot, sole);
    foot.updateMatrixWorld(true);
  }
}
