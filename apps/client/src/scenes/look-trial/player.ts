import type { Camera, Material, Mesh, Scene, WebGLRenderer } from 'three';
import {
  Bone,
  Color,
  InstancedMesh,
  MathUtils,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PropertyBinding,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { HOLD_TUNING } from '../../characters/flashlight-hold';
import {
  buildGaitClips,
  CROUCH_STANCE,
  type GaitName,
  GAITS,
  type GaitSpec,
  RELAXED_STANCE,
  type StanceSpec,
} from '../../characters/gait';
import type { LoadedPlayerRigs, LoadedRig } from '../../characters/rig-loader';
import { PLAYER_RIGS } from '../../characters/rigs';
import { type Body, readBody, showDetail } from './body';
import { contactFloor, contactShade, dropContactShade } from './contact-shade';
import { T } from './uniforms';
import color from './body-color.ktx2?url';
import relief from './body-normal.ktx2?url';
import url from './body.bin?url';
import { Carriage, type Sole } from './carriage';
import { fitFalls, type Lies } from './falls';
import { fights } from './fighting';
import { underfoot } from './footing';
import { onGuard } from './guard';
import { Rising, waysUp } from './rising';
import { loadPaint, type Paint, paintedMaterial } from './painted';

/** Standing at ease: weight on one leg, the other knee loose, shoulders tired, an elbow bent. */
const AT_EASE: StanceSpec = {
  ...RELAXED_STANCE,
  knee: 0.2,
  shift: 0.074,
  sway: 0.02,
  ahead: 0.07,
  pelvisRoll: 0.125,
  counter: 0.16,
  stanceWidth: 0.115,
  step: 0.14,
  toeOut: [0.1, 0.34],
  shoulderDrop: 0.09,
  armSpread: -0.02,
  elbow: 0.52,
  // Outward, or what the hand holds points across the leg.
  forearmIn: -0.8,
  fingerCurl: 0.85,
};

/** Crouched and still: low enough to hide behind a fern, the arms held in over the knees. */
const LOW: StanceSpec = {
  ...CROUCH_STANCE,
  name: 'StanceLow',
  knee: 2.14,
  lean: 1,
  pelvisLean: 0.55,
  armSpread: 0,
  armCarry: 0.42,
  elbow: 1.25,
  forearmIn: 0.4,
};
/** Its right arm: what that holds points ahead and clear of the head; it stood upright beside the ear. */
const READY: StanceSpec = {
  ...LOW,
  name: 'StanceLowRight',
  armCarry: 0.5,
  elbow: 0.8,
  forearmIn: 0.1,
};
const RIGHT_ARM = /^(UpperArm|LowerArm|Hand|Index|Middle|Ring|Pinky|Thumb)\d*R\./;

/**
 * How the trial's body moves above the hips, over the game's own gaits: the chest turns against the
 * pelvis and the free arm swings from the shoulder. Speed, cadence and foot planting stay the game's.
 * Only the crouch changes its step: short, low and even, with both knees well clear of the ground.
 */
const BEARING = {
  walk: {
    pelvisYaw: 0.12,
    chestYaw: 0.23,
    sway: 0.026,
    bob: 0.017,
    plantCentre: -0.02,
    heelStrike: 0.58,
    flatAt: 0.24,
    armSwing: 0.4,
    elbow: 0.32,
    elbowSwing: 0.1,
  },
  jog: {
    chestYaw: 0.24,
    lean: 0.2,
    armSwing: 0.5,
    armCarry: -0.12,
    elbow: 1.25,
    elbowSwing: 0.2,
    armCross: 0.08,
    fingerCurl: 1.2,
  },
  run: {
    duty: 0.22,
    bob: 0.034,
    chestYaw: 0.42,
    lean: 0.4,
    armSwing: 0.8,
    armCarry: -0.1,
    elbow: 1.62,
    elbowSwing: 0.16,
    armCross: 0.16,
    fingerCurl: 1.2,
  },
  sneak: {
    cadence: 160,
    stanceWidth: 0.118,
    duty: 0.58,
    pelvisDrop: 0.336,
    bob: 0.005,
    lean: 1.24,
    pelvisLean: 0.48,
    headLean: 0.2,
    plantCentre: 0.15,
    kneesOut: 0.1,
    toeOff: 0.38,
    heelKick: 0,
    swingLift: 0.06,
    chestYaw: 0.14,
    armSwing: 0.16,
    armCarry: 0.3,
    elbow: 1.15,
    elbowSwing: 0.1,
    armSpread: 0,
    forearmIn: 0.3,
  },
} satisfies Partial<Record<GaitName, Partial<GaitSpec>>>;

/** How the game's hold (`HOLD_TUNING`) carries the flashlight: deep in this hand, square across the palm. */
export const GRIP = {
  gripBack: 0.245,
  gripDepth: 0.26,
  gripAt: 0.053,
  barrelTilt: 0.5,
  offPalm: 0.4,
  // At a run the wrist gives more, which brings the forearm up level and the fist to the chest.
  forearm: {
    ...HOLD_TUNING.forearm,
    // It leans out from the elbow, or from behind the player's own ribs hide the hand and the light.
    get inward(): number {
      const [run, sprint] = [holder()?.running() ?? 0, holder()?.carriage()?.sprints ?? 0];
      return -(0.85 - 0.25 * run - 0.4 * sprint);
    },
    get slack(): number {
      // (Read as the hold begins to pose the arm, and only then.)
      for (const carry of holder()?.carriage()?.carries ?? []) carry.posing();
      // (All of it at a sprint only. Below that, and in a crouch, whose bent elbows look like a run,
      // the forearm goes down instead: the hand hung off its end at a sharp angle.)
      const run = 0.02 * (holder()?.running() ?? 0) + 0.4 * (holder()?.carriage()?.sprints ?? 0);
      return 0.5 + run * (1 - (holder()?.carriage()?.crouched ?? 0));
    },
  },
  // The hold keeps the arm still. Here it gives with the arm swing of the clip it covers, damped.
  upper: {
    ...HOLD_TUNING.upper,
    // Wider as it goes back, past the hip, and round it when a turn to the left leaves the chest behind.
    get out(): number {
      const back = MathUtils.smoothstep(-(holder()?.swing() ?? 0), -0.18, 0.35);
      const run = holder()?.running() ?? 0;
      return (
        0.4 -
        // (Standing about, nearer to the body.)
        0.05 * (holder()?.carriage()?.near ?? 0) +
        0.1 * run +
        0.42 * back * (1 - run) +
        2.2 * MathUtils.smoothstep(holder()?.trails() ?? 0, 0.14, 0.7)
      );
    },
    get forward(): number {
      const run = holder()?.running() ?? 0;
      const least = -0.45 + 0.2 * run;
      return 0.2 + 0.3 * run + PUMP * Math.max(least, holder()?.swing() ?? 0);
    },
  },
};
/** How far the flashlight arm goes with the clip's swing, whose own arms stay low at a run. */
const PUMP = 1.35;
/**
 * Whose arm that is: the body the hold is posing now. (Once it was the last player dressed. Another
 * of them, lying where they fell or standing in the warm-up, then steered this one's arm: after
 * waking at camp it stood out level, for good.)
 */
const holder = (): FistSkeleton | null => {
  const carriage = Carriage.asked;
  if (!carriage) return null;
  let own = skeletons.get(carriage);
  if (!own) {
    carriage.parent?.traverse((o) => {
      const { skeleton } = o as SkinnedMesh;
      if (skeleton instanceof FistSkeleton) own = skeleton;
    });
    if (own) skeletons.set(carriage, own);
  }
  return own ?? null;
};
const skeletons = new WeakMap<Carriage, FistSkeleton>();

/**
 * The right hand closed on that barrel: a pose fitted to this hand and this prop, so that all of each
 * finger lies against it and not only the tip. Each finger's three bones, as turns (x, y, z, w) from
 * the open hand of the rest pose. The free hand is the same, mirrored and half open.
 */
type Closed = Record<string, readonly (readonly [number, number, number, number])[]>;
const FIST: Closed = {
  Thumb: [
    [0.03, -0.493, 0.065, 0.867],
    [0.071, -0.547, 0.098, 0.828],
    [-0.319, 0.792, -0.285, -0.436],
  ],
  Index: [
    [0.052, 0.003, 0.635, 0.771],
    [0.052, 0.003, 0.634, 0.771],
    [0.053, 0.003, 0.653, 0.756],
  ],
  Middle: [
    [-0.002, -0.001, 0.71, 0.704],
    [-0.002, -0.001, 0.73, 0.683],
    [-0.002, -0.0, 0.992, 0.123],
  ],
  Ring: [
    [-0.123, -0.014, 0.748, 0.652],
    [-0.141, -0.011, 0.856, 0.498],
    [-0.162, 0.0, 0.987, -0.012],
  ],
  Pinky: [
    [-0.175, -0.0, 0.586, 0.791],
    [-0.274, -0.0, 0.917, 0.289],
    [-0.276, -0.0, 0.922, 0.272],
  ],
};

/** The same round a branch: thicker, and it lies elsewhere in the palm. */
const HANDLE: Closed = {
  Thumb: [
    [0.435, 0.053, -0.279, 0.855],
    [0.41, 0.127, -0.257, 0.866],
    [0.474, -0.091, -0.316, 0.817],
  ],
  Index: [
    [0.032, -0.001, 0.422, 0.906],
    [0.06, -0.001, 0.782, 0.62],
    [0.074, -0.0, 0.962, 0.264],
  ],
  Middle: [
    [-0.002, -0.002, 0.633, 0.774],
    [-0.002, -0.001, 0.862, 0.506],
    [-0.002, 0.0, 0.997, -0.074],
  ],
  Ring: [
    [-0.106, 0.001, 0.75, 0.653],
    [-0.116, 0.001, 0.826, 0.551],
    [-0.133, 0.0, 0.944, 0.302],
  ],
  Pinky: [
    [-0.221, -0.001, 0.738, 0.638],
    [-0.24, -0.0, 0.8, 0.55],
    [-0.241, -0.0, 0.806, 0.54],
  ],
};

/** The fist of a hand that holds nothing: the fingers rolled up into the palm, the thumb across them. */
const EMPTY: Closed = {
  Thumb: [
    [0.036, -0.237, 0.065, 0.969],
    [-0.117, -0.527, 0.073, 0.839],
    [-0.376, -0.751, -0.271, 0.471],
  ],
  Index: [
    [0.047, 0.0, 0.674, 0.737],
    [0.07, 0.0, 0.997, -0.026],
    [0.06, 0.0, 0.864, -0.5],
  ],
  Middle: [
    [0.0, 0.0, 0.682, 0.731],
    [0.0, 0.0, 0.999, -0.044],
    [0.0, 0.0, 0.843, -0.537],
  ],
  Ring: [
    [-0.061, 0.0, 0.692, 0.719],
    [-0.087, 0.0, 0.994, -0.061],
    [-0.074, 0.0, 0.84, -0.537],
  ],
  Pinky: [
    [-0.121, 0.0, 0.684, 0.719],
    [-0.173, 0.0, 0.983, -0.052],
    [-0.148, 0.0, 0.84, -0.522],
  ],
};
/** From loose to that is up to 250 degrees: blended from step to step, or the fingers shrink on the way. */
const STEPS = 8;

/** How far each finger of the free hand is closed: a hand at rest curls more towards the little finger. */
const LOOSE: Record<string, number> = {
  Thumb: 0.34,
  Index: 0.3,
  Middle: 0.38,
  Ring: 0.45,
  Pinky: 0.5,
};

/** The player's skeleton as the sculpt wears it: the game moves the hands, `FIST` closes them. */
class FistSkeleton extends Skeleton {
  private readonly fist: {
    hand: number;
    bone: number;
    closed: Matrix4;
    tight: Matrix4;
    full: Matrix4;
    handle: Matrix4;
    /** From `closed` to the empty fist. */
    clench: Matrix4[];
  }[] = [];

  constructor(bones: Bone[], inverses: Matrix4[]) {
    super(bones, inverses);
    const rest = (i: number) =>
      new Vector3().setFromMatrixPosition(new Matrix4().copy(inverses[i]!).invert());
    for (const side of ['R', 'L']) {
      const hand = this.find(`Hand${side}`);
      for (const [finger, turns] of Object.entries(FIST)) {
        const chain = turns.map((_, k) => this.find(`${finger}${k + 2}${side}`));
        if (hand < 0 || chain.includes(-1)) throw new Error(`The player has no ${finger}`);
        const mirrored = ([x, y, z, w]: Closed[string][number]) =>
          side === 'L' ? new Quaternion(x, -y, -z, w) : new Quaternion(x, y, z, w);
        const chained = (own: Quaternion[]) => {
          const at = rest(chain[0]!);
          return own.map((turn, k) => {
            const closed = new Matrix4().makeRotationFromQuaternion(turn);
            closed.setPosition(at.clone().sub(rest(chain[k]!).applyMatrix4(closed)));
            if (chain[k + 1] !== undefined) at.copy(rest(chain[k + 1]!)).applyMatrix4(closed);
            return closed;
          });
        };
        // (Only the left hand hangs half open. The right one keeps its grip, whatever it holds.)
        const half = (much: number, own: Closed[string]) =>
          own.map((turn) => {
            const all = mirrored(turn);
            return side === 'L' ? all.slerp(new Quaternion(), 1 - much) : all;
          });
        const close = (much: number, own = turns) => chained(half(much, own));
        // Each joint against the one before it: never more than half a turn, so the way is clear.
        const joints = (own: Quaternion[]) =>
          own.map((turn, k) => (k ? own[k - 1]!.clone().invert().multiply(turn) : turn.clone()));
        const from = joints(half(LOOSE[finger]!, turns));
        const to = joints(EMPTY[finger]!.map((turn) => mirrored(turn).normalize()));
        const clench = Array.from({ length: STEPS + 1 }, (_, step) => {
          const sum = new Quaternion();
          return chained(
            from.map((turn, k) => sum.multiply(turn.clone().slerp(to[k]!, step / STEPS)).clone()),
          );
        });
        const loose = close(LOOSE[finger]!);
        const tight = close(LOOSE[finger]! + 0.62);
        const full = close(1);
        const handle = close(1, HANDLE[finger]!);
        chain.forEach((bone, k) =>
          this.fist.push({
            hand,
            bone,
            closed: loose[k]!,
            tight: tight[k]!,
            full: full[k]!,
            handle: handle[k]!,
            clench: clench.map((step) => step[k]!),
          }),
        );
      }
    }
  }

  /**
   * The items' own colours were chosen under the studio's lamps. Under this place's trees the side
   * away from the sun went black, so whatever isn't metal is a shade paler in the hand.
   */
  private lift(): void {
    const held = this.bones[this.fist[0]!.hand]!.children.find((own) => own.name === 'held-item');
    if (held === this.lifted) return;
    this.lifted = held;
    held?.traverse((part) => {
      for (const own of [(part as Mesh).material ?? []].flat())
        if (own instanceof MeshStandardMaterial && !own.metalnessMap && own.metalness < 0.5)
          own.color.multiply(PALER);
    });
  }
  private lifted: Object3D | undefined;

  private find(name: string): number {
    return this.bones.findIndex((b) => b.name.replace('.', '') === name);
  }

  /** The hand the flashlight is in: the left one while the right holds a weapon (#310). */
  private lit(): 'L' | 'R' {
    return holds(this.bones[this.find('HandL')]!, 'flashlight') ? 'L' : 'R';
  }

  /** How far forward of hanging that upper arm is in the clip (a tangent), before the hold. */
  swing(): number {
    const at = (name: string, out: Vector3) =>
      out.setFromMatrixPosition(this.bones[this.find(name)]!.matrixWorld);
    const shoulder = at('UpperArmR', arm.from);
    const forward = at('UpperArmL', arm.across).sub(shoulder).setY(0).normalize();
    forward.set(-forward.z, 0, forward.x);
    const down = this.carriage()!.hangs[this.lit()];
    return Math.max(-0.7, Math.min(0.7, down.dot(forward) / Math.max(0.05, -down.y)));
  }

  /** What carries the body these bones are of. */
  carriage(): Carriage | undefined {
    for (let up: Object3D | null = this.bones[0]!; up && !this.carrier; up = up.parent)
      this.carrier = up.children.find((own): own is Carriage => own instanceof Carriage);
    return this.carrier;
  }
  private carrier: Carriage | undefined;

  /** How far that shoulder is still behind where the character faces, after a turn (radians). */
  trails(): number {
    const at = (name: string, out: Vector3) =>
      out.setFromMatrixPosition(this.bones[this.find(name)]!.matrixWorld);
    const line = at('UpperArmL', arm.across).sub(at('UpperArmR', arm.from));
    const e = this.carriage()!.parent!.matrixWorld.elements;
    // The line from the right shoulder to the left, against the model's own.
    const right = Math.atan2(line.x * e[8]! + line.z * e[10]!, line.x * e[0]! + line.z * e[2]!);
    return this.carriage()!.widens(this.lit() === 'R' ? right : -right);
  }

  /** 0 with the arms hanging, 1 with the free elbow bent as it is at a run. */
  running(): number {
    const at = (name: string, out: Vector3) =>
      out.setFromMatrixPosition(this.bones[this.find(name)]!.matrixWorld);
    const elbow = at('LowerArmL', arm.to);
    const up = at('UpperArmL', arm.from).sub(elbow);
    return MathUtils.smoothstep(
      Math.PI - up.angleTo(at('HandL', arm.across).sub(elbow)),
      0.75,
      1.3,
    );
  }

  override clone(): this {
    // Cloned for a character; the copy is then given that character's own bones.
    return new FistSkeleton(this.bones, this.boneInverses) as this;
  }

  override update(): void {
    super.update();
    const matrices = this.boneMatrices as Float32Array;
    this.lift();
    // At a run the free hand half closes, and in a fight it is a fist.
    const run = this.running();
    const fight = MathUtils.clamp(this.carriage()?.fight ?? 0, 0, 1) * STEPS;
    const step = Math.min(STEPS - 1, Math.floor(fight));
    for (const { hand, bone, closed, tight, full, handle, clench } of this.fist) {
      // With a weapon in the right hand the flashlight is in the left (#310), which then holds it.
      if (holds(this.bones[hand]!, 'flashlight')) part.copy(full);
      else if (holds(this.bones[hand]!, 'held-item')) part.copy(handle);
      else {
        // Between two poses this near each other, a straight blend of the matrices is off by a few per cent.
        blend(clench[step]!, clench[step + 1]!, fight - step, part);
        blend(closed, tight, run, ran);
        blend(ran, part, Math.min(1, fight), part);
      }
      moved
        .fromArray(matrices, hand * 16)
        .multiply(part)
        .toArray(matrices, bone * 16);
    }
  }
}
/** How much paler: warmer too, or by the moon bark is slate. */
const PALER = new Color(3.3, 2.6, 1.9);
const holds = (hand: Object3D, what: string) => hand.children.some((own) => own.name === what);
const moved = new Matrix4();
const part = new Matrix4();
const ran = new Matrix4();
const blend = (a: Matrix4, b: Matrix4, k: number, out: Matrix4) =>
  a.elements.forEach((v, i) => (out.elements[i] = v + (b.elements[i]! - v) * k));
const arm = { from: new Vector3(), to: new Vector3(), across: new Vector3() };

/** Draws the right one of the sculpt's models. A class, because each character is a clone. */
export class BodyMesh extends SkinnedMesh {
  override onBeforeRender(_renderer: WebGLRenderer, _scene: Scene, camera: Camera): void {
    showDetail(this, this.geometry, camera);
  }
  override onBeforeShadow(): void {
    showDetail(this, this.geometry, null);
  }
  /** Whoever draws the same shape next (a faded body's depth) gets one that is meant to be seen. */
  override onAfterShadow(): void {
    this.geometry.setDrawRange(0, this.geometry.userData.full as number);
  }
}

/** How fast the dark under a boot comes as it lands and goes as it lifts (shares a second). */
const [LANDS, LIFTS] = [7, 6];
/** How fast the feet of a gait count as moving apart (metres a second): no step takes long enough. */
const PARTS = 0.25;

/**
 * A dark patch under each boot, on the contact shadows' own program: the game's one soft shadow lies
 * under the whole body, and the feet seem to float on it. It goes as the boot lifts.
 *
 * By day two more join the boots to the body's shadow: in the sun's map a leg is two or three points
 * wide and blurs away. Without that map (Low) another stands in for the body's. The last lies under
 * whoever lies or sits on the ground: the game's own is under the feet, and the rest seemed to float.
 */
export class Soles extends InstancedMesh {
  private feet: Object3D[] = [];
  private trunk: Object3D[] = [];
  /** Where each boot stands, and how high its ankle is over the ground there. */
  private readonly casts = [new Vector3(), new Vector3()] as const;

  constructor() {
    const dark = contactShade();
    super(new PlaneGeometry().rotateX(-Math.PI / 2), dark, 6);
    // Each character is given copies of its materials, but a copy loses its shader and would be a
    // program of its own. So this one stays, and shares the contact shadows' program.
    Object.defineProperty(this, 'material', { get: () => dark, set: () => {} });
    // Nor does it throw a shadow, though every part of a character is told to: it is one.
    Object.defineProperty(this, 'castShadow', { get: () => false, set: () => {} });
    for (let i = 0; i < this.count; i++) {
      this.setMatrixAt(i, sole.makeScale(0, 0, 0));
      this.setColorAt(i, shade.setScalar(0));
    }
    this.frustumCulled = false;
    this.renderOrder = -1;
  }
  override clone(): this {
    return new Soles() as this;
  }
  override raycast(): void {}
  /** Whether the sun draws shadows of its own (all but Low). */
  private mapped = true;
  private there = 1;
  /** How dark each boot's own patch is (0 to 1), and how far apart the two count as standing (m). */
  private readonly dark = [1, 1];
  private apart = 0;
  /** In a sneak the shade under the body keeps its size (m): it grew and shrank with every step. */
  private tread = 0;
  private carriage: Carriage | null = null;
  private asked = -1;
  override onBeforeRender = (renderer: WebGLRenderer): void => {
    this.mapped = renderer.shadowMap.enabled;
  };
  /** The bones are posed and placed by now: this comes after them among the model's children. */
  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    if (!this.feet.length) {
      const find = (name: string) =>
        this.parent?.getObjectByName(PropertyBinding.sanitizeNodeName(name)) ?? [];
      this.feet = ['Foot.L', 'Foot.R'].flatMap(find);
      this.trunk = ['Hips', 'Neck'].flatMap(find);
      this.carriage = (this.parent?.getObjectByName('Carriage') as Carriage | undefined) ?? null;
    }
    const low = this.carriage?.crouched ?? 0;
    contactFloor(T.ltDay.value);
    this.matrixWorld.identity();
    // Someone who fades takes the dark under the feet along (`CharacterView.setOpacity`).
    this.there = (this.parent?.userData.opacity as number | undefined) ?? 1;
    const t = performance.now() / 1000;
    const dt = MathUtils.clamp(t - this.asked, 0, 0.1);
    const fresh = this.asked < 0 || t - this.asked > 0.5;
    this.asked = t;
    /** From what it was, no faster than that (a second). */
    const follow = (was: number, to: number, up: number, off = up) =>
      fresh ? to : was + MathUtils.clamp(to - was, -off * dt, up * dt);
    let down = 1;
    this.feet.forEach((foot, i) => {
      ankle.setFromMatrixPosition(foot.matrixWorld);
      toes.set(0, 1, 0).transformDirection(foot.matrixWorld);
      const high = ankle.y - underfoot(ankle.x, ankle.z);
      // With the heel up they stand on the ball of the foot: the shade goes there, and is shorter.
      const heel = MathUtils.smoothstep(high, 0.13, 0.25);
      const ball = ankle.y + toes.y * 0.13 - underfoot(ankle.x, ankle.z);
      const near = 1 - MathUtils.smoothstep(Math.min(high - 0.1, ball - 0.03), 0.05, 0.2);
      const off = MathUtils.clamp(Math.min(high - 0.1, ball - 0.03), 0, 0.2);
      toes.setY(0).normalize();
      const on = MathUtils.lerp(0.055, 0.12, heel);
      const x = ankle.x + toes.x * on;
      const z = ankle.z + toes.z * on;
      const slope = (dx: number, dz: number) =>
        (underfoot(x - dx, z - dz) - underfoot(x + dx, z + dz)) / 0.3;
      up.set(slope(0.15, 0), 1, slope(0, 0.15)).normalize();
      tilt.setFromUnitVectors(Object3D.DEFAULT_UP, up);
      tilt.multiply(yaw.setFromAxisAngle(Object3D.DEFAULT_UP, Math.atan2(toes.x, toes.z)));
      ankle.set(x, underfoot(x, z) + 0.016, z);
      this.setMatrixAt(
        i,
        sole.compose(
          ankle,
          tilt,
          up.set(0.24, 1, MathUtils.lerp(0.44, 0.3, heel)).multiplyScalar(1 + 1.6 * off),
        ),
      );
      // The higher the wider and the paler, as any shadow; never as dark as under one that stands.
      // (Down in a sneak a boot is never far off the ground: some of its shade stays.)
      const pales = near / (1 + 1.6 * off) ** 2;
      this.dark[i] = follow(this.dark[i]!, pales, LANDS, LIFTS);
      this.setColorAt(i, shade.setScalar(0.62 * this.dark[i]! * this.there));
      down = Math.min(down, near);
      this.casts[i]!.set(x, high, z);
      if (i) middle.set((middle.x + x) / 2, 0, (middle.z + z) / 2);
      else middle.set(x, 0, z);
    });
    // A leg's shadow stays when its boot lifts, and slides off from the sun. Where the two cross, step
    // after step, they are no darker than one.
    const sun = T.ltSunDir.value;
    const [a, b] = this.casts;
    // The soft shadow under the whole body gives way when both stand far apart, and sooner with one of
    // them in the air: its middle is halfway to that one, where nobody stands (`CharacterView.footprint`).
    // Only for a stance that lasts, though: in every step of a gait they pass that far apart, and it
    // blinked, step for step.
    const wide = Math.hypot(a.x - b.x, a.z - b.z) * (1.5 - 0.5 * down);
    const strikes = this.parent !== null && fights(this.parent) > 0;
    this.apart = follow(this.apart, wide, strikes ? 6 : PARTS, 3);
    const spread = Math.hypot(a.x - b.x, a.z - b.z) / 2 + 0.13;
    this.tread = follow(this.tread, spread, 0.8, 0.03);
    if (this.parent)
      Object.assign(this.parent.userData, { stance: this.apart, tread: this.tread, low });
    const apart = Math.abs((a.x - b.x) * sun.z - (a.z - b.z) * sun.x) / Math.hypot(sun.x, sun.z);
    const alone = MathUtils.lerp(0.6, 1, MathUtils.smoothstep(apart, 0, STREAKS.leg.wide * 0.8));
    this.casts.forEach(({ x, y, z }, i) => {
      const off = MathUtils.clamp(y - 0.1, 0, 0.5) * 2;
      toes.set(-sun.x, 0, -sun.z).normalize().multiplyScalar(off);
      const down = 1 - MathUtils.smoothstep(y, 0.5, 1.2);
      this.streak(i + 2, x + toes.x, z + toes.z, STREAKS.leg, alone * down);
    });
    this.streak(4, middle.x, middle.z, STREAKS.body, this.mapped ? 0 : 1);
    if (this.trunk.length === 2) this.under(5, this.trunk[0]!, this.trunk[1]!);
    this.instanceMatrix.needsUpdate = true;
    this.instanceColor!.needsUpdate = true;
  }

  /** A patch from the seat to the shoulders, as far as they are down on the ground. */
  private under(i: number, hips: Object3D, neck: Object3D): void {
    ankle.setFromMatrixPosition(hips.matrixWorld);
    toes.setFromMatrixPosition(neck.matrixWorld);
    const down = 1 - MathUtils.smoothstep(ankle.y - underfoot(ankle.x, ankle.z), 0.2, 0.45);
    // (Struck down they lie in the game's own shade already: one on the other was a black hole.)
    const alone = 1 - ((this.parent?.userData.lies as number | undefined) ?? 0);
    this.setColorAt(i, shade.setScalar(0.75 * down * alone * this.there));
    if (!down) return;
    const [dx, dz] = [toes.x - ankle.x, toes.z - ankle.z];
    const long = Math.hypot(dx, dz) + 1.1;
    const [x, z] = [ankle.x + dx / 2, ankle.z + dz / 2];
    const yawed = Math.atan2(dx, dz);
    const [cos, sin] = [Math.cos(yawed), Math.sin(yawed)];
    const at = (across: number, along: number) =>
      underfoot(x + cos * across + sin * along, z - sin * across + cos * along);
    const slope = (at(0, long * 0.4) - at(0, -long * 0.4)) / (long * 0.8);
    // Raised until the ground, sculpted finer than it, no longer stands through.
    const level = at(0, 0);
    let over = 0;
    for (const across of [-0.6, -0.3, 0, 0.3, 0.6])
      for (const along of [-0.4, -0.2, 0, 0.2, 0.4])
        over = Math.max(over, at(across, along * long) - level - along * long * slope);
    ankle.set(x, level + Math.min(over, 0.08) + 0.014, z);
    tilt.setFromAxisAngle(Object3D.DEFAULT_UP, yawed);
    tilt.multiply(yaw.setFromAxisAngle(ACROSS, -Math.atan(slope)));
    this.setMatrixAt(i, sole.compose(ankle, tilt, up.set(1.5, 1, long)));
  }

  /** A long patch on the ground, away from the sun: from `from` to `to` metres off. */
  private streak(i: number, x: number, z: number, own: Streak, share: number): void {
    const sun = T.ltSunDir.value;
    toes.set(-sun.x, 0, -sun.z).normalize();
    const mid = (own.from + own.to) / 2;
    const long = own.to - own.from;
    const at = (d: number) => underfoot(x + toes.x * d, z + toes.z * d);
    const [near, far] = [at(own.from), at(own.to)];
    ankle.set(x + toes.x * mid, Math.max(at(mid), (near + far) / 2) + 0.012, z + toes.z * mid);
    // Level across, and along as the ground goes.
    tilt.setFromAxisAngle(Object3D.DEFAULT_UP, Math.atan2(toes.x, toes.z));
    tilt.multiply(yaw.setFromAxisAngle(ACROSS, -Math.atan2(far - near, long)));
    this.setMatrixAt(i, sole.compose(ankle, tilt, up.set(own.wide, 1, long)));
    this.setColorAt(i, shade.setScalar(own.dark * share * T.ltDay.value * this.there));
  }
}

