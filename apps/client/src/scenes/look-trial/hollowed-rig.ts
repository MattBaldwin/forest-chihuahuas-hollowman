import {
  Bone,
  type Camera,
  Color,
  MathUtils,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PropertyBinding,
  Quaternion,
  Skeleton,
  type Scene,
  type SkinnedMesh,
  SphereGeometry,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import {
  buildGaitClips,
  CROUCH_STANCE,
  type GaitName,
  GAITS,
  type GaitSpec,
  RELAXED_STANCE,
  type StanceSpec,
} from '../../characters/gait';
import type { LoadedRig } from '../../characters/rig-loader';
import { PLAYER_RIGS } from '../../characters/rigs';
import type { Body } from './body';
import { fitFalls, type Lies } from './falls';
import { Lying } from './lying';
import { felled } from './fighting';
import { type EyeShine, eyesLit } from './painted';
import { BodyMesh, putAway, Soles } from './player';

/** Whose bone each joint of the sculpted Hollowed goes with. */
const ON: Record<string, string> = {
  hips: 'Hips',
  belly: 'Abdomen',
  chest: 'Chest',
  neck: 'Neck',
  head: 'Head',
  'arm.l': 'UpperArm.L',
  'arm.r': 'UpperArm.R',
  'fore.l': 'LowerArm.L',
  'fore.r': 'LowerArm.R',
  'hand.l': 'Hand.L',
  'hand.r': 'Hand.R',
  'thigh.l': 'UpperLeg.L',
  'thigh.r': 'UpperLeg.R',
  'shin.l': 'LowerLeg.L',
  'shin.r': 'LowerLeg.R',
  'foot.l': 'Foot.L',
  'foot.r': 'Foot.R',
};

/** A thing that has forgotten how to stand: bent, its weight dragged about, its arms dead. */
const SLUMPED: StanceSpec = {
  ...RELAXED_STANCE,
  name: 'StanceHollowed',
  seconds: 6,
  breaths: 1,
  knee: 0.34,
  shift: 0.06,
  sway: 0.035,
  pelvisRoll: 0.1,
  counter: 0.05,
  stanceWidth: 0.13,
  step: 0.16,
  toeOut: [0.2, 0.34],
  shoulderDrop: 0.05,
  lean: 0.16,
  armCarry: 0.12,
  elbow: 0.42,
};
const LOW: StanceSpec = { ...CROUCH_STANCE, name: 'StanceHollowedLow' };

/** Its walk hardly lifts a foot; what hurries leans into it with both arms out ahead. */
const SHAMBLE = {
  walk: {
    lean: 0.2,
    headLean: 0.5,
    sway: 0.055,
    bob: 0.022,
    pelvisYaw: 0.16,
    pelvisRoll: 0.1,
    chestYaw: 0.12,
    stanceWidth: 0.12,
    pelvisDrop: 0.03,
    heelStrike: 0.08,
    toeOff: 0.5,
    swingLift: 0.045,
    armSwing: 0.12,
    armCarry: 0.14,
    elbow: 0.4,
    elbowSwing: 0.08,
    toeOut: 0.22,
  },
  jog: {
    lean: 0.36,
    headLean: 0.4,
    sway: 0.04,
    pelvisRoll: 0.1,
    chestYaw: 0.26,
    armSwing: 0.22,
    armCarry: 0.75,
    elbow: 0.7,
    elbowSwing: 0.2,
  },
  run: { lean: 0.46, headLean: 0.35, armSwing: 0.3, armCarry: 0.95, elbow: 0.75, chestYaw: 0.34 },
} satisfies Partial<Record<GaitName, Partial<GaitSpec>>>;

const at = (o: Object3D) => new Vector3().setFromMatrixPosition(o.matrixWorld);

/**
 * Gives the skeleton the sculpt's own build and says how the sculpt hangs on it. The trunk keeps the
 * game's turns and gets the sculpt's places, so the hunch it was modelled with stays whatever clip
 * plays; the arms get its lengths. The legs stay the game's, whose steps are fitted to the ground.
 */
export function fitHollowed(source: Object3D, body: Body): SkinnedMesh['skeleton'] {
  source.updateMatrixWorld(true);
  const root = new Matrix4().copy(source.matrixWorld).invert();
  const bone = (name: string) => {
    const found = source.getObjectByName(PropertyBinding.sanitizeNodeName(name));
    if (!found) throw new Error(`The player has no bone ${name}`);
    return found as Bone;
  };
  const rest = body.geometry.userData.rest as number[][];
  const place = (joint: string) => {
    const [, x, y, z] = rest[body.joints.indexOf(joint)]!;
    return new Vector3(x, y, z);
  };
  const thighs = (of: (side: string) => Vector3) => of('l').add(of('r')).multiplyScalar(0.5);
  const hips = place('hips');
  // The hips sit over the sculpt's own thighs as the game's do over the game's.
  hips.copy(thighs((s) => place(`thigh.${s}`)));
  hips.sub(thighs((s) => at(bone(`UpperLeg.${s.toUpperCase()}`)))).add(at(bone('Hips')));
  const moved = at(bone('Hips')).sub(hips);

  const put = (name: string, to: Vector3) => {
    const b = bone(name);
    b.position.copy(b.parent!.worldToLocal(to.clone().add(moved)));
    b.updateMatrixWorld(true);
  };
  const [belly, chest, neck] = [place('belly'), place('chest'), place('neck')];
  put('Abdomen', belly);
  put('Torso', chest);
  put('Chest', chest.clone().lerp(neck, 0.45));
  put('Neck', neck);
  put('Head', place('head'));
  for (const s of ['l', 'r']) {
    const S = s.toUpperCase();
    const [arm, fore, hand] = [place(`arm.${s}`), place(`fore.${s}`), place(`hand.${s}`)];
    put(`Shoulder.${S}`, arm.clone().lerp(neck, 0.6));
    put(`UpperArm.${S}`, arm);
    // (A bone lies along its own y, and its child at its end.)
    const long = (name: string, metres: number) => {
      const b = bone(name);
      const had = at(b).distanceTo(at(b.parent!));
      b.position.multiplyScalar(metres / had);
      b.updateMatrixWorld(true);
    };
    long(`LowerArm.${S}`, arm.distanceTo(fore));
    long(`Hand.${S}`, fore.distanceTo(hand));
  }

  // Where each of its bones is in the sculpted pose: turned from its place at rest the short way.
  const turnOf = (from: string, to: string, a: Vector3, b: Vector3) =>
    new Quaternion().setFromUnitVectors(
      at(bone(to))
        .sub(at(bone(from)))
        .normalize(),
      b.clone().sub(a).normalize(),
    );
  const inverses = body.joints.map((joint) => {
    const [part, s] = joint.split('.') as [string, string | undefined];
    const S = s?.toUpperCase();
    const b = bone(ON[joint]!);
    const own = place(joint);
    const turn = new Quaternion();
    let stretch = 1;
    const limb = (next: string, name: string, end = place(`${next}.${s}`)) => {
      turn.copy(turnOf(ON[joint]!, `${name}.${S}`, own, end));
      stretch = own.distanceTo(end) / at(b).distanceTo(at(bone(`${name}.${S}`)));
    };
    const sole = () => place(`foot.${s}`).setY(at(bone(`Foot.${S}`)).y);
    if (part === 'hips') own.copy(hips);
    else if (part === 'chest') own.lerp(neck, 0.45);
    else if (part === 'arm') limb('fore', 'LowerArm');
    else if (part === 'fore') limb('hand', 'Hand');
    else if (part === 'hand')
      turn.copy(turnOf(`LowerArm.${S}`, `Hand.${S}`, place(`fore.${s}`), own));
    else if (part === 'thigh') limb('shin', 'LowerLeg');
    else if (part === 'shin') limb('foot', 'Foot', sole());
    else if (part === 'foot') own.copy(sole());
    const m = new Matrix4().multiplyMatrices(root, b.matrixWorld).setPosition(0, 0, 0);
    m.premultiply(new Matrix4().makeRotationFromQuaternion(turn));
    m.multiply(new Matrix4().makeScale(1, stretch, 1)).setPosition(own);
    return m.invert();
  });
  return new Skeleton(
    body.joints.map((joint) => bone(ON[joint]!)),
    inverses,
  );
}

/**
 * The light in their eyes as their own surface draws it (`painted.ts`). One for all of them: whoever is
 * drawn next puts their own eyes in, and each has a material of its own, which is sent for each.
 */
export const coldShine = (): EyeShine => ({
  eyes: [new Vector3(), new Vector3()],
  color: new Color(0),
  size: 0.0062,
  blink: { value: 0 },
});
export const COLD_SHINE = coldShine();

/** From so near the surface's own light is all of it, and from so far the point of light is (metres). */
const NEAR = 2.5;
const FAR = 5;
/** How much of its size the point of light has, seen from `far` off. */
export const pointOf = (far: number): number => MathUtils.smoothstep(far, NEAR, FAR);

/** Puts the light of a surface where this eye is. (It has only the one: the other socket is empty.) */
export function shineFrom(shine: EyeShine, eye: Mesh<SphereGeometry, MeshBasicMaterial>): void {
  for (const at of shine.eyes) at.setFromMatrixPosition(eye.matrixWorld);
  shine.color.copy(eye.material.color).multiplyScalar(eye.visible ? 0.55 : 0);
}

/** Its body, which brings its own eye along. */
class HollowedMesh extends BodyMesh {
  private eye?: ColdEye;
  override onBeforeRender(renderer: WebGLRenderer, scene: Scene, camera: Camera): void {
    super.onBeforeRender(renderer, scene, camera);
    this.eye ??= this.parent?.getObjectByName('cold-eye') as ColdEye | undefined;
    if (this.eye) shineFrom(COLD_SHINE, this.eye);
  }
}

/** How big the cold light in its eyes is (metres), and how little of the picture it may ever fill. */
const EYE = 0.007;
const FAINTEST = 0.0026;

const here = new Vector3();
const eyeAt = new Vector3();

/** The light in one eye. It goes with the head, and goes out for good when the body goes down. */
class ColdEye extends Mesh<SphereGeometry, MeshBasicMaterial> {
  constructor(shape: SphereGeometry, light: MeshBasicMaterial) {
    super(shape, light);
    // Every character is given copies of its materials, to fade by itself; the night dims them all.
    let own = light;
    Object.defineProperty(this, 'material', {
      get: () => own,
      set: (copy: MeshBasicMaterial) => {
        copy.color = light.color;
        own = copy;
      },
    });
    this.name = 'cold-eye';
  }
  override clone(): this {
    const eye = new ColdEye(this.geometry, this.material);
    eye.position.copy(this.position);
    eye.scale.copy(this.scale);
    return eye as this;
  }
  override raycast(): void {}
  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    let up: Object3D | null = this.parent;
    while (up && !(up.children[0] as { isHollowed?: boolean } | undefined)?.isHollowed)
      up = up.parent;
    this.visible = this.material.color.r > 0.02 && !(up && felled(up));
  }
  override onBeforeRender: Mesh['onBeforeRender'] = (_renderer, _scene, camera) => {
    const at = here.setFromMatrixPosition(this.matrixWorld);
    const far = at.distanceTo(eyeAt.setFromMatrixPosition(camera.matrixWorld));
    const size = Math.max(EYE, FAINTEST * Math.min(far, 25)) * Math.max(pointOf(far), 1e-3);
    this.matrixWorld.makeScale(size, size, size).setPosition(at);
  };
}

