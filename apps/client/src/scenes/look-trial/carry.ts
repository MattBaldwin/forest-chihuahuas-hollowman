import { Bone, MathUtils, type Object3D, Quaternion, Vector3 } from 'three';
import { aimBone, setWorldRotation, solveTwoBone } from '../../characters/ik';
import { Spring } from './spring';

const UP = new Vector3(0, 1, 0);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const at = (bone: Object3D, out: Vector3) => out.setFromMatrixPosition(bone.matrixWorld);

/** Where the fist goes to point beside or behind: from between the shoulders (radians, metres). */
const BESIDE = { round: 1.45, out: 0.43, under: 0.33 };
/** And to point left: across the front. */
const FRONT = { round: 0.05, out: 0.4, under: 0.24 };
/** No part of the flashlight comes nearer than this to the line up the middle of the body. */
const GIRTH = 0.3;

/** How soon it is kept that far off, the light just switched on (1/s). */
const CLEARS = 45;
/** And how far it is swung out on its way up (metres). */
const LIFTS = { out: 0.12, ahead: 0.12 };

/** What the arm that holds the flashlight hangs on, and is. */
interface Arm {
  hips: Object3D;
  other: Object3D;
  upper: Object3D;
  fore: Object3D;
  hand: Object3D;
}

/**
 * The light goes where the player looks (the rules light things there), not where the body faces.
 * Too far round for the arm as the game's hold has it, the flashlight is carried clear of the body:
 * out beside it, to point right or behind; across the chest, to point left. From the one to the
 * other it goes round the front.
 *
 * A bone in the hand that moves no skin: the hold brings the hand's matrices up to date last, after
 * it has posed the arm and before it asks where the lens is, and that is when this one has its say.
 */
export class Carry extends Bone {
  private readonly arm: Arm;
  private readonly wide = new Spring(18, 1);
  private readonly front = new Spring(8, 1);
  private left = false;
  /** How far the hand is turned about the light from where the hold has it. */
  private readonly rolled = new Spring(18, 1);
  private raised = 0;
  private apart = 0;
  private due = 0;
  /** Of this frame: which way the body faces, how long it took, how much of all this it takes. */
  private facing = 0;
  private dt = 0;
  private share = 1;
  private fresh = true;

  constructor(arm: Arm) {
    super();
    this.name = 'Carry';
    this.arm = arm;
  }

  /** The heading the light points along, or null with the light off. */
  light: number | null = null;

  /** How far the chest turns after the light, to the left (radians). */
  get turn(): number {
    return MathUtils.lerp(-0.7, 0.7, this.front.at) * this.wide.at * this.raised;
  }
  /** How far the right shoulder comes forward (0 to 1). */
  get reach(): number {
    return this.front.at * this.wide.at * this.raised;
  }

  /** How far the light points to the left already (0 to 1): the arm then no longer swings back. */
  leftward = 0;

  begin(facing: number, dt: number, share: number, fresh: boolean): void {
    Object.assign(this, { facing, dt, share, fresh });
  }