interface Streak {
  readonly from: number;
  readonly to: number;
  readonly wide: number;
  readonly dark: number;
}
/** With the sun 26 degrees up a shadow is twice as long as what throws it. */
const STREAKS = {
  leg: { from: -0.25, to: 1.7, wide: 0.34, dark: 0.5 },
  body: { from: 0.7, to: 3.9, wide: 0.85, dark: 0.55 },
} as const satisfies Record<string, Streak>;
const ACROSS = new Vector3(1, 0, 0);
const middle = new Vector3();
const sole = new Matrix4();
const shade = new Color();
const ankle = new Vector3();
const toes = new Vector3();
const up = new Vector3();
const tilt = new Quaternion();
const yaw = new Quaternion();

/**
 * Gives a hidden body's finger skin to the hand and its shoes to the shins. The flashlight's grip is
 * laid out from the middle of every skin on each finger bone, and the character stands on the lowest
 * skin of each foot, so what isn't drawn would open the hand and lift the boots off the ground.
 */
function dropEnds(mesh: SkinnedMesh): void {
  const { bones } = mesh.skeleton;
  const to = bones.map((bone) => {
    if (/^(Foot|Toe|Ball)/i.test(bone.name))
      return bones.findIndex(
        (b) => /^LowerLeg|^Shin|^Calf/i.test(b.name) && b.name.at(-1) === bone.name.at(-1),
      );
    if (!/^(Thumb|Index|Middle|Ring|Pinky)/.test(bone.name)) return -1;
    return bones.findIndex((b) => /^Hand/.test(b.name) && b.name.at(-1) === bone.name.at(-1));
  });
  const geometry = mesh.geometry.clone();
  const joints = geometry.getAttribute('skinIndex').clone();
  for (let i = 0; i < joints.count; i++)
    for (let k = 0; k < 4; k++) {
      const bone = to[joints.getComponent(i, k)] ?? -1;
      if (bone >= 0) joints.setComponent(i, k, bone);
    }
  geometry.setAttribute('skinIndex', joints);
  mesh.geometry = geometry;
}

