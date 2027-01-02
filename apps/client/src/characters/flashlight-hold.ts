/**
 * The held flashlight (#28, owner feedback on #132 and #211): a flashlight in a hand (the player's
 * left: the right one strikes) and an arm that raises and aims it, layered over whatever locomotion clip is playing.
 *
 * It works on any rig with the shared skeleton's bone names (both body frames from #136), and on
 * local and remote players alike: it only needs the aim direction. Each frame, after the mixer has
 * posed the skeleton, it:
 *
 * 1. turns the hand so the barrel points along the aim with the thumb on top, and places the grip
 *    point (the middle of the fist) ahead of the shoulder at chest height;
 * 2. solves a two-bone IK for the upper arm and forearm, with the elbow put where the forearm
 *    lines up with the hand, so the wrist stays nearly straight instead of kinking;
 * 3. turns the flashlight in the fist the last few degrees so the beam is exactly on the aim;
 * 4. closes the hand round the barrel that is actually there: each finger wraps round it in its
 *    own hinge plane, joint by joint (a geometric solve, not fixed curl angles, so it fits any
 *    hand size and bind pose), and the thumb lies along the top of the barrel towards the head.
 *
 * Steps 1–3 blend over the animated pose by a weight that eases in when the light is on and out
 * when it is off (the arm drops back into its swing); the grip (4) always holds, since the
 * flashlight never leaves the hand. It does not change the rig, the clips or `CharacterView`: it
 * reads and writes bone rotations.
 */
import {
  Matrix4,
  type Object3D,
  PropertyBinding,
  Quaternion,
  type SkinnedMesh,
  Vector3,
} from 'three';
import type { FlashlightModel } from '../engine/lighting/flashlight-model';
import { solveTwoBone } from './ik';

/** Which hand holds it (`PlayerFlashlight.side`). */
export type HoldSide = 'L' | 'R';

/** Bone names on the shared player skeleton (Quaternius naming, both bodies). */
export const holdBones = (side: HoldSide) => ({
  upperArm: `UpperArm.${side}`,
  forearm: `LowerArm.${side}`,
  hand: `Hand.${side}`,
  index: `Index2.${side}`,
  middle: `Middle2.${side}`,
  pinky: `Pinky2.${side}`,
  thumb: `Thumb2.${side}`,
});
export const HOLD_BONES = holdBones('R');

const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'] as const;

/** Tunables (agent's choice, #211): where the hand sits and how the grip looks. */
export const HOLD_TUNING = {
  /**
   * The upper arm (directions, normalised; agent's choice, #257): it hangs from the shoulder,
   * about 25° forward and a little out, so the elbow bends beside the ribs and the fist is in
   * front of the hip, as people carry a light. (Reaching further forward locks the arm out.)
   * `pitch`: how much of the aim's pitch it follows.
   */
  upper: { down: 1, forward: 0.45, out: 0.3, pitch: 0.45 },
  /**
   * The forearm, for a neutral wrist and the thumb on top (#211). A fist holds a barrel
   * diagonally, so the barrel leaves it at `90° − barrelTilt` from the forearm: to point the
   * light along the aim with the wrist straight and the thumb up, the forearm lies at that angle
   * to the aim, leaning `down` (and `inward` across the body, if any), with `slack` radians of
   * it taken up by the wrist as a slight ulnar deviation, as people carry a light. (Leaning the
   * forearm inward instead turns the palm up under the barrel.)
   */
  forearm: { inward: 0, down: 1, slack: 0.3 },
  /**
   * Barrel angle across the palm (radians) from the knuckle line towards the fingers: it lies
   * diagonally from the heel of the hand to the base of the index finger, as in a power grip.
   */
  barrelTilt: 0.7,
  /**
   * How far the barrel's head leaves the palm (radians): the tail then rests on the heel of the hand
   * and the index finger is the most open. The back of the hand turns towards whoever is behind;
   * without it they look along the hand's edge, and it reads as a hook (#326).
   */
  offPalm: 0,
  /**
   * Where the barrel's axis sits in the fist, in hand lengths (wrist to middle knuckle) from the
   * knuckles: into the palm, and back towards the wrist.
   */
  gripDepth: 0.26,
  gripBack: 0.08,
  /** Where along the barrel the fist closes (metres from the tail): the middle of the knurled grip. */
  gripAt: 0.068,
  /** Radius (metres) the finger and thumb bones wrap at: the barrel plus half a finger. */
  fingerWrap: 0.0228,
  thumbWrap: 0.0215,
  /** Without skin to measure, where a last finger bone's segment centre is (share of its offset). */
  tipLength: 0.85,
  /**
   * How far below the aim line the beam points (radians, ~7°), as a held light naturally does:
   * the beam meets the ground a few metres ahead in a bright pool instead of grazing it.
   */
  droop: 0.12,
  /** Ease rates (1/s) for the hold weight and the aim. */
  weightRate: 9,
  aimRate: 22,
  /** How far the arm lets go for the other arm's swing, and how fast (1/s). */
  loose: 0.85,
  looseRate: 14,
};