  /** The hold is about to pose the arm: it touches the hand once for each of the three bones. */
  posing(): void {
    this.due = 3;
  }

  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    if (this.due && !--this.due) this.pose();
  }

  private pose(): void {
    const { hips, other, upper, fore, hand } = this.arm;
    const { dt, facing } = this;
    const lamp = hand.getObjectByName('flashlight');
    if (!lamp) return;
    lamp.updateMatrixWorld(true);
    aim.setFromMatrixColumn(lamp.matrixWorld, 1).normalize();
    const goesTo = Math.atan2(aim.x, aim.z);
    const off = wrap(goesTo - facing);
    this.leftward = MathUtils.smoothstep(off, 0, 0.3) * this.raised;
    this.left = off > 0 && off < (this.left ? 2.1 : 1.8);
    // To the left it starts sooner: the arm swings back past the hip, and the light then points into it.
    const wide =
      off > 0 ? MathUtils.smoothstep(off, 0.08, 0.75) : MathUtils.smoothstep(-off, 0.6, 1.2);
    if (this.fresh) {
      this.wide.set(wide);
      this.front.set(this.left ? 1 : 0);
    } else {
      this.wide.to(wide, dt);
      this.front.to(this.left ? 1 : 0, dt);
    }
    // The hold lets the arm down with the light off, as fast as this.
    const lit = (lamp.getObjectByName('flashlight-glow')?.visible ?? true) ? 1 : 0;
    this.raised += (lit - this.raised) * (1 - Math.exp(-9 * dt));
    // (Until it is up, the barrel still points where it hung.)
    this.light = lit && this.raised > 0.5 ? goesTo : null;
    // (Pointing back, nothing may be left of the hold's own: its fist follows the light into the body.)
    const sure = MathUtils.smoothstep(Math.abs(off), 1.2, 2.2);
    const much = MathUtils.clamp(Math.max(this.wide.at, sure), 0, 1) * this.share * this.raised;
    // Switched on, the barrel swings up faster than the arm: out of its way with the fist first.
    const turns = MathUtils.smoothstep(Math.abs(off), 0.1, 0.4);
    this.apart += (lit * turns - this.apart) * (1 - Math.exp(-CLEARS * dt));
    const clear = Math.max(much, this.apart * this.share);
    if (clear < 1e-3) return;

    ahead.set(Math.sin(facing), 0, Math.cos(facing));
    right.set(-ahead.z, 0, ahead.x);
    at(upper, shoulder);
    at(fore, elbow);
    at(hand, wrist);
    middle.copy(shoulder).add(at(other, goal)).multiplyScalar(0.5);
    // Bent low, the knees are where the ribs were: higher up then.
    const upright = MathUtils.smoothstep(middle.y - at(hips, low).y, 0.1, 0.45);
    const mix = (key: keyof typeof FRONT) => MathUtils.lerp(BESIDE[key], FRONT[key], this.front.at);
    goal.copy(middle).addScaledVector(ahead, Math.cos(mix('round')) * mix('out'));
    goal
      .addScaledVector(right, Math.sin(mix('round')) * mix('out'))
      .addScaledVector(UP, -mix('under') * upright);
    goal.lerpVectors(wrist, goal, much);
    const lifts = lit * clear * Math.sin(Math.PI * Math.sqrt(this.raised));
    goal.addScaledVector(right, LIFTS.out * lifts).addScaledVector(ahead, LIFTS.ahead * lifts);
    // Wherever the two are on their way, neither end of it dips into the body.
    at(hips, low);
    const k = MathUtils.clamp((goal.y - low.y) / Math.max(0.1, middle.y - low.y), 0, 1);
    middle.lerpVectors(low, middle, k).setY(goal.y);
    for (const along of [0.24, 0.1]) {
      away.copy(goal).addScaledVector(aim, along).sub(middle).setY(0);
      const short = GIRTH - away.length();
      if (short > 0)
        goal.addScaledVector(away.copy(goal).sub(middle).setY(0).normalize(), short * clear);
    }

    // The elbow goes out and down, on the far side of where the light goes.
    pole.copy(elbow).addScaledVector(shoulder, -0.5).addScaledVector(wrist, -0.5).normalize();
    away
      .copy(right)
      .addScaledVector(UP, MathUtils.lerp(-1.6, -0.9, this.front.at))
      .addScaledVector(aim, -0.25)
      .normalize();
    pole.lerp(away, much);
    solveTwoBone(
      shoulder,
      shoulder.distanceTo(elbow),
      elbow.distanceTo(wrist),
      goal,
      pole,
      elbowTo,
      wristTo,
    );
    hand.getWorldQuaternion(held);
    before.copy(wrist).sub(elbow);
    aimBone(upper, shoulder, elbow, elbowTo);
    upper.updateMatrixWorld(true);
    at(fore, elbow);
    at(hand, wrist);
    aimBone(fore, elbow, wrist, wristTo);
    fore.updateMatrixWorld(true);
    // The hand still points the light; about it, it goes round with the forearm.
    before.addScaledVector(aim, -before.dot(aim));
    away.copy(wristTo).sub(elbowTo);
    away.addScaledVector(aim, -away.dot(aim));
    const bent = MathUtils.smoothstep(away.length(), 0.03, 0.1);
    const round = Math.atan2(low.crossVectors(before, away).dot(aim), before.dot(away));
    // (Half a turn is as far one way as the other: it goes on the way it went.)
    const goes = this.rolled.at + wrap(round - this.rolled.at);
    if (this.fresh) this.rolled.set(0);
    else this.rolled.to(MathUtils.clamp(goes, -2.4, 2.4) * bent * much, dt);
    held.premultiply(roll.setFromAxisAngle(aim, this.rolled.at));
    setWorldRotation(hand, held);
    hand.updateMatrixWorld(true);
  }
}

const [aim, ahead, right, shoulder, elbow, wrist, middle] = Array.from(
  { length: 7 },
  () => new Vector3(),
) as [Vector3, Vector3, Vector3, Vector3, Vector3, Vector3, Vector3];
const [goal, low, away, pole, elbowTo, wristTo, before] = Array.from(
  { length: 7 },
  () => new Vector3(),
) as [Vector3, Vector3, Vector3, Vector3, Vector3, Vector3, Vector3];
const held = new Quaternion();
const roll = new Quaternion();
