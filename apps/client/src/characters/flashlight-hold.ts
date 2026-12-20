/**
 * The held flashlight (#28, owner feedback on #132): a flashlight on the right hand bone and an
 * arm that raises and aims it, layered over whatever locomotion clip is playing.
 *
 * It works on any rig with the shared skeleton's bone names (both body frames from #136), and on
 * local and remote players alike: it only needs the aim direction. Each frame, after the mixer has
 * posed the skeleton, it solves a two-bone IK for the upper arm and forearm, turns the hand so the
 * barrel points along the aim with the thumb on top, curls the fingers round the barrel, and
 * blends all of that over the animated pose by a weight that eases in when the light is on and out
 * when it is off (the arm drops back into its swing, the flashlight stays in the hand).
 *
 * It does not change the rig, the clips or `CharacterView`: it reads and writes bone rotations.
 */
import { Matrix4, type Object3D, PropertyBinding, Quaternion, Vector3 } from 'three';
import type { FlashlightModel } from '../engine/lighting/flashlight-model';

/** Bone names on the shared player skeleton (Quaternius naming, both bodies). */
export const HOLD_BONES = {
  upperArm: 'UpperArm.R',
  forearm: 'LowerArm.R',
  hand: 'Hand.R',
  index: 'Index2.R',
  middle: 'Middle2.R',
  pinky: 'Pinky2.R',
  thumb: 'Thumb2.R',
} as const;

const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'] as const;

/** Tunables (agent's choice): where the hand sits and how the grip looks. */
export const HOLD_TUNING = {
  /** Wrist distance from the shoulder, as a fraction of the arm's full reach. */
  reach: 0.82,
  /** How far below the aim line the wrist sits (per metre of aim; lifts the beam to eye line). */
  drop: 0.35,
  /** How far the wrist comes in towards the body's centre line. */
  inward: 0.18,
  /** Barrel tilt from straight across the fist towards the fingers (radians). */
  barrelTilt: 0.55,
  /** Where along the barrel the fist closes (metres from the tail): near the tail, so the body
   * and head stand well clear of the fist. */
  gripAt: 0.06,
  /** Finger curl per joint (radians), base to tip, and the thumb's. */
  curl: [1.25, 1.35, 0.9] as const,
  /** Small: the thumb lies along the barrel instead of wrapping over it. */
  thumbCurl: 0.12,
  /**
   * How far below the aim line the beam points (radians, ~7°), as a held light naturally does:
   * the beam meets the ground a few metres ahead in a bright pool instead of grazing it.
   */
  droop: 0.12,
  /** Ease rates (1/s) for the hold weight and the aim. */
  weightRate: 9,
  aimRate: 22,
};

/**
 * Two-bone IK: the elbow for a chain `root → elbow → wrist` of lengths `l1`, `l2` reaching for
 * `target`, bending towards `pole` (a direction). The wrist goes to `target`, or as close as the
 * chain reaches. Writes `outElbow` and `outWrist`; allocates nothing.
 */
export function solveTwoBone(
  root: Vector3,
  l1: number,
  l2: number,
  target: Vector3,
  pole: Vector3,
  outElbow: Vector3,
  outWrist: Vector3,
): void {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const dz = target.z - root.z;
  const len = Math.hypot(dx, dy, dz) || 1e-6;
  const d = Math.min(Math.max(len, Math.abs(l1 - l2) + 1e-4), (l1 + l2) * 0.999);
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;
  outWrist.set(root.x + ux * d, root.y + uy * d, root.z + uz * d);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  // Pole direction, made perpendicular to the root → wrist line.
  const pd = pole.x * ux + pole.y * uy + pole.z * uz;
  let px = pole.x - ux * pd;
  let py = pole.y - uy * pd;
  let pz = pole.z - uz * pd;
  let pl = Math.hypot(px, py, pz);
  if (pl < 1e-6) {
    // Pole along the line: any perpendicular will do.
    px = -uz;
    py = 0;
    pz = ux;
    pl = Math.hypot(px, py, pz) || 1;
  }
  outElbow.set(
    root.x + ux * a + (px / pl) * h,
    root.y + uy * a + (py / pl) * h,
    root.z + uz * a + (pz / pl) * h,
  );
}

const Y = new Vector3(0, 1, 0);

/** The flashlight hold for one character. Re-binds itself when the body (frame) changes. */
export class FlashlightHold {
  readonly model: FlashlightModel;
  /** 0 = arm swinging free, 1 = fully raised and aiming. */
  weight = 0;
  private body: Object3D | null = null;
  private upper: Object3D | null = null;
  private fore: Object3D | null = null;
  private hand: Object3D | null = null;
  private fingers: Object3D[][] = [];
  private thumb: Object3D[] = [];
  /** Hand-local frame (bind-time constants): barrel axis, palm normal and curl axis. */
  private readonly barrel = new Vector3();
  private readonly palm = new Vector3();
  private readonly curlAxis = new Vector3();
  private readonly gripPoint = new Vector3();
  private readonly handBasisInv = new Matrix4();
  private readonly aim = new Vector3(0, 0, -1);
  // Scratch (no per-frame allocation).
  private readonly s = new Vector3();
  private readonly e = new Vector3();
  private readonly w = new Vector3();
  private readonly e2 = new Vector3();
  private readonly w2 = new Vector3();
  private readonly target = new Vector3();
  private readonly pole = new Vector3();
  private readonly right = new Vector3();
  private readonly inward = new Vector3();
  private readonly v1 = new Vector3();
  private readonly v2 = new Vector3();
  private readonly v3 = new Vector3();
  private readonly q1 = new Quaternion();
  private readonly q2 = new Quaternion();
  private readonly q3 = new Quaternion();
  private readonly qAnim = new Quaternion();
  private readonly m1 = new Matrix4();