/** Re-exported: the solver lives in `ik.ts`, shared with the crouch's planted feet. */
export { solveTwoBone };

const Y = new Vector3(0, 1, 0);
const UP = Y;
const ZERO = new Vector3();

/** A part of a body that poses the rest of it over its clips (the look trial's, #326). */
export interface PosesBody {
  /** Does so now, unless it has already since the clips last posed it. */
  poseBody(): void;
  /** How much of the arm it leaves to the hold (0 to 1, all by default): none on the ground. */
  readonly lets?: number;
  /** How far round to its left the arm goes with a body that a blow turns (radians, 0 by default). */
  readonly follows?: number;
  /** How bright its light may be (0 to 1, all by default): out for one struck down. */
  readonly shines?: number;
  /** Whether it is struck down: its light goes out where it was, not round with the hand. */
  readonly goesDown?: boolean;
  /** Where in the world its chest was last drawn, for one struck down; null for all others. */
  readonly lies?: Vector3 | null;
}

/** The flashlight hold for one character. Re-binds itself when the body (frame) changes. */
export class FlashlightHold {
  readonly model: FlashlightModel;
  /** 0 = arm swinging free, 1 = fully raised and aiming. */
  weight = 0;
  private loose = 0;
  /** How fast it does (1/s). */
  private loosens = 0;
  private side: HoldSide = 'R';
  private body: Object3D | null = null;
  private poses: PosesBody | null = null;
  private upper: Object3D | null = null;
  private fore: Object3D | null = null;
  private hand: Object3D | null = null;
  /** Each finger's joints, knuckle first (2, 3, 4 on the player skeleton). */
  private fingers: Object3D[][] = [];
  private thumb: Object3D[] = [];
  /** Each finger and thumb segment's skin centre, in its bone's frame (`measureSegments`). */
  private readonly segments = new Map<Object3D, Vector3>();
  /** Hand-local frame (bind-time constants): barrel axis, palm normal, fingers, knuckle line. */
  private readonly barrel = new Vector3();
  private readonly palm = new Vector3();
  private readonly forward = new Vector3();
  private readonly across = new Vector3();
  private readonly gripPoint = new Vector3();
  private readonly handBasisInv = new Matrix4();
  private readonly aim = new Vector3(0, 0, -1);
  /** Where the arm points: along the aim, but for what a blow turns the body by. */
  private readonly points = new Vector3(0, 0, -1);
  // Scratch (no per-frame allocation).
  private readonly s = new Vector3();
  private readonly e = new Vector3();
  private readonly w = new Vector3();
  private readonly e2 = new Vector3();
  private readonly w2 = new Vector3();
  private readonly target = new Vector3();
  private readonly right = new Vector3();
  private readonly inward = new Vector3();
  private readonly axisA = new Vector3();
  private readonly axisD = new Vector3();
  private readonly hinge = new Vector3();
  private readonly fwdW = new Vector3();
  private readonly p = new Vector3();
  private readonly c = new Vector3();
  private readonly aimFrom = new Vector3();
  private readonly aimTo = new Vector3();
  private readonly v1 = new Vector3();
  private readonly v2 = new Vector3();
  private readonly v3 = new Vector3();
  private readonly q1 = new Quaternion();
  private readonly q2 = new Quaternion();
  private readonly q3 = new Quaternion();
  private readonly qHand = new Quaternion();
  private readonly qAnim = new Quaternion();
  private readonly m1 = new Matrix4();

