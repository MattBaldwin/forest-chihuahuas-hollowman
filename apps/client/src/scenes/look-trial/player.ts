import type {
  Camera,
  DataTexture,
  Material,
  Mesh,
  MeshBasicMaterial,
  Scene,
  WebGLRenderer,
} from 'three';
import {
  type Bone,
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
  type GaitName,
  GAITS,
  type GaitSpec,
  RELAXED_STANCE,
  type StanceSpec,
} from '../../characters/gait';
import type { LoadedPlayerRigs } from '../../characters/rig-loader';
import { PLAYER_RIGS } from '../../characters/rigs';
import { contactBlobMaterial } from '../../engine/contact-shadows';
import { type Body, readBody, showDetail } from './body';
import color from './body-color.ktx2?url';
import relief from './body-normal.ktx2?url';
import url from './body.bin?url';
import { groundHeight } from './layout';
import { loadPaint, type Paint, paintedMaterial } from './painted';

/** Standing at ease: weight on one leg, the other knee loose, shoulders tired, an elbow bent. */
const AT_EASE: StanceSpec = {
  ...RELAXED_STANCE,
  knee: 0.2,
  shift: 0.055,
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

/**
 * How the trial's body moves above the hips, over the game's own gaits: the chest turns against the
 * pelvis and the free arm swings from the shoulder. Speed, cadence and foot planting stay the game's.
 * Only the crouch changes its step: short, low and even, instead of one lunge after another.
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
    armSwing: 0.46,
    armCarry: -0.2,
    elbow: 1.2,
    elbowSwing: 0,
    armCross: 0.05,
    fingerCurl: 1.2,
  },
  run: {
    chestYaw: 0.3,
    lean: 0.32,
    armSwing: 0.5,
    armCarry: -0.34,
    elbow: 1.45,
    elbowSwing: 0,
    armCross: 0.06,
    fingerCurl: 1.2,
  },
  sneak: {
    cadence: 172,
    pelvisDrop: 0.26,
    bob: 0.006,
    lean: 0.86,
    pelvisLean: 0.5,
    plantCentre: -0.05,
    kneesOut: 0.08,
    toeOff: 0.6,
    swingLift: 0.065,
    chestYaw: 0.14,
    armSwing: 0.2,
    armCarry: 0.42,
    elbow: 0.75,
    forearmIn: 0.15,
  },
} satisfies Partial<Record<GaitName, Partial<GaitSpec>>>;

/** How the game's hold (`HOLD_TUNING`) carries the flashlight: deep in this hand, square across the palm. */
const GRIP = {
  gripBack: 0.36,
  gripDepth: 0.26,
  gripAt: 0.048,
  barrelTilt: 0.4,
  forearm: { ...HOLD_TUNING.forearm, slack: 0.45 },
  // The hold keeps the arm still. Here it gives with the arm swing of the clip it covers, damped.
  upper: {
    ...HOLD_TUNING.upper,
    out: 0.22,
    get forward(): number {
      return 0.36 + PUMP * (holder?.swing() ?? 0);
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
 * another handle needs a table of its own. The free hand is the same, mirrored and a little looser.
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

const LOOSE = 0.82;

/** The player's skeleton as the sculpt wears it: the game moves the hands, `FIST` closes them. */
class FistSkeleton extends Skeleton {
  private readonly fist: { hand: number; bone: number; closed: Matrix4 }[] = [];

  constructor(bones: Bone[], inverses: Matrix4[]) {
    super(bones, inverses);
    const rest = (i: number) =>
      new Vector3().setFromMatrixPosition(new Matrix4().copy(inverses[i]!).invert());
    for (const side of ['R', 'L']) {
      const hand = this.find(`Hand${side}`);
      for (const [finger, turns] of Object.entries(FIST)) {
        const chain = turns.map((_, k) => this.find(`${finger}${k + 2}${side}`));
        if (hand < 0 || chain.includes(-1)) throw new Error(`The player has no ${finger}`);
        const at = rest(chain[0]!);
        turns.forEach(([x, y, z, w], k) => {
          const turn = new Quaternion(x, y, z, w);
          if (side === 'L') turn.set(x, -y, -z, w).slerp(new Quaternion(), 1 - LOOSE);
          const joint = rest(chain[k]!);
          const closed = new Matrix4().makeRotationFromQuaternion(turn);
          closed.setPosition(at.clone().sub(joint.clone().applyMatrix4(closed)));
          this.fist.push({ hand, bone: chain[k]!, closed });
          if (chain[k + 1] !== undefined) at.copy(rest(chain[k + 1]!)).applyMatrix4(closed);
        });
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

  override clone(): this {
    // Cloned for a character; the copy is then given that character's own bones.
    return (holder = new FistSkeleton(this.bones, this.boneInverses)) as this;
  }

  override update(): void {
    super.update();
    const matrices = this.boneMatrices as Float32Array;
    for (const { hand, bone, closed } of this.fist)
      moved
        .fromArray(matrices, hand * 16)
        .multiply(closed)
        .toArray(matrices, bone * 16);
  }
}
const moved = new Matrix4();
const arm = { from: new Vector3(), to: new Vector3(), across: new Vector3() };

/** Draws the right one of the sculpt's models. A class, because each character is a clone. */
export class BodyMesh extends SkinnedMesh {
  override onBeforeRender(_renderer: WebGLRenderer, _scene: Scene, camera: Camera): void {
    showDetail(this, this.geometry, camera);
  }
  override onBeforeShadow(): void {
    showDetail(this, this.geometry, null);
  }
}

/**
 * A dark patch under each boot, on the contact shadows' own program: the game's one soft shadow lies
 * under the whole body, and the feet seem to float on it. It goes as the boot lifts.
 */
class Soles extends InstancedMesh {
  private feet: Object3D[] = [];
  /** Every pair's material, for whoever clears up. */
  private readonly made: Material[];

  constructor(made: Material[], map?: DataTexture) {
    const dark = contactBlobMaterial(map);
    dark.userData.occluderFade = false;
    made.push(dark);
    super(new PlaneGeometry().rotateX(-Math.PI / 2), dark, 2);
    this.made = made;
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
    return new Soles(this.made, (this.material as MeshBasicMaterial).map as DataTexture) as this;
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
      const near = 1 - MathUtils.smoothstep(ankle.y - groundHeight(ankle.x, ankle.z), 0.15, 0.3);
      const slope = (dx: number, dz: number) =>
        (groundHeight(x - dx, z - dz) - groundHeight(x + dx, z + dz)) / 0.3;
      up.set(slope(0.15, 0), 1, slope(0, 0.15)).normalize();
      tilt.setFromUnitVectors(Object3D.DEFAULT_UP, up);
      tilt.multiply(yaw.setFromAxisAngle(Object3D.DEFAULT_UP, Math.atan2(toes.x, toes.z)));
      ankle.set(x, groundHeight(x, z) + 0.016, z);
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
    const material = paintedMaterial(this.paint, { rim: 1, roughness: 0.92 });
    material.name = 'trial-player';
    this.materials.push(material);
    const source = clone(rigs.FEMININE.source);
    source.traverse((o) => {
      if ((o as Mesh).isMesh) o.layers.disableAll();
      if ((o as SkinnedMesh).isSkinnedMesh) dropEnds(o as SkinnedMesh);
    });
    source.updateMatrixWorld(true);
    const root = new Matrix4().copy(source.matrixWorld).invert();
    const bones = this.body.joints.map((name) => {
      const bone = source.getObjectByName(PropertyBinding.sanitizeNodeName(name));
      if (!bone) throw new Error(`The player has no bone ${name}`);
      return bone as Bone;
    });
    const inverses = bones.map((b) => new Matrix4().multiplyMatrices(root, b.matrixWorld).invert());
    const mesh = new BodyMesh(this.body.geometry, material);
    mesh.name = 'TrialPlayer';
    mesh.frustumCulled = false;
    source.add(mesh, new Soles(this.materials));
    mesh.bind(new FistSkeleton(bones, inverses), new Matrix4());
    const rig = PLAYER_RIGS.FEMININE;
    const bearing = Object.entries(BEARING) as [keyof typeof BEARING, Partial<GaitSpec>][];
    const gaits = bearing.map(([name, own]): GaitSpec => ({ ...GAITS[name], ...own }));
    const built = buildGaitClips(rigs.FEMININE.source, gaits, {
      scale: rig.scale,
      ...(rigs.FEMININE.neutral ? { neutral: rigs.FEMININE.neutral } : {}),
      riders: rig.animations?.withHip ?? [],
      armSpread: rig.armSpread ?? 0,
      stances: [AT_EASE],
    });
    const made = (name: string) => {
      const clip = built.find((c) => c.name === name);
      if (!clip) throw new Error(`No clip ${name}`);
      return clip;
    };
    const clips = {
      ...rigs.FEMININE.clips,
      idle: made(AT_EASE.name),
      walk: made(GAITS.walk.name),
      run: made(GAITS.jog.name),
      sprint: made(GAITS.run.name),
      crouchWalk: made(GAITS.sneak.name),
    };
    const dressed = { ...rigs.FEMININE, source, clips };
    return { ...rigs, FEMININE: dressed };
  }

  dispose(): void {
    Object.assign(HOLD_TUNING, this.grip);
    holder = null;
    this.body.geometry.dispose();
    this.paint.color.dispose();
    this.paint.relief.dispose();
    for (const m of this.materials) m.dispose();
  }
}