/**
 * Hides a model's own body. What measures it still can; its name goes, or the character's appearance
 * would show it again, and what is cut off or fades would show it too.
 */
export function putAway(source: Object3D): void {
  source.traverse((o) => {
    if (!(o as Mesh).isMesh) return;
    o.layers.disableAll();
    o.visible = false;
    o.name = `old-${o.name}`;
    if ((o as SkinnedMesh).isSkinnedMesh) dropEnds(o as SkinnedMesh);
  });
}

/**
 * What hangs loose on the body: joints beside the game's own, for the picture only. Where each
 * turns, in the model's rest pose, and the game's bone that carries it. `Carriage` moves them.
 */
const LOOSE_ENDS = {
  Pack: { on: 'Chest', at: [0, 1.42, -0.06] },
  'Hem.L': { on: 'UpperLeg.L', at: [0.05, 1.06, 0.01] },
  'Hem.R': { on: 'UpperLeg.R', at: [-0.05, 1.06, 0.01] },
  Tail: { on: 'Hips', at: [0, 1.06, 0] },
} as const;

/** Gives a model in its rest pose the joints that hang loose. */
export function looseEnds(source: Object3D): void {
  for (const [name, { on, at }] of Object.entries(LOOSE_ENDS)) {
    const end = new Bone();
    end.name = PropertyBinding.sanitizeNodeName(name);
    const parent = source.getObjectByName(PropertyBinding.sanitizeNodeName(on))!;
    parent.add(end);
    end.position.copy(parent.worldToLocal(source.localToWorld(new Vector3(...at))));
    // Square to the model, whichever way the bone that carries it lies.
    end.quaternion.copy(parent.getWorldQuaternion(new Quaternion()).invert());
    end.quaternion.multiply(source.getWorldQuaternion(new Quaternion()));
    end.updateMatrixWorld(true);
  }
}

