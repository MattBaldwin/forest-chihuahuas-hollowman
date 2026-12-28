import type { Material, Mesh } from 'three';
import { type Bone, Matrix4, type Object3D, PropertyBinding, Skeleton, SkinnedMesh } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { buildGaitClips, RELAXED_STANCE, type StanceSpec } from '../../characters/gait';
import type { LoadedPlayerRigs } from '../../characters/rig-loader';
import { PLAYER_RIGS } from '../../characters/rigs';
import { type Body, readBody } from './body';
import url from './body.bin?url';
import { type Extra, trialMaterial } from './material';
import { clothDetail } from './textures';

/** Woven cloth by kind (0 none, 1 plaid flannel, 2 canvas), laid on in the bind pose. */
const CLOTH: Extra = {
  key: 'cloth',
  vertexPars: '\nattribute float kind; varying float vKind;\n',
  vertexMain: 'vKind = kind;\n',
  pars: /* glsl */ `
varying float vKind;
float ltBand( float v, float at, float w ) {
  float d = abs( fract( v + 0.5 - at ) - 0.5 );
  float f = fwidth( v );
  return ( 1.0 - smoothstep( w - f, w + f, d ) ) * ( 1.0 - smoothstep( 0.18, 0.4, f ) );
}`,
  tint: /* glsl */ `
  vec3 ltC = vLtBind;
  if ( vKind > 0.5 && vKind < 1.5 ) {
    // The checks run with the cloth: round and along the body, round and along each sleeve.
    vec3 q = ltC / 0.082;
    float sleeve = smoothstep( 0.185, 0.2, abs( ltC.x ) );
    float along = q.x;
    float round = mix( q.y, atan( ltC.y - 1.426, ltC.z - 0.058 ) * 0.7, sleeve );
    vec3 w = abs( normalize( vLtBindN ) );
    float side = ( 1.0 - sleeve ) * smoothstep( 0.62, 0.8, w.x );
    along = mix( along, q.z, step( 0.5, side ) );
    float a = ltBand( along, 0.0, 0.21 ); float b = ltBand( round, 0.0, 0.21 );
    vec3 dark = vec3( 0.115, 0.03, 0.035 );
    diffuseColor.rgb = mix( diffuseColor.rgb, dark * dot( diffuseColor.rgb, vec3( 1.7 ) ) * 2.4, 0.46 * ( a + b ) );
    float line = max( ltBand( along, 0.5, 0.035 ), ltBand( round, 0.5, 0.035 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.86, 0.6, 0.3 ) * ( 0.25 + 1.1 * diffuseColor.r ), 0.55 * line );
  }
  float ltWeave = step( 0.5, vKind );`,
};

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
};

/** Casts its shadow from the coarse copy. A class, because each character is a clone. */
export class BodyMesh extends SkinnedMesh {
  override onBeforeShadow(): void {
    this.geometry.setDrawRange(this.geometry.userData.full as number, Infinity);
  }
  override onAfterShadow(): void {
    this.geometry.setDrawRange(0, this.geometry.userData.full as number);
  }
}

/**
 * Puts the sculpted player on the game's own skeleton (#315): the same bones, clips, ground
 * contact and hand holds, so nothing about how the character moves changes. The old body stays in
 * the model (contact and clearance read it) but isn't drawn.
 */
export class TrialPlayer {
  private readonly materials: Material[] = [];
  private readonly cloth = clothDetail();
  private readonly body: Body;

  private constructor(body: Body) {
    this.body = body;
  }

  static async load(): Promise<TrialPlayer> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Player body: ${response.status}`);
    return new TrialPlayer(readBody(await response.arrayBuffer()));
  }

  dress(rigs: LoadedPlayerRigs): LoadedPlayerRigs {
    const material = trialMaterial(
      {
        detail: this.cloth,
        lay: 'bind',
        scale: 9,
        tone: 0.35,
        bump: 0.35,
        rim: 1,
        roughness: 0.92,
      },
      CLOTH,
    );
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
    source.traverse((o) => {
      if ((o as Mesh).isMesh) o.layers.disableAll();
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
    this.body.geometry.dispose();
    this.cloth.dispose();
    for (const m of this.materials) m.dispose();
  }
}
