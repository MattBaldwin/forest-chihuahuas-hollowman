import { Bone, MathUtils, type Object3D, Quaternion, Vector3 } from 'three';
import { aimBone, setWorldRotation, solveTwoBone } from '../../characters/ik';
import { Spring } from './spring';

const UP = new Vector3(0, 1, 0);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const at = (bone: Object3D, out: Vector3) => out.setFromMatrixPosition(bone.matrixWorld);

/** Where the fist goes to point beside or behind: from between the shoulders (radians, metres). */
const BESIDE = { round: 1.45, out: 0.43, under: 0.33 };
/** And to point left: across the front. */
const FRONT = { round: 0.12, out: 0.4, under: 0.24 };
/** No part of the flashlight comes nearer than this to the line up the middle of the body. */
const GIRTH = 0.3;

/** How soon it is kept that far off, the light just switched on (1/s). */
const CLEARS = 45;
/** How long the light takes from where it hangs to where it points (seconds). */
const RAISING = 0.3;
/** And how far out it swings on the way (metres). */
const ASIDE = 0.05;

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
  private readonly front = new Spring(7.7, 1);
  private left = false;
  /** How far the hand is turned about the light from where the hold has it. */
  private readonly rolled = new Spring(18, 1);
  private raised = 0;
  private apart = 0;
  private due = 0;
  /** How far through that it is (0 to 1), and how the arm would hang, from the shoulder, as it faces. */
  private lifted = 0;
  /** How the flashlight lies in the fist, before the hold turns it there. */
  private readonly held = { turn: new Quaternion(), at: new Vector3(), eased: true };
  private readonly hangs = {
    turn: new Quaternion(),
    fist: new Vector3(),
    elbow: new Vector3(),
  };
  /** Of this frame: which way the body faces, how long it took, how much of all this it takes. */
  private facing = 0;
  private off = 0;
  private out = 0;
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

  /** `off`: how far that is from the rules' heading. */
  begin(facing: number, off: number, dt: number, share: number, fresh: boolean): void {
    Object.assign(this, { facing, off, dt, share, fresh });
  }

  /**
   * How far out the upper arm goes, for the hold. It takes "out" to be the rules' right, which is
   * the wrong side of a body drawn turned round to its light: so it is told only as much of it as
   * lies that way, and `squares` does the rest.
   */
  goesOut(much: number): number {
    this.out = much;
    return much * this.squarely;
  }

  /** How much of the hold's "out" is out from the body as it is drawn. */
  get squarely(): number {
    return Math.cos(this.off);
  }

  /** The body is posed, and the hold hasn't touched the arm yet: so it hangs. */
  hung(): void {
    const { upper, fore, hand } = this.arm;
    at(upper, shoulder);
    at(fore, this.hangs.elbow).sub(shoulder);
    at(hand, this.hangs.fist).sub(shoulder);
    hand.getWorldQuaternion(this.hangs.turn);
  }

  /** The hold is about to pose the arm: it touches the hand once for each of the three bones. */
  posing(): void {
    // With a weapon in this hand the flashlight is in the other, and that arm comes up by itself.
    const lamp = this.arm.hand.children.some((own) => own.name === 'flashlight');
    if (!lamp) this.lifted = 0;
    this.due = lamp ? 3 : 0;
  }

  /** In a fight the arm is not this one's to pose. */
  rests(on: boolean): void {
    this.resting = on;
    if (on) this.light = null;
  }
  private resting = false;

  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    if (this.resting) this.due = 0;
    if (!this.due) return this.eases();
    if (--this.due) return;
    this.pose();
    if (!this.fresh) this.raises();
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
    if (Math.abs(this.off) > 1e-3) this.squares();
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

  /** Brings the arm out to the side of the body as it is drawn (see `goesOut`). */
  private squares(): void {
    const { upper, fore, hand } = this.arm;
    at(upper, shoulder);
    at(fore, elbow);
    at(hand, wrist);
    hand.getWorldQuaternion(held);
    const rules = this.facing - this.off;
    const told = this.out * Math.cos(this.off);
    pole.subVectors(elbow, shoulder);
    const long = pole.length();
    // (The hold's own measure of it: as much down as one.)
    pole.multiplyScalar(1 / Math.max(0.3 * long, -pole.y));
    pole.x += (-Math.cos(this.facing) * this.out + Math.cos(rules) * told) * this.raised;
    pole.z += (Math.sin(this.facing) * this.out - Math.sin(rules) * told) * this.raised;
    elbowTo.copy(shoulder).add(pole.setLength(long));
    wristTo.copy(wrist).add(elbowTo).sub(elbow);
    aimBone(upper, shoulder, elbow, elbowTo);
    upper.updateMatrixWorld(true);
    aimBone(fore, at(fore, elbow), at(hand, wrist), wristTo);
    fore.updateMatrixWorld(true);
    setWorldRotation(hand, held);
    hand.updateMatrixWorld(true);
  }

  /** The hold then turns the flashlight in the fist on to the aim, however far: no faster than the arm. */
  private eases(): void {
    if (this.held.eased) return;
    this.held.eased = true;
    const lamp = this.arm.hand.getObjectByName('flashlight');
    if (!lamp) return;
    const k = MathUtils.smoothstep(this.lifted, 0, 1);
    lamp.quaternion.copy(roll.copy(this.held.turn).slerp(lamp.quaternion, k));
    lamp.position.lerpVectors(this.held.at, lamp.position, k);
    lamp.updateMatrixWorld(true);
  }

  /**
   * On its way up the arm goes along one line from where it hangs, and the wrist turns with it, all
   * the way at about one speed: the hold starts both at their fastest, so the light flips over.
   */
  private raises(): void {
    const { upper, fore, hand } = this.arm;
    const { hangs, dt, facing } = this;
    const lit = hand.getObjectByName('flashlight-glow')?.visible ?? true;
    this.lifted = MathUtils.clamp(this.lifted + ((lit ? 1 : -1) * dt) / RAISING, 0, 1);
    if (this.lifted >= 1 || this.share < 1) return;
    const k = MathUtils.smoothstep(this.lifted, 0, 1);
    const arc = Math.sin(Math.PI * k);
    at(upper, shoulder);
    at(fore, elbow);
    at(hand, wrist);
    hand.getWorldQuaternion(held);
    rest.copy(hangs.fist).add(shoulder);
    fist.lerpVectors(rest, wrist, k);
    right.set(-Math.cos(facing), 0, Math.sin(facing));
    fist.addScaledVector(right, ASIDE * arc);
    rest.copy(hangs.elbow).add(shoulder);
    pole
      .copy(rest)
      .lerp(elbow, k ** 3)
      .addScaledVector(shoulder, -0.5)
      .addScaledVector(fist, -0.5);
    pole.normalize();
    solveTwoBone(
      shoulder,
      shoulder.distanceTo(elbow),
      elbow.distanceTo(wrist),
      fist,
      pole,
      elbowTo,
      wristTo,
    );
    aimBone(upper, shoulder, elbow, elbowTo);
    upper.updateMatrixWorld(true);
    aimBone(fore, at(fore, elbow), at(hand, wrist), wristTo);
    fore.updateMatrixWorld(true);
    roll.copy(hangs.turn).slerp(held, k);
    setWorldRotation(hand, roll);
    hand.updateMatrixWorld(true);
    const lamp = hand.getObjectByName('flashlight');
    if (lamp) {
      this.held.turn.copy(lamp.quaternion);
      this.held.at.copy(lamp.position);
      this.held.eased = false;
    }
  }
}

const [rest, fist] = [new Vector3(), new Vector3()] as const;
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