/** How its joints give once it is down: on its chest, and not on its chin and toes (radians). */
const LIES: Lies = {
  Hips: [0.07],
  Abdomen: [-0.29],
  Torso: [-0.24],
  Neck: [0.15],
  Head: [0.06, 1],
  'UpperLeg.L': [0.1],
  'UpperLeg.R': [0.11],
  'LowerLeg.L': [0.12],
  'LowerLeg.R': [0.08],
  'UpperArm.L': [0.07],
  'UpperArm.R': [0.03],
};

/**
 * Marks a model as one of these, as its first child, and lays it on the ground when it goes down. A
 * bone that moves no skin, as the `Carriage` is: the game puts it back before each frame.
 */
class Marker extends Bone {
  readonly isHollowed = true;
  private readonly rest = new Lying();
  private last = 0;
  constructor() {
    super();
    // (Without a name the gait's clips take it for the whole model, and turn that about.)
    this.name = 'Hollowed';
  }
  override clone(): this {
    return new Marker() as this;
  }
  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    const model = this.parent;
    if (this.position.x !== 0 || !model?.parent) return;
    this.position.x = 1;
    const now = performance.now() / 1000;
    const hips = model.getObjectByName('Hips');
    if (!hips) return;
    this.rest.lay(model, hips, MathUtils.clamp(now - this.last, 0, 0.1));
    this.last = now;
  }
}