  constructor(model: FlashlightModel) {
    this.model = model;
  }

  /** Whether a skeleton with the hold bones was found. */
  get bound(): boolean {
    return this.hand !== null;
  }

  /**
   * Find the hold bones under `body` (a character's model) and put the flashlight in its hand.
   * Call again whenever the body is replaced; it is a no-op for the same body.
   */
  bind(body: Object3D): void {
    if (body === this.body) return;
    this.body = body;
    // GLTFLoader sanitises node names ('Hand.R' → 'HandR'), so look for either spelling.
    const find = (name: string) =>
      body.getObjectByName(name) ??
      body.getObjectByName(PropertyBinding.sanitizeNodeName(name)) ??
      null;
    this.upper = find(HOLD_BONES.upperArm);
    this.fore = find(HOLD_BONES.forearm);
    this.hand = find(HOLD_BONES.hand);
    const index = find(HOLD_BONES.index);
    const middle = find(HOLD_BONES.middle);
    const pinky = find(HOLD_BONES.pinky);
    const thumb = find(HOLD_BONES.thumb);
    if (!this.upper || !this.fore || !this.hand || !index || !middle || !pinky || !thumb) {
      this.hand = null;
      this.model.root.removeFromParent();
      return;
    }
    this.fingers = FINGERS.map((f) =>
      [2, 3, 4].map((j) => find(`${f}${j}.R`)).filter((b): b is Object3D => b !== null),
    );
    this.thumb = [2, 3, 4].map((j) => find(`Thumb${j}.R`)).filter((b): b is Object3D => !!b);

    // The hand's own frame, from where its knuckles sit (constant bone offsets, any bind pose).
    const f = this.v1.copy(middle.position).normalize();
    const across = this.v2.copy(index.position).sub(pinky.position);
    across.addScaledVector(f, -across.dot(f)).normalize();
    const palm = this.palm.crossVectors(f, across).normalize();
    if (palm.dot(thumb.position) < 0) palm.negate();
    // Curling a finger towards the palm turns it about palm × f.
    this.curlAxis.crossVectors(palm, f).normalize();
    // The barrel crosses the fist from the little finger towards the thumb, tipped forward.
    const t = HOLD_TUNING.barrelTilt;
    this.barrel
      .copy(across)
      .multiplyScalar(Math.cos(t))
      .addScaledVector(f, Math.sin(t))
      .normalize();
    // Inside the curled fingers: halfway to the knuckles, a little into the palm.
    const handLen = middle.position.length();
    this.gripPoint
      .copy(middle.position)
      .multiplyScalar(0.55)
      .addScaledVector(palm, handLen * 0.38);
    const p2 = this.v3.copy(palm).addScaledVector(this.barrel, -palm.dot(this.barrel)).normalize();
    const third = this.e.crossVectors(this.barrel, p2);
    this.handBasisInv.makeBasis(this.barrel, p2, third).invert();

    this.hand.add(this.model.root);
    this.model.root.quaternion.setFromUnitVectors(Y, this.barrel);
  }

  /**
   * Pose the arm for this frame. Call after the character's animation update. `aim` is the unit
   * direction the beam should point; `facingYaw` the character's yaw; `on` raises the arm.
   * Writes the lens position and beam direction to `lens` and `beam`.
   */
  update(
    aim: Vector3,
    facingYaw: number,
    on: boolean,
    dt: number,
    lens: Vector3,
    beam: Vector3,
  ): void {
    const k = 1 - Math.exp(-HOLD_TUNING.weightRate * dt);
    this.weight += ((on ? 1 : 0) - this.weight) * k;
    // The aim, tipped down by the droop (same heading), eased so the beam sways, not snaps.
    const flat = Math.hypot(aim.x, aim.z);
    const pitch = Math.atan2(aim.y, flat) - HOLD_TUNING.droop;
    const want = this.v2.set(aim.x, 0, aim.z);
    if (flat > 1e-6) want.multiplyScalar(Math.cos(pitch) / flat);
    want.y = Math.sin(pitch);
    this.aim.lerp(want, 1 - Math.exp(-HOLD_TUNING.aimRate * dt)).normalize();
    const { upper, fore, hand, body } = this;
    if (!upper || !fore || !hand || !body) return;
    body.updateMatrixWorld(true);
    // Keep the flashlight life-size whatever the bone's world scale (rig units and appearance).
    const handScale = this.v1.setFromMatrixScale(hand.matrixWorld);
    const inv = 3 / (handScale.x + handScale.y + handScale.z);
    this.model.root.scale.setScalar(inv);
    const g = HOLD_TUNING.gripAt * inv;
    this.model.root.position.copy(this.gripPoint).addScaledVector(this.barrel, -g);

    const root = this.model.root;
    root.quaternion.setFromUnitVectors(Y, this.barrel);
    const w = this.weight;
    if (w > 1e-3) this.pose(upper, fore, hand, facingYaw, w);
    this.grip(hand);
    if (w > 1e-3) {
      // The arm only gets the barrel close to the aim; turn the flashlight in the fist the last
      // few degrees, so the lens, the beam and the light all point exactly along it.
      root.updateMatrixWorld();
      const has = this.v1.setFromMatrixColumn(root.matrixWorld, 1).normalize();
      const to = this.v3.copy(has).lerp(this.aim, w).normalize();
      root.getWorldQuaternion(this.q2);
      this.q1.setFromUnitVectors(has, to).multiply(this.q2);
      this.setWorldRotation(root, this.q1, 1);
    }
    root.updateMatrixWorld();
    this.model.lens.getWorldPosition(lens);
    beam.setFromMatrixColumn(root.matrixWorld, 1).normalize();
  }