/** Heel and ball of each foot of a model that stands in its rest pose. */
export function solesOf(source: Object3D): Sole[] {
  return ['Foot.L', 'Foot.R'].map((name) => {
    const foot = source.getObjectByName(PropertyBinding.sanitizeNodeName(name))!;
    const from = new Vector3().setFromMatrixPosition(foot.matrixWorld).setY(0);
    const along = new Vector3().setFromMatrixColumn(foot.matrixWorld, 1).setY(0).normalize();
    const at = (d: number) => foot.worldToLocal(from.clone().addScaledVector(along, d));
    return [at(-0.05), at(0.12)];
  });
}

/** How its joints give once it is down, for the thumb not to stand up (radians). */
const LIES: Lies = {
  'UpperArm.L': [-0.05],
  'UpperArm.R': [0.07, 0.04],
  'LowerArm.R': [0.13, 0.27],
  'Hand.R': [-0.16, 0.24],
};

/** The game's own clips, with the trial's bearing. */
export function trialClips(from: LoadedRig): LoadedRig['clips'] {
  const rig = PLAYER_RIGS.FEMININE;
  const bearing = Object.entries(BEARING) as [keyof typeof BEARING, Partial<GaitSpec>][];
  const built = buildGaitClips(
    from.source,
    bearing.map(([name, own]): GaitSpec => ({ ...GAITS[name], ...own })),
    {
      scale: rig.scale,
      ...(from.neutral ? { neutral: from.neutral } : {}),
      riders: rig.animations?.withHip ?? [],
      armSpread: rig.armSpread ?? 0,
      stances: [AT_EASE, LOW, READY],
    },
  );
  const made = (name: string) => {
    const clip = built.find((c) => c.name === name);
    if (!clip) throw new Error(`No clip ${name}`);
    return clip;
  };
  const low = made(LOW.name);
  const right = new Map(made(READY.name).tracks.map((t) => [t.name, t]));
  low.tracks = low.tracks.map((t) => (RIGHT_ARM.test(t.name) ? right.get(t.name)! : t));
  return {
    ...from.clips,
    idle: made(AT_EASE.name),
    walk: made(GAITS.walk.name),
    run: made(GAITS.jog.name),
    sprint: made(GAITS.run.name),
    crouchIdle: low,
    crouchWalk: made(GAITS.sneak.name),
  };
}