/** The light in all their eyes. */
export const coldLight = (): MeshBasicMaterial => new MeshBasicMaterial({ color: 0, fog: false });
const COLD = new Color('#c4d48a');
/** Only at night: by day the painted eyes show. */
export function shineCold(light: MeshBasicMaterial, daylight: number): void {
  light.color.copy(COLD).multiplyScalar(3.3 * (1 - daylight) * eyesLit(daylight));
}

/** The Hollowed on the game's skeleton (#326): every clip a player has, blows and falls among them. */
export function hollowedRig(
  from: LoadedRig,
  body: Body,
  material: Material,
  light: MeshBasicMaterial,
): LoadedRig {
  const rig = PLAYER_RIGS.FEMININE;
  const source = clone(from.source);
  putAway(source);
  const skeleton = fitHollowed(source, body);
  const mesh = new HollowedMesh(body.geometry, material);
  mesh.name = 'NewHollowed';
  mesh.frustumCulled = false;
  mesh.bind(skeleton, new Matrix4());
  source.add(mesh, new Soles());
  const head = skeleton.bones[body.joints.indexOf('head')]!;
  const shape = new SphereGeometry(1, 10, 8);
  for (const p of (body.geometry.userData.eyes as number[][]) ?? []) {
    const eye = new ColdEye(shape, light);
    eye.position.fromArray(p).applyMatrix4(skeleton.boneInverses[body.joints.indexOf('head')]!);
    head.add(eye);
  }
  const marker = new Marker();
  source.children.unshift(marker);
  marker.parent = source;

  const built = buildGaitClips(
    source,
    (Object.entries(SHAMBLE) as [GaitName, Partial<GaitSpec>][]).map(([name, own]) => ({
      ...GAITS[name],
      ...own,
      name: `Hollowed${GAITS[name].name}`,
    })),
    {
      scale: rig.scale,
      ...(from.neutral ? { neutral: from.neutral } : {}),
      riders: rig.animations?.withHip ?? [],
      armSpread: rig.armSpread ?? 0,
      stances: [SLUMPED, LOW],
    },
  );
  const made = (name: string) => {
    const clip = built.find((c) => c.name === name);
    if (!clip) throw new Error(`No clip ${name}`);
    return clip;
  };
  const combatClips = fitFalls(source, from.combatClips, LIES);
  return {
    ...from,
    source,
    ...(combatClips ? { combatClips } : {}),
    clips: {
      ...from.clips,
      idle: made(SLUMPED.name),
      walk: made(`Hollowed${GAITS.walk.name}`),
      run: made(`Hollowed${GAITS.jog.name}`),
      sprint: made(`Hollowed${GAITS.run.name}`),
      crouchIdle: made(LOW.name),
    },
  };
}
