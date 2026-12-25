import type { Camera, Material, Mesh, Scene, WebGLRenderer } from 'three';
import { type Bone, Matrix4, type Object3D, PropertyBinding, Skeleton, SkinnedMesh } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { HOLD_TUNING } from '../../characters/flashlight-hold';
import { buildGaitClips, RELAXED_STANCE, type StanceSpec } from '../../characters/gait';
import type { LoadedPlayerRigs } from '../../characters/rig-loader';
import { PLAYER_RIGS } from '../../characters/rigs';
import { type Body, readBody, showDetail } from './body';
import color from './body-color.ktx2?url';
import relief from './body-normal.ktx2?url';
import url from './body.bin?url';
import { loadPaint, type Paint, paintedMaterial } from './painted';

/** Standing at ease: weight on one leg, the other knee loose, shoulders tired, an elbow bent. */
const AT_EASE: StanceSpec = {
  ...RELAXED_STANCE,
  knee: 0.24,
  shift: 0.04,
  ahead: 0.07,
  pelvisRoll: 0.05,
  counter: 0.065,
  stanceWidth: 0.125,
  step: 0.12,
  toeOut: [0.14, 0.42],
  shoulderDrop: 0.07,
  armSpread: 0.07,
  elbow: 0.42,
  fingerCurl: 0.85,
};

/**
 * Where a barrel sits in this hand (`HOLD_TUNING`): deep in the palm, at the knuckles. The game's
 * numbers fit a hand whose skin lies off its bones; this one's is centred on them.
 */
const GRIP = { gripBack: 0.36, gripDepth: 0.22, fingerWrap: 0.0205, thumbWrap: 0.021 };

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
    source.add(mesh);
    mesh.bind(new Skeleton(bones, inverses), new Matrix4());
    const rig = PLAYER_RIGS.FEMININE;
    const [idle] = buildGaitClips(rigs.FEMININE.source, [], {
      scale: rig.scale,
      ...(rigs.FEMININE.neutral ? { neutral: rigs.FEMININE.neutral } : {}),
      riders: rig.animations?.withHip ?? [],
      armSpread: rig.armSpread ?? 0,
      stances: [AT_EASE],
    });
    const clips = idle ? { ...rigs.FEMININE.clips, idle } : rigs.FEMININE.clips;
    const dressed = { ...rigs.FEMININE, source: source as Object3D, clips };
    return { ...rigs, FEMININE: dressed };
  }

  dispose(): void {
    Object.assign(HOLD_TUNING, this.grip);
    this.body.geometry.dispose();
    this.paint.color.dispose();
    this.paint.relief.dispose();
    for (const m of this.materials) m.dispose();
  }
}