/** The sculpt, bound to the bones of a model in its rest pose, its loose ends among them. */
export function skinOn(source: Object3D, body: Body, material: Material): BodyMesh {
  const root = new Matrix4().copy(source.matrixWorld).invert();
  const bones = body.joints.map((name) => {
    const bone = source.getObjectByName(PropertyBinding.sanitizeNodeName(name));
    if (!bone) throw new Error(`The player has no bone ${name}`);
    return bone as Bone;
  });
  const inverses = bones.map((b) => new Matrix4().multiplyMatrices(root, b.matrixWorld).invert());
  const mesh = new BodyMesh(body.geometry, material);
  mesh.name = 'TrialPlayer';
  mesh.frustumCulled = false;
  mesh.bind(new FistSkeleton(bones, inverses), new Matrix4());
  return mesh;
}

/** The paint of the player, and of what the player wears: alike, so that one program draws both. */
export const playerMaterial = (paint: Paint): Material =>
  paintedMaterial(paint, { rim: 1, roughness: 0.92 }, 1, undefined, 1);

/**
 * Puts the sculpted player on the game's own skeleton (#315): the same bones, clips, ground
 * contact and hand holds, so nothing about how the character moves changes. The old body stays in
 * the model (contact and clearance read it) but isn't drawn.
 */
