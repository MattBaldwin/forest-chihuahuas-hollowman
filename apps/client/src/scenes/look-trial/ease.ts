import { MathUtils, Matrix4, type Object3D, Quaternion, Vector3 } from 'three';
import { aimBone, setWorldRotation } from '../../characters/ik';

/** One arm, from the shoulder down, and the knuckles that say which way its hand lies. */
export interface EasyArm {
  upper: Object3D;
  fore: Object3D;
  hand: Object3D;
  middle: Object3D;
  little: Object3D;
  thumb: Object3D;
}

/** How each part hangs (radians): off straight down, to the front and out to its own side. */
interface Hangs {
  upper: readonly [ahead: number, out: number];
  fore: readonly [ahead: number, out: number];
}
/** Empty: a little bent, the hand beside the thigh. */
const EMPTY: Hangs = { upper: [-0.1, 0.13], fore: [0.26, 0.05] };
/** With a weight in it the arm is longer, and further back: what it holds hangs ahead of it. */
const LOADED: Hangs = { upper: [-0.16, 0.17], fore: [0.04, 0.07] };
/** With a flashlight that is switched off: clear of the shirt's hem and the thigh. */
const LAMP: Hangs = { upper: [0, 0.38], fore: [0.3, 0.12] };
/** Which way what is held points, likewise: a stick, and a flashlight that is switched off. */
const POINTS = { weapon: [0.5, 0.1], lamp: [0.95, 0.06] } as const;
/** So far may a wrist bend to the side for it (radians), and so near may its end come to the ground (m). */
const WRIST = 0.5;
const CLEAR = 0.07;

/** How soon the arms are down once it stands, and up again as it has something to do (1/s). */
const COMES = 5;
const GOES = 11;

/** Now and then it looks round: how often (seconds), for how long, and how far (radians). */
const EVERY = 7.5;
const LOOKS = 2.3;
const FAR = 0.62;

/** How much of the angle at which a flashlight leaves the palm is taken out of it, hanging. */
const CLEARS = 1.15;

/**
 * Standing about (#326): the clip's arms were held away from the body, and a stick lay across the
 * hand like a tray. Here both hang from the shoulders, and what the hand holds hangs from it.
 */
export class Ease {
  /** How much of it there is now (0 to 1). */
  much = 0;
  private readonly arms: readonly EasyArm[];
  private readonly reach = new WeakMap<Object3D, number>();
  private since = 0;

  constructor(arms: readonly EasyArm[]) {
    this.arms = arms;
  }

  /**
   * `stands`: how much of the pose is its to give (0 to 1); none on the move, in a crouch or a blow.
   * `comes`: how soon it is there (1/s).
   */
  step(stands: number, dt: number, fresh: boolean, comes = COMES): void {
    const rate = stands > this.much ? comes : GOES;
    this.much = fresh ? 0 : MathUtils.damp(this.much, stands, rate, dt);
    if (this.much < 1e-3) this.much = 0;
    this.since = this.much > 0.5 ? this.since + dt : 0;
  }

  /** Where the head is on its look round (radians, to the left), and how far the chest goes with it. */
  get looks(): number {
    const n = Math.floor(this.since / EVERY);
    const t = this.since - n * EVERY - (EVERY - LOOKS);
    const goes =
      MathUtils.smoothstep(t, 0, 0.55) * (1 - MathUtils.smoothstep(t, LOOKS - 0.7, LOOKS));
    // Not twice the same: one way, then the other, now further and now less far.
    return goes * FAR * (n % 2 ? -1 : 1) * (0.72 + 0.28 * Math.cos(n * 2.4)) * this.much;
  }

  /** `facing`: the way the chest faces. `ground`: how high the ground is there. */
  pose(facing: number, ground: number): void {
    if (!this.much) return;
    ahead.set(Math.sin(facing), 0, Math.cos(facing));
    for (const [i, arm] of this.arms.entries()) {
      // (To its own side: the left arm's is to the left of where it faces.)
      out.set(ahead.z, 0, -ahead.x).multiplyScalar(i ? -1 : 1);
      this.hang(arm, ground);
    }
  }