  constructor(model: FlashlightModel) {
    this.model = model;
  }

  /** How much of its light the body lets shine (0 to 1). */
  get shines(): number {
    return this.poses?.shines ?? 1;
  }

  /** Whether the body is struck down, or lies there. */
  get goesDown(): boolean {
    return this.poses?.goesDown === true;
  }

  /** Whether a skeleton with the hold bones was found. */
  get bound(): boolean {
    return this.hand !== null;
  }

  /**
   * Find the hold bones under `body` (a character's model) and put the flashlight in its hand.
   * Call again whenever the body is replaced; it is a no-op for the same body.
   */
  bind(body: Object3D, side: HoldSide = this.side): void {
    if (body === this.body && side === this.side) return;
    // The other arm starts from hanging and comes up.
    if (side !== this.side) this.weight = 0;
    this.body = body;
    this.side = side;
    const names = holdBones(side);
    this.poses = null;
    body.traverse((o) => {
      if ('poseBody' in o) this.poses = o as Object3D & PosesBody;
    });
    // GLTFLoader sanitises node names ('Hand.R' → 'HandR'), so look for either spelling.
    const find = (name: string) =>
      body.getObjectByName(name) ??
      body.getObjectByName(PropertyBinding.sanitizeNodeName(name)) ??
      null;
    this.upper = find(names.upperArm);
    this.fore = find(names.forearm);
    this.hand = find(names.hand);
    const index = find(names.index);
    const middle = find(names.middle);
    const pinky = find(names.pinky);
    const thumb = find(names.thumb);
    if (!this.upper || !this.fore || !this.hand || !index || !middle || !pinky || !thumb) {
      this.hand = null;
      this.model.root.removeFromParent();
      return;
    }
    this.fingers = FINGERS.map((f) =>
      [2, 3, 4].map((j) => find(`${f}${j}.${side}`)).filter((b): b is Object3D => b !== null),
    ).filter((chain) => chain.length > 0);
    this.thumb = [2, 3, 4].map((j) => find(`Thumb${j}.${side}`)).filter((b): b is Object3D => !!b);

    // Where each finger segment's skin actually is. The stock hands are not centred on their
    // bones (a finger's skin can sit centimetres off its joint), so the grip is laid out from the
    // segments' skin, not from the bone origins.
    this.measureSegments(body, [...this.fingers.flat(), ...this.thumb]);
    const inHand = (bone: Object3D, out: Vector3) => {
      bone.updateMatrix();
      return out.copy(this.segment(bone)).applyMatrix4(bone.matrix);
    };

    // The hand's own frame, from where the proximal finger segments sit (hand-local, bind pose).
    const middleAt = inHand(middle, this.w);
    const f = this.forward.copy(middleAt).normalize();
    const across = this.across.copy(inHand(index, this.v1)).sub(inHand(pinky, this.v2));
    across.addScaledVector(f, -across.dot(f)).normalize();
    const palm = this.palm.crossVectors(f, across).normalize();
    if (palm.dot(inHand(thumb, this.v1)) < 0) palm.negate();
    // The barrel crosses the palm diagonally, from the heel of the hand towards the index.
    const t = HOLD_TUNING.barrelTilt;
    this.barrel
      .copy(across)
      .multiplyScalar(Math.cos(t))
      .addScaledVector(f, Math.sin(t))
      .multiplyScalar(Math.cos(HOLD_TUNING.offPalm))
      .addScaledVector(palm, Math.sin(HOLD_TUNING.offPalm))
      .normalize();
    // The axis runs under the proximal segments' centre, into the palm and back to the wrist.
    const handLen = middleAt.length();
    const knuckles = this.e2.set(0, 0, 0);
    for (const chain of this.fingers) knuckles.add(inHand(chain[0]!, this.v1));
    knuckles.multiplyScalar(1 / Math.max(1, this.fingers.length));
    this.gripPoint
      .copy(knuckles)
      .addScaledVector(palm, handLen * HOLD_TUNING.gripDepth)
      .addScaledVector(f, -handLen * HOLD_TUNING.gripBack);
    // The hand's frame for posing: the barrel, and the fingers' direction square to it.
    const g = this.v3.copy(f).addScaledVector(this.barrel, -f.dot(this.barrel)).normalize();
    const third = this.e.crossVectors(this.barrel, g);
    this.handBasisInv.makeBasis(this.barrel, g, third).invert();

    this.hand.add(this.model.root);
    this.model.root.quaternion.setFromUnitVectors(Y, this.barrel);
    // How it lies in the fist, for whoever hangs the arm: `quaternion` is where it was turned last.
    this.model.root.userData.lies = this.barrel;
  }