export class TrialPlayer {
  private readonly materials: Material[] = [];
  private readonly body: Body;
  private readonly paint: Paint;
  private readonly grip = { ...HOLD_TUNING };

  private constructor(body: Body, paint: Paint) {
    this.body = body;
    this.paint = paint;
  }

  static async load(): Promise<TrialPlayer> {
    const [response, paint] = await Promise.all([fetch(url), loadPaint(color, relief)]);
    if (!response.ok) throw new Error(`Player body: ${response.status}`);
    return new TrialPlayer(readBody(await response.arrayBuffer()), paint);
  }

  dress(rigs: LoadedPlayerRigs): LoadedPlayerRigs {
    Object.assign(HOLD_TUNING, GRIP);
    const material = playerMaterial(this.paint);
    material.name = 'trial-player';
    // A real copy for each character, to fade by itself: with one for all, a friend who faded near
    // the camera took the player with them (#310). The same key, so the same program.
    material.clone = (() => {
      const copy = Object.getPrototypeOf(material).clone.call(material) as typeof material;
      copy.onBeforeCompile = material.onBeforeCompile;
      copy.customProgramCacheKey = material.customProgramCacheKey;
      return copy;
    }) as typeof material.clone;
    this.materials.push(material);
    const source = clone(rigs.FEMININE.source);
    putAway(source);
    source.updateMatrixWorld(true);
    looseEnds(source);
    source.add(skinOn(source, this.body, material), new Soles());
    const clips = trialClips(rigs.FEMININE);
    const combatClips = fitFalls(source, rigs.FEMININE.combatClips, LIES);
    if (combatClips) combatClips.block = onGuard(source, combatClips.block);
    const soles = solesOf(source);
    const rising = combatClips ? new Rising(waysUp(source, combatClips.defeated), soles) : null;
    // First, so that it has moved the bones before anything else among the children reads them.
    source.children.unshift(new Carriage(soles, undefined, rising));
    source.children[0]!.parent = source;
    const dressed: LoadedRig = {
      ...rigs.FEMININE,
      source,
      clips,
      ...(combatClips ? { combatClips } : {}),
    };
    // There is one sculpt, so everyone wears it: the old bodies don't belong in this forest, and
    // their skin, cloth and hair were seven more programs on Low, and six more textures.
    return { MASCULINE: dressed, FEMININE: dressed };
  }

  dispose(): void {
    Object.assign(HOLD_TUNING, this.grip);
    Carriage.asked = null;
    this.body.geometry.dispose();
    this.paint.color.dispose();
    this.paint.relief.dispose();
    for (const m of this.materials) m.dispose();
    dropContactShade();
  }
}
