import type { Camera, Material, Mesh, Scene, WebGLRenderer } from 'three';
import {
  Bone,
  Color,
  InstancedMesh,
  MathUtils,
  Matrix4,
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
import { contactShade, dropContactShade } from './contact-shade';
import color from './body-color.ktx2?url';
import relief from './body-normal.ktx2?url';
import url from './body.bin?url';
import { Carriage, type Sole } from './carriage';
import { fitFalls, type Lies } from './falls';
import { underfoot } from './footing';
import { onGuard } from './guard';
import { Rising, waysUp } from './rising';
import { loadPaint, type Paint, paintedMaterial } from './painted';

/** Standing at ease: weight on one leg, the other knee loose, shoulders tired, an elbow bent. */
const AT_EASE: StanceSpec = {
  ...RELAXED_STANCE,
  knee: 0.2,
  shift: 0.055,
  sway: 0.014,
  ahead: 0.07,
  pelvisRoll: 0.085,
  counter: 0.11,
  stanceWidth: 0.115,
  step: 0.12,
  toeOut: [0.1, 0.24],
  shoulderDrop: 0.09,
  armSpread: -0.02,
  elbow: 0.52,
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
    cadence: 178,
    duty: 0.58,
    pelvisDrop: 0.28,
    bob: 0.005,
    lean: 1.12,
    pelvisLean: 0.5,
    headLean: 0.28,
    plantCentre: 0.13,
    kneesOut: 0.08,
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
  gripBack: 0.36,
  gripDepth: 0.26,
  gripAt: 0.048,
  barrelTilt: 0.4,
  // At a run the wrist gives more, which brings the forearm up level and the fist to the chest.
  forearm: {
    ...HOLD_TUNING.forearm,
    // It leans out from the elbow, or from behind the player's own ribs hide the hand and the light.
    get inward(): number {
      const out = 0.6 * (1 - (holder?.running() ?? 0));
      return -out * (holder?.carriage()?.carry?.squarely ?? 1);
    },
    get slack(): number {
      // (Read as the hold begins to pose the arm, and only then.)
      holder?.carriage()?.carry?.posing();
      return 0.45 + 0.45 * (holder?.running() ?? 0);
    },
  },
  // The hold keeps the arm still. Here it gives with the arm swing of the clip it covers, damped.
  upper: {
    ...HOLD_TUNING.upper,
    // Wider as it goes back, past the hip, and round it when a turn to the left leaves the chest behind.
    get out(): number {
      const back = MathUtils.smoothstep(-(holder?.swing() ?? 0), -0.18, 0.35);
      const run = holder?.running() ?? 0;
      const out =
        0.4 +
        0.1 * run +
        0.42 * back * (1 - run) +
        2.2 * MathUtils.smoothstep(holder?.trails() ?? 0, 0.14, 0.7);
      return holder?.carriage()?.carry?.goesOut(out) ?? out;
    },
    get forward(): number {
      const run = holder?.running() ?? 0;
      const least = -0.45 + 0.2 * run + 0.4 * (holder?.carriage()?.carry?.leftward ?? 0);
      return 0.2 + 0.3 * run + PUMP * Math.max(least, holder?.swing() ?? 0);
    },
  },
};
/** How far the flashlight arm goes with the clip's swing, whose own arms stay low at a run. */
const PUMP = 1.35;
/** Whose arm that is: the trial's one player (the last to be dressed). */
let holder: FistSkeleton | null = null;

/**
 * The right hand closed on that barrel: a pose made for this hand and this prop, not solved. Each
 * finger's three bones, as turns (x, y, z, w) from the open hand of the rest pose. A weapon with
 * another handle needs a table of its own. The free hand is the same, mirrored and half open.
 */
const FIST: Record<string, readonly (readonly [number, number, number, number])[]> = {
  Thumb: [
    [0.32, -0.27, 0.134, 0.898],
    [0.367, -0.362, 0.066, 0.854],
    [0.43, -0.549, -0.202, 0.688],
  ],
  Index: [
    [-0.153, -0.133, 0.499, 0.843],
    [-0.269, -0.099, 0.876, 0.387],
    [-0.292, -0.065, 0.952, 0.07],
  ],
  Middle: [
    [-0.171, -0.025, 0.525, 0.834],
    [-0.291, -0.034, 0.895, 0.336],
    [0.309, 0.033, -0.95, 0.017],
  ],
  Ring: [
    [-0.159, -0.004, 0.536, 0.829],
    [-0.27, -0.025, 0.908, 0.319],
    [0.284, 0.033, -0.957, 0.04],
  ],
  Pinky: [
    [-0.135, 0.027, 0.52, 0.843],
    [-0.234, -0.012, 0.902, 0.364],
    [-0.251, -0.032, 0.967, 0.023],
  ],
};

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
        const close = (much: number) => {
          const at = rest(chain[0]!);
          return turns.map(([x, y, z, w], k) => {
            const turn = new Quaternion(x, y, z, w);
            if (side === 'L') turn.set(x, -y, -z, w).slerp(new Quaternion(), 1 - much);
            const closed = new Matrix4().makeRotationFromQuaternion(turn);
            closed.setPosition(at.clone().sub(rest(chain[k]!).applyMatrix4(closed)));
            if (chain[k + 1] !== undefined) at.copy(rest(chain[k + 1]!)).applyMatrix4(closed);
            return closed;
          });
        };
        const loose = close(LOOSE[finger]!);
        const tight = close(LOOSE[finger]! + 0.62);
        const full = close(1);
        chain.forEach((bone, k) =>
          this.fist.push({ hand, bone, closed: loose[k]!, tight: tight[k]!, full: full[k]! }),
        );
      }
    }
  }

  private find(name: string): number {
    return this.bones.findIndex((b) => b.name.replace('.', '') === name);
  }

  /** How far forward of hanging the right upper arm is in the clip (a tangent), before the hold. */
  swing(): number {
    const at = (name: string, out: Vector3) =>
      out.setFromMatrixPosition(this.bones[this.find(name)]!.matrixWorld);
    const shoulder = at('UpperArmR', arm.from);
    const forward = at('UpperArmL', arm.across).sub(shoulder).setY(0).normalize();
    forward.set(-forward.z, 0, forward.x);
    const down = at('LowerArmR', arm.to).sub(shoulder);
    return Math.max(-0.7, Math.min(0.7, down.dot(forward) / Math.max(0.05, -down.y)));
  }

  /** What carries the body these bones are of. */
  carriage(): Carriage | undefined {
    for (let up: Object3D | null = this.bones[0]!; up && !this.carrier; up = up.parent)
      this.carrier = up.children.find((own): own is Carriage => own instanceof Carriage);
    return this.carrier;
  }
  private carrier: Carriage | undefined;

  /** How far the shoulders are still to the right of where the character faces (radians). */
  trails(): number {
    const at = (name: string, out: Vector3) =>
      out.setFromMatrixPosition(this.bones[this.find(name)]!.matrixWorld);
    const line = at('UpperArmL', arm.across).sub(at('UpperArmR', arm.from));
    const e = this.carriage()!.parent!.matrixWorld.elements;
    // The line from the right shoulder to the left, against the model's own.
    return Math.atan2(line.x * e[8]! + line.z * e[10]!, line.x * e[0]! + line.z * e[2]!);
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
    return (holder = new FistSkeleton(this.bones, this.boneInverses)) as this;
  }

  override update(): void {
    super.update();
    const matrices = this.boneMatrices as Float32Array;
    // At a run the free hand half closes, and in a fight it is a fist.
    const run = Math.max(this.running(), this.carriage()?.fight ?? 0);
    for (const { hand, bone, closed, tight, full } of this.fist) {
      // With a weapon in the right hand the flashlight is in the left (#310), which then holds it.
      if (holdsLight(this.bones[hand]!)) part.copy(full);
      // Between two poses this near each other, a straight blend of the matrices is off by a few per cent.
      else
        closed.elements.forEach((v, i) => (part.elements[i] = v + (tight.elements[i]! - v) * run));
      moved
        .fromArray(matrices, hand * 16)
        .multiply(part)
        .toArray(matrices, bone * 16);
    }
  }
}
const holdsLight = (hand: Object3D) => hand.children.some((own) => own.name === 'flashlight');
const moved = new Matrix4();
const part = new Matrix4();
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