  /**
   * For each of `bones`, the centre of the skin weighted mostly to it, in the bone's own frame
   * (constant: it moves with the bone). Bones with no skin (a bare skeleton) fall back to the
   * middle of the bone, towards its child.
   */
  private measureSegments(body: Object3D, bones: readonly Object3D[]): void {
    this.segments.clear();
    const wanted = new Set(bones);
    const sums = new Map<Object3D, { sum: Vector3; n: number }>();
    const v = new Vector3();
    body.traverse((o) => {
      const mesh = o as SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const pos = mesh.geometry.getAttribute('position');
      const idx = mesh.geometry.getAttribute('skinIndex');
      const wts = mesh.geometry.getAttribute('skinWeight');
      if (!pos || !idx || !wts) return;
      const { bones: skel, boneInverses } = mesh.skeleton;
      for (let i = 0; i < pos.count; i++) {
        let best = 0;
        let joint = -1;
        for (let k = 0; k < 4; k++) {
          const w = wts.getComponent(i, k);
          if (w > best) {
            best = w;
            joint = idx.getComponent(i, k);
          }
        }
        const bone = skel[joint];
        if (!bone || best < 0.5 || !wanted.has(bone)) continue;
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix);
        v.applyMatrix4(boneInverses[joint]!);
        let acc = sums.get(bone);
        if (!acc) sums.set(bone, (acc = { sum: new Vector3(), n: 0 }));
        acc.sum.add(v);
        acc.n++;
      }
    });
    for (const bone of bones) {
      const acc = sums.get(bone);
      if (acc && acc.n >= 4) {
        this.segments.set(bone, acc.sum.multiplyScalar(1 / acc.n));
        continue;
      }
      const child = bone.children.find((c) => c.position.lengthSq() > 0);
      const mid = child
        ? child.position.clone().multiplyScalar(0.5)
        : bone.position.clone().multiplyScalar(0.5 * HOLD_TUNING.tipLength);
      this.segments.set(bone, mid);
    }
  }

  /**
   * The point bone `j` of a chain is turned by: the next joint, or past the last joint the centre
   * of the fingertip's skin (`measureSegments`), in world space.
   */
  private aimPoint(chain: readonly Object3D[], j: number, out: Vector3): Vector3 {
    const next = chain[j + 1];
    if (next) return next.getWorldPosition(out);
    const bone = chain[j]!;
    return bone.localToWorld(out.copy(this.segment(bone)));
  }

  /** A bone's segment centre in its own frame (see `measureSegments`). */
  private segment(bone: Object3D): Vector3 {
    return this.segments.get(bone) ?? ZERO;
  }

  /**
   * Pose the arm for this frame. Call after the character's animation update. `aim` is the unit
   * direction the beam should point; `facingYaw` the character's yaw; `on` raises the arm.
   * `loose` (0..1) lets the arm go with the body while the other one swings (#310); the light
   * still points along the aim. Writes the lens position and beam direction to `lens` and `beam`.
   */
  update(
    aim: Vector3,
    facingYaw: number,
    on: boolean,
    dt: number,
    lens: Vector3,
    beam: Vector3,
    loose = 0,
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
    // The hand's place in the world, through its own chain (#412: the whole body and every bone
    // of it was worked out here each frame, and again by the renderer).
    // (What poses the body over its clips goes first: after the arm, it would move that too.)
    this.poses?.poseBody();
    hand.updateWorldMatrix(true, false);
    // Keep the flashlight life-size whatever the bone's world scale (rig units and appearance).
    const handScale = this.v1.setFromMatrixScale(hand.matrixWorld);
    const inv = 3 / (handScale.x + handScale.y + handScale.z);
    this.model.root.scale.setScalar(inv);
    const g = HOLD_TUNING.gripAt * inv;
    this.model.root.position.copy(this.gripPoint).addScaledVector(this.barrel, -g);

    const root = this.model.root;
    root.quaternion.setFromUnitVectors(Y, this.barrel);
    // (It lets go at once as a blow begins, and comes back gently: when that was over the arm swung 40
    // degrees in one picture.)
    const letsGo = loose > this.loose;
    if (letsGo) {
      this.loose += (loose - this.loose) * (1 - Math.exp(-HOLD_TUNING.looseRate * dt));
      this.loosens = 0;
    }
    for (let left = letsGo ? 0 : dt; left > 1e-6; left -= 0.004) {
      const h = Math.min(left, 0.004);
      const rate = HOLD_TUNING.looseRate;
      this.loosens += (rate * rate * (loose - this.loose) - 2 * rate * this.loosens) * h;
      this.loose += this.loosens * h;
    }
    const lets = this.poses?.lets ?? 1;
    const w = this.weight * (1 - HOLD_TUNING.loose * this.loose) * lets;
    if (w > 1e-3) {
      const follows = this.poses?.follows ?? 0;
      this.points.copy(this.aim).applyAxisAngle(Y, follows);
      this.pose(upper, fore, hand, facingYaw + follows, w);
      // The arm only gets the barrel close to the aim; turn the flashlight in the fist the last
      // few degrees, so the lens, the beam and the light all point exactly along it.
      root.updateMatrixWorld();
      const has = this.v1.setFromMatrixColumn(root.matrixWorld, 1).normalize();
      const to = this.v3.copy(has).lerp(this.points, w).normalize();
      // About the grip point, so the barrel stays in the fist (not about the tail cap).
      const turn = this.qAnim.setFromUnitVectors(has, to);
      const pivot = hand.localToWorld(this.c.copy(this.gripPoint));
      const at = root.getWorldPosition(this.p).sub(pivot).applyQuaternion(turn).add(pivot);
      root.position.copy(hand.worldToLocal(at));
      root.getWorldQuaternion(this.q2);
      this.q1.copy(turn).multiply(this.q2);
      this.setWorldRotation(root, this.q1, 1);
    }
    root.updateMatrixWorld();
    this.grip();
    this.model.lens.getWorldPosition(lens);
    beam.setFromMatrixColumn(root.matrixWorld, 1).normalize();
    // Lit, it is on its mark from the first moment, though the arm is still on its way up or gives
    // with a swing: with the barrel, the light came on beside the way ahead and slid there (#326).
    // (Let go of, it lies there and shines where it lies.)
    if (on) beam.lerp(this.aim, lets).normalize();
  }

  private pose(upper: Object3D, fore: Object3D, hand: Object3D, yaw: number, w: number): void {
    const T = HOLD_TUNING;
    const A = this.points;
    // Body-relative side (the elbow goes out from the body), aim-relative forward and pitch.
    this.right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    if (this.side === 'L') this.right.negate();
    const flat = Math.hypot(A.x, A.z) || 1;
    const fwd = this.fwdW.set(A.x / flat, 0, A.z / flat);
    const side = this.inward.set(-fwd.z, 0, fwd.x); // the aim's right
    const pitch = Math.asin(Math.max(-1, Math.min(1, A.y)));
    upper.getWorldPosition(this.s);
    fore.getWorldPosition(this.e);
    hand.getWorldPosition(this.w);
    const l1 = this.s.distanceTo(this.e);
    const l2 = this.e.distanceTo(this.w);

    // The upper arm hangs down, a little forward and out; the forearm comes forward and in across
    // the chest, rising slightly, so the fist sits in front of the chest. Both follow the aim's
    // pitch (the forearm more), so aiming up raises the light without lifting the shoulder.
    const ud = this.v2
      .set(0, -T.upper.down, 0)
      .addScaledVector(fwd, T.upper.forward)
      .addScaledVector(this.right, T.upper.out)
      .normalize();
    this.q1.setFromAxisAngle(side, pitch * T.upper.pitch);
    ud.applyQuaternion(this.q1);
    this.e2.copy(this.s).addScaledVector(ud, l1);
    // Square to the aim, the way the forearm leans: down, and a little in across the body.
    const m = this.target
      .copy(this.right)
      .multiplyScalar(-T.forearm.inward)
      .addScaledVector(UP, -T.forearm.down);
    m.addScaledVector(A, -m.dot(A)).normalize();
    const beta = Math.PI / 2 - T.barrelTilt - T.forearm.slack;
    const fd = this.v3.copy(A).multiplyScalar(Math.cos(beta)).addScaledVector(m, Math.sin(beta));
    this.w2.copy(this.e2).addScaledVector(fd, l2);

    this.aimBone(upper, this.e, this.s, this.e2, w);
    upper.updateMatrixWorld(true);
    fore.getWorldPosition(this.e);
    hand.getWorldPosition(this.w);
    this.aimBone(fore, this.w, this.e, this.w2, w);
    fore.updateMatrixWorld(true);

    // The hand: the barrel along the aim, turned about it so the fingers run on from the forearm
    // (the wrist straight but for the slack above).
    const third = this.v3.crossVectors(A, m);
    this.m1.makeBasis(A, m, third).multiply(this.handBasisInv);
    this.qHand.setFromRotationMatrix(this.m1);
    this.setWorldRotation(hand, this.qHand, w);
    hand.updateMatrixWorld(true);
  }

  /**
   * Close the hand round the barrel as it is now (always: the flashlight never leaves the hand).
   * Each finger wraps in its own hinge plane (normal: the knuckle line) round where the barrel's
   * axis crosses that plane; each joint goes to the point on that circle one bone length on, so
   * the bones lie against the barrel from the knuckle to the fingertip. The thumb lies along the
   * barrel, on its own side (the top), reaching towards the head.
   */
  grip(root: Object3D = this.model.root): void {
    const T = HOLD_TUNING;
    const hand = this.hand;
    if (!hand) return;
    root.getWorldPosition(this.axisA);
    this.axisD.setFromMatrixColumn(root.matrixWorld, 1).normalize();
    hand.getWorldQuaternion(this.q2);
    this.hinge.copy(this.across).applyQuaternion(this.q2).normalize();
    this.fwdW.copy(this.forward).applyQuaternion(this.q2).normalize();
    // The barrel's section in a hinge plane is an ellipse; wrap at its mean radius.
    const cos = Math.max(0.3, Math.abs(this.axisD.dot(this.hinge)));
    const radius = T.fingerWrap * (0.5 + 0.5 / cos);
    for (let i = 0; i < this.fingers.length; i++) this.wrapFinger(this.fingers[i]!, radius);
    this.layThumb(this.thumb, T.thumbWrap);
  }

  /** Every finger and thumb joint. */
  get digits(): readonly Object3D[] {
    return [...this.fingers.flat(), ...this.thumb];
  }

  private wrapFinger(chain: Object3D[], radius: number): void {
    const N = this.hinge;
    const D = this.axisD;
    let sign = 0;
    for (let j = 0; j < chain.length; j++) {
      const bone = chain[j]!;
      bone.getWorldPosition(this.p);
      const seg = this.aimPoint(chain, j, this.v1);
      const len = seg.distanceTo(this.p);
      if (len < 1e-5) continue;
      // Centre: where the barrel's axis crosses this finger's hinge plane.
      const dn = D.dot(N);
      const t = Math.abs(dn) > 1e-4 ? this.v2.copy(this.p).sub(this.axisA).dot(N) / dn : 0;
      const centre = this.c.copy(this.axisA).addScaledVector(D, t);
      const radial = this.v2.copy(this.p).sub(centre);
      radial.addScaledVector(N, -radial.dot(N));
      const r = radial.length();
      if (r < 1e-5) return;
      radial.multiplyScalar(1 / r);
      const tangent = this.v3.crossVectors(N, radial);
      if (sign === 0) {
        // Wrap the way the fingers point: forward over the barrel, round to the palm side.
        sign = tangent.dot(this.fwdW) >= 0 ? 1 : -1;
      }
      tangent.multiplyScalar(sign);
      // Put the next joint (or the fingertip's skin) on the wrap circle, as far round as the bone's
      // length allows (law of cosines in the hinge plane); one too far out just heads straight in.
      const cosPhi = (r * r + radius * radius - len * len) / (2 * r * radius);
      const phi = Math.acos(Math.min(1, Math.max(-1, cosPhi)));
      const to = this.target
        .copy(centre)
        .addScaledVector(radial, radius * Math.cos(phi))
        .addScaledVector(tangent, radius * Math.sin(phi));
      this.aimBone(bone, seg, this.p, to, 1);
      bone.updateMatrixWorld(true);
    }
  }

  private layThumb(chain: Object3D[], radius: number): void {
    const D = this.axisD;
    for (let j = 0; j < chain.length; j++) {
      const bone = chain[j]!;
      bone.getWorldPosition(this.p);
      const seg = this.aimPoint(chain, j, this.v1);
      const len = seg.distanceTo(this.p);
      if (len < 1e-5) continue;
      const along = this.v2.copy(this.p).sub(this.axisA).dot(D);
      const radial = this.v2.copy(this.p).sub(this.axisA).addScaledVector(D, -along);
      const r = radial.length();
      if (r < 1e-5) return;
      radial.multiplyScalar(1 / r);
      // The segment on the barrel's surface on the thumb's side, reaching towards the head.
      const drop = Math.min(len * 0.9, Math.abs(r - radius));
      const ahead = Math.sqrt(Math.max(len * len - drop * drop, 1e-8));
      const to = this.target
        .copy(this.axisA)
        .addScaledVector(D, along + ahead)
        .addScaledVector(radial, radius);
      this.aimBone(bone, seg, this.p, to, 1);
      bone.updateMatrixWorld(true);
    }
  }

  /** Turn `bone` so the direction from `from` to `child` points at `to`, blended by `w`. */
  private aimBone(bone: Object3D, child: Vector3, from: Vector3, to: Vector3, w: number): void {
    const a = this.aimFrom.copy(child).sub(from).normalize();
    const b = this.aimTo.copy(to).sub(from).normalize();
    this.q1.setFromUnitVectors(a, b);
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

  dispose(): void {
    this.model.dispose();
    this.body = null;
    this.hand = null;
  }
}
