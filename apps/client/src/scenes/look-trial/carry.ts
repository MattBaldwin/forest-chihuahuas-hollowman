import { Bone, MathUtils, type Object3D, Quaternion, Vector3 } from 'three';
import { aimBone, setWorldRotation, solveTwoBone } from '../../characters/ik';

const at = (bone: Object3D, out: Vector3) => out.setFromMatrixPosition(bone.matrixWorld);

/** How long the light takes from where it hangs to where it points (seconds). */
const RAISING = 0.3;
/** And how far out it swings on the way (metres). */
const ASIDE = 0.05;

/** What the arm that holds the flashlight hangs on, and is. */
interface Arm {
  upper: Object3D;
  fore: Object3D;
  hand: Object3D;
}

/**
 * The flashlight points the way the body faces (ADR 0092), so the game's hold carries it well enough
 * once it is up. This brings it there from where the arm hangs, when it is switched on, and back.
 *
 * A bone in the hand that moves no skin: the hold brings the hand's matrices up to date last, after
 * it has posed the arm and before it asks where the lens is, and that is when this one has its say.
 */
export class Carry extends Bone {
  private readonly arm: Arm;
  /** 1 for the right hand, -1 for the left: which way is out. */
  private readonly out: 1 | -1;
  private due = 0;
  /** While something else moves the arm: those are not the hold's three touches. */
  waits = false;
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
  private dt = 0;
  private share = 1;
  private fresh = true;

  constructor(arm: Arm, side: 'L' | 'R') {
    super();
    this.name = `Carry.${side}`;
    this.out = side === 'R' ? 1 : -1;
    this.arm = arm;
  }

  begin(facing: number, dt: number, share: number, fresh: boolean): void {
    Object.assign(this, { facing, dt, share, fresh });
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
    // With a weapon in this hand the flashlight is in the other, and that arm has its own.
    const lamp = this.has;
    if (!lamp) this.lifted = 0;
    this.due = lamp ? 3 : 0;
  }

  /** Whether the flashlight is in this hand, and not in the other. */
  get has(): boolean {
    return this.arm.hand.children.some((own) => own.name === 'flashlight');
  }

  /** In a fight the arm is not this one's to pose. */
  rests(on: boolean): void {
    this.resting = on;
  }
  private resting = false;

  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    if (this.waits) return;
    if (this.resting) this.due = 0;
    if (!this.due) return this.eases();
    if (--this.due) return;
    if (!this.fresh) this.raises();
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
    fist.addScaledVector(right, this.out * ASIDE * arc);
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
const [right, shoulder, elbow, wrist, pole, elbowTo, wristTo] = Array.from(
  { length: 7 },
  () => new Vector3(),
) as [Vector3, Vector3, Vector3, Vector3, Vector3, Vector3, Vector3];
const held = new Quaternion();
const roll = new Quaternion();