  private pose(upper: Object3D, fore: Object3D, hand: Object3D, yaw: number, w: number): void {
    const T = HOLD_TUNING;
    const A = this.aim;
    this.right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    this.inward.copy(this.right).negate();
    upper.getWorldPosition(this.s);
    fore.getWorldPosition(this.e);
    hand.getWorldPosition(this.w);
    const l1 = this.s.distanceTo(this.e);
    const l2 = this.e.distanceTo(this.w);
    // Wrist: forward along the aim, dropped below it and in towards the chest.
    this.v2.copy(A);
    this.v2.y -= T.drop;
    this.v2.addScaledVector(this.inward, T.inward).normalize();
    this.target.copy(this.s).addScaledVector(this.v2, (l1 + l2) * T.reach);
    // The elbow bends down and out.
    this.pole.set(0, -1, 0).addScaledVector(this.right, 0.7);
    solveTwoBone(this.s, l1, l2, this.target, this.pole, this.e2, this.w2);

    this.aimBone(upper, this.e, this.s, this.e2, w);
    upper.updateMatrixWorld(true);
    fore.getWorldPosition(this.e);
    hand.getWorldPosition(this.w);
    this.aimBone(fore, this.w, this.e, this.w2, w);
    fore.updateMatrixWorld(true);

    // Hand: barrel along the aim, palm towards the body (thumb on top), in world space.
    const p = this.v1.copy(this.inward).addScaledVector(A, -this.inward.dot(A)).normalize();
    const third = this.v3.crossVectors(A, p);
    this.m1.makeBasis(A, p, third).multiply(this.handBasisInv);
    this.q1.setFromRotationMatrix(this.m1); // desired hand world rotation
    this.setWorldRotation(hand, this.q1, w);
    hand.updateMatrixWorld(true);
  }

  /** Close the fingers round the barrel (always: the flashlight never leaves the hand). */
  private grip(hand: Object3D): void {
    const T = HOLD_TUNING;
    hand.getWorldQuaternion(this.q2);
    const axis = this.w.copy(this.curlAxis).applyQuaternion(this.q2).normalize();
    for (let i = 0; i < this.fingers.length; i++) {
      const chain = this.fingers[i]!;
      for (let j = 0; j < chain.length; j++) this.curlBone(chain[j]!, axis, T.curl[j] ?? 0.8, 1);
    }
    for (let j = 0; j < this.thumb.length; j++) this.curlBone(this.thumb[j]!, axis, T.thumbCurl, 1);
  }

  /** Turn `bone` so the direction from `from` to `child` points at `to`, blended by `w`. */
  private aimBone(bone: Object3D, child: Vector3, from: Vector3, to: Vector3, w: number): void {
    const cur = this.v1.copy(child).sub(from).normalize();
    const want = this.v3.copy(to).sub(from).normalize();
    this.q1.setFromUnitVectors(cur, want);
    bone.getWorldQuaternion(this.q2);
    this.q1.multiply(this.q2); // new world rotation
    this.setWorldRotation(bone, this.q1, w);
  }

  /** Blend `bone`'s local rotation towards the one giving it world rotation `world`. */
  private setWorldRotation(bone: Object3D, world: Quaternion, w: number): void {
    this.qAnim.copy(bone.quaternion);
    if (bone.parent) bone.parent.getWorldQuaternion(this.q3).invert();
    else this.q3.identity();
    this.q3.multiply(world);
    bone.quaternion.copy(this.qAnim).slerp(this.q3, w);
  }

  private curlBone(bone: Object3D, axis: Vector3, angle: number, w: number): void {
    bone.getWorldQuaternion(this.q2);
    this.q1.setFromAxisAngle(axis, angle).multiply(this.q2);
    this.setWorldRotation(bone, this.q1, w);
    bone.updateMatrixWorld(true);
  }

  dispose(): void {
    this.model.dispose();
    this.body = null;
    this.hand = null;
  }
}