  private hang({ upper, fore, hand, middle, little, thumb }: EasyArm, ground: number): void {
    const held = hand.children.find((o) => o.name === 'held-item');
    const lamp = hand.children.find((o) => o.name === 'flashlight');
    const { upper: u, fore: f } = held ? LOADED : lamp ? LAMP : EMPTY;
    for (const [bone, end, to] of [
      [upper, fore, u],
      [fore, hand, f],
    ] as const) {
      bone.getWorldQuaternion(was);
      from.setFromMatrixPosition(bone.matrixWorld);
      tip.setFromMatrixPosition(end.matrixWorld);
      downward(to, way).add(from);
      aimBone(bone, from, tip, way);
      this.share(bone, was);
    }

    // The palm to the thigh, whatever is in it; and that hangs as far as the wrist gives.
    along.copy(middle.position).normalize();
    const own = held ?? lamp;
    // (Not as the hold turned it in the fist a moment ago: the two would answer each other for ever.)
    if (own?.userData.lies) axis.copy(own.userData.lies as Vector3);
    else if (own) axis.set(0, 1, 0).applyQuaternion(own.quaternion);
    else axis.crossVectors(along, thumb.position).cross(along).normalize();
    // Of the hand's own two sides, the palm is the thumb's. (A flashlight's head leaves the palm:
    // its axis doesn't say where that is, but the row of knuckles does.)
    if (own && own === lamp)
      palm.crossVectors(along, tip.copy(middle.position).sub(little.position));
    else palm.crossVectors(along, axis);
    palm.normalize();
    if (palm.dot(thumb.position) < 0) palm.negate();
    across.crossVectors(palm, along).normalize();
    if (across.dot(axis) < 0) across.negate();
    from.setFromMatrixPosition(hand.matrixWorld);
    const fingers = way.copy(from).sub(tip.setFromMatrixPosition(fore.matrixWorld)).normalize();
    if (own) {
      const steep = [...(held ? POINTS.weapon : POINTS.lamp)] as [number, number];
      if (held) {
        const most = Math.max(0.1, (from.y - ground - CLEAR) / this.long(held));
        steep[0] = Math.max(steep[0], Math.acos(Math.min(1, most)));
      }
      // From the way it is to point back to the way the fingers go.
      const between = along.angleTo(axis);
      const now = Math.atan2(fingers.dot(ahead), -fingers.y);
      const wants = steep[0] - between;
      const bend = MathUtils.clamp(wants - now, -WRIST, WRIST);
      downward([now + bend, steep[1]], fingers);
    }
    inward.copy(out).negate().addScaledVector(fingers, out.dot(fingers)).normalize();
    front.crossVectors(inward, fingers);
    if (front.dot(ahead) < 0) front.negate();
    // It leaves the palm a little: laid flat on the thigh, that hand would point it into the leg.
    if (own && own === lamp) {
      const off = CLEARS * Math.atan2(axis.dot(palm), axis.dot(across));
      const [c, n] = [Math.cos(off), Math.sin(off)];
      tip.copy(inward);
      inward.multiplyScalar(c).addScaledVector(front, n);
      front.multiplyScalar(c).addScaledVector(tip, -n);
    }
    // (Both frames turn the same way round, or no rotation takes one to the other.)
    if (mirrored(along, palm, across) !== mirrored(fingers, inward, front)) front.negate();
    basis.makeBasis(fingers, inward, front);
    local.makeBasis(along, palm, across).invert();
    hand.getWorldQuaternion(was);
    setWorldRotation(hand, turn.setFromRotationMatrix(basis.multiply(local)));
    hand.updateMatrixWorld(true);
    this.share(hand, was);
  }

  /** Only as much of it as there is: the rest is what the clip had, `before`. */
  private share(bone: Object3D, before: Quaternion): void {
    if (this.much < 1) {
      bone.getWorldQuaternion(turn);
      setWorldRotation(bone, turn.slerp(before, 1 - this.much));
    }
    bone.updateMatrixWorld(true);
  }

  /** How far what is held reaches from the hand (m). */
  long(held: Object3D): number {
    let long = this.reach.get(held);
    if (long === undefined) {
      long = 0.1;
      held.updateWorldMatrix(true, true);
      const root = tip.setFromMatrixPosition(held.matrixWorld);
      held.traverse((o) => {
        const { geometry } = o as unknown as {
          geometry?: { boundingBox: Box | null; computeBoundingBox(): void };
        };
        if (!geometry) return;
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        const { min, max } = geometry.boundingBox!;
        for (const x of [min.x, max.x])
          for (const y of [min.y, max.y])
            for (const z of [min.z, max.z])
              long = Math.max(
                long!,
                corner.set(x, y, z).applyMatrix4(o.matrixWorld).distanceTo(root),
              );
      });
      // (Whatever its size was then: it is made life-size only once it is in the hand.)
      long /= sized.setFromMatrixScale(held.matrixWorld).y;
      this.reach.set(held, long);
    }
    return long * sized.setFromMatrixScale(held.matrixWorld).y;
  }
}

interface Box {
  min: Vector3;
  max: Vector3;
}
const mirrored = (a: Vector3, b: Vector3, c: Vector3) => corner.crossVectors(a, b).dot(c) < 0;
const [ahead, out, from, tip, way, along, axis, palm, across, inward, front, corner] = Array.from(
  { length: 12 },
  () => new Vector3(),
) as [
  Vector3,
  Vector3,
  Vector3,
  Vector3,
  Vector3,
  Vector3,
  Vector3,
  Vector3,
  Vector3,
  Vector3,
  Vector3,
  Vector3,
];
/** Off straight down by so much to the front and out. */
const downward = ([a, o]: readonly [number, number], to: Vector3) =>
  to
    .set(0, -Math.cos(a) * Math.cos(o), 0)
    .addScaledVector(ahead, Math.sin(a) * Math.cos(o))
    .addScaledVector(out, Math.sin(o));
const sized = new Vector3();
const was = new Quaternion();
const turn = new Quaternion();
const basis = new Matrix4();
const local = new Matrix4();