/**
 * A dark patch under each boot, on the contact shadows' own program: the game's one soft shadow lies
 * under the whole body, and the feet seem to float on it. It goes as the boot lifts.
 */
export class Soles extends InstancedMesh {
  private feet: Object3D[] = [];

  constructor() {
    const dark = contactShade();
    super(new PlaneGeometry().rotateX(-Math.PI / 2), dark, 2);
    // Each character is given copies of its materials, but a copy loses its shader and would be a
    // program of its own. So this one stays, and shares the contact shadows' program.
    Object.defineProperty(this, 'material', { get: () => dark, set: () => {} });
    for (const i of [0, 1]) {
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
  /** The bones are posed and placed by now: this comes after them among the model's children. */
  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    if (!this.feet.length)
      this.feet = ['Foot.L', 'Foot.R'].flatMap(
        (name) => this.parent?.getObjectByName(PropertyBinding.sanitizeNodeName(name)) ?? [],
      );
    this.matrixWorld.identity();
    this.feet.forEach((foot, i) => {
      ankle.setFromMatrixPosition(foot.matrixWorld);
      toes.set(0, 1, 0).transformDirection(foot.matrixWorld).setY(0).normalize();
      const x = ankle.x + toes.x * 0.055;
      const z = ankle.z + toes.z * 0.055;
      const near = 1 - MathUtils.smoothstep(ankle.y - underfoot(ankle.x, ankle.z), 0.15, 0.3);
      const slope = (dx: number, dz: number) =>
        (underfoot(x - dx, z - dz) - underfoot(x + dx, z + dz)) / 0.3;
      up.set(slope(0.15, 0), 1, slope(0, 0.15)).normalize();
      tilt.setFromUnitVectors(Object3D.DEFAULT_UP, up);
      tilt.multiply(yaw.setFromAxisAngle(Object3D.DEFAULT_UP, Math.atan2(toes.x, toes.z)));
      ankle.set(x, underfoot(x, z) + 0.016, z);
      this.setMatrixAt(i, sole.compose(ankle, tilt, up.set(0.24, 1, 0.44)));
      this.setColorAt(i, shade.setScalar(0.62 * near));
    });
    this.instanceMatrix.needsUpdate = true;
    this.instanceColor!.needsUpdate = true;
  }
}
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
 * What hangs loose on the body: two joints beside the game's own, for the picture only. Where each
 * turns, in the model's rest pose, and the game's bone that carries it. `Carriage` moves them.
 */
const LOOSE_ENDS = {
  Pack: { on: 'Chest', at: [0, 1.42, -0.06] },
  'Hem.L': { on: 'UpperLeg.L', at: [0.05, 1.06, 0.01] },
  'Hem.R': { on: 'UpperLeg.R', at: [-0.05, 1.06, 0.01] },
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

/** How its joints give once it is down, so that it lies flat (radians). */
const LIES: Lies = {
  Hips: [0.12],
  Abdomen: [-0.06],
  Torso: [-0.1],
  Neck: [0.25],
  Head: [0.32, 1],
  'UpperLeg.L': [0.16],
  'UpperLeg.R': [0.12],
  'LowerLeg.L': [-0.07],
  'UpperArm.R': [-0.08],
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
      stances: [AT_EASE, LOW],
    },
  );
  const made = (name: string) => {
    const clip = built.find((c) => c.name === name);
    if (!clip) throw new Error(`No clip ${name}`);
    return clip;
  };
  return {
    ...from.clips,
    idle: made(AT_EASE.name),
    walk: made(GAITS.walk.name),
    run: made(GAITS.jog.name),
    sprint: made(GAITS.run.name),
    crouchIdle: made(LOW.name),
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
    const material = paintedMaterial(this.paint, { rim: 1, roughness: 0.92 }, 1, undefined, 1);
    material.name = 'trial-player';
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
    holder = null;
    this.body.geometry.dispose();
    this.paint.color.dispose();
    this.paint.relief.dispose();
    for (const m of this.materials) m.dispose();
    dropContactShade();
  }
}
