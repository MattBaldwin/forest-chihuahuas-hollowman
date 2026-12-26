import type { Material, Object3D } from 'three';
import { Mesh, Vector3 } from 'three';

/**
 * See-through occluders (#254). Owner-view shot 05 (walking toward the camera) showed a conifer
 * between the camera and the player filling the screen: the player was hidden completely. This
 * cuts a soft-edged window through whatever scenery stands between the camera and the local
 * player, so the player always shows.
 *
 * Like `HeightFog`, it patches the materials under a root (via onBeforeCompile) and drives them
 * from one set of shared uniforms, so one update a frame moves the window for the whole scene.
 * No extra passes, lights or draw calls: a few dot products per fragment of the patched
 * materials. Shadow and depth materials are not patched, so a faded tree still casts its shadow.
 *
 * The window is a cone along the segment from the camera to the player's chest: narrow at the
 * camera (`nearRadius`) and as wide as the body at the player (`farRadius`). Fragments inside it
 * are discarded; across its rim (the outer `rim` fraction of the radius) they are dithered out
 * against interleaved gradient noise, so the edge melts away without blending and without the dot
 * grid an ordered pattern shows. Nothing within `margin`
 * metres of the player along the segment is cut (what stands beside or behind them stays), nor more
 * than `marginFraction` of the segment (#277: with the camera close in, a fixed 0.6 m left a trunk
 * slab uncut across the face and chest), and
 * nothing lower than `floor` metres above the player's feet (ground cover, logs and the ground
 * never get holes). `occlusionCut` is the same test in TypeScript, for tests.
 */
export interface OccluderFadeParams {
  /** The window's radius at the camera and at the player, metres. */
  nearRadius: number;
  farRadius: number;
  /** The outer fraction of the radius that is dithered rather than cut. */
  rim: number;
  /** Metres before the player (along the camera's line) where cutting stops. */
  margin: number;
  /** At most this fraction of the camera-to-chest segment is left uncut (a close camera). */
  marginFraction: number;
  /** Metres above the player's feet below which nothing is cut. */
  floor: number;
  /**
   * The second window, along the crosshair's line of sight (#277): radius at the player's depth
   * (it starts at `nearRadius` at the camera). With trunks no longer pulling the camera in, a
   * conifer behind the player otherwise filled everything around the crosshair.
   */
  viewRadius: number;
  /**
   * Vegetation within this many metres of the camera is cut (#277), easing back in over the last
   * `nearSoft` metres; never closer to the player than the uncut margin. Only materials patched
   * with `near` (the vegetation), so rocks and buildings near the camera stay solid.
   */
  nearFade: number;
  nearSoft: number;
}

/** Agent's choice (#254): wide enough for the whole body at the default boom on a phone. */
export const OCCLUDER_FADE: OccluderFadeParams = {
  nearRadius: 0.3,
  farRadius: 0.85,
  rim: 0.45,
  margin: 0.6,
  marginFraction: 0.25,
  floor: 0.45,
  viewRadius: 0.9,
  nearFade: 2.5,
  nearSoft: 0.9,
};

/** What `occlusionCut` needs to know about the view beyond the camera's position. */
export interface OcclusionView {
  /** The camera's unit look direction (where the crosshair points). */
  fwd: { x: number; y: number; z: number };
  /** Whether the surface is vegetation (patched with `near`). */
  near: boolean;
}

/** The chest point the window aims at, above the player's feet. */
export const OCCLUDER_TARGET_HEIGHT = 1.0;

/**
 * How much of the scenery at `p` is cut away (0 = drawn, 1 = discarded; the dithered rim is in
 * between) with the camera at `cam` and the player's feet at `feet`.
 */
export function occlusionCut(
  p: { x: number; y: number; z: number },
  cam: { x: number; y: number; z: number },
  feet: { x: number; y: number; z: number },
  params: OccluderFadeParams = OCCLUDER_FADE,
  view?: OcclusionView,
): number {
  if (p.y < feet.y + params.floor) return 0;
  const tx = feet.x;
  const ty = feet.y + OCCLUDER_TARGET_HEIGHT;
  const tz = feet.z;
  const abx = tx - cam.x;
  const aby = ty - cam.y;
  const abz = tz - cam.z;
  const len2 = Math.max(abx * abx + aby * aby + abz * abz, 1e-4);
  const t = Math.min(
    1,
    Math.max(0, ((p.x - cam.x) * abx + (p.y - cam.y) * aby + (p.z - cam.z) * abz) / len2),
  );
  const len = Math.sqrt(len2);
  const keep = Math.min(params.margin / len, params.marginFraction);
  let cut = 0;
  if (t <= 1 - keep) {
    const d = Math.hypot(p.x - (cam.x + abx * t), p.y - (cam.y + aby * t), p.z - (cam.z + abz * t));
    const r = params.nearRadius + (params.farRadius - params.nearRadius) * t;
    cut = 1 - smooth(r * (1 - params.rim), r, d);
  }
  if (!view) return cut;
  // Along the crosshair, out to the player's depth less the uncut margin.
  const rx = p.x - cam.x;
  const ry = p.y - cam.y;
  const rz = p.z - cam.z;
  const reach = len * (1 - keep);
  const f = view.fwd;
  const s = rx * f.x + ry * f.y + rz * f.z;
  if (s > 0 && s <= reach) {
    const d = Math.hypot(rx - f.x * s, ry - f.y * s, rz - f.z * s);
    const r = params.nearRadius + (params.viewRadius - params.nearRadius) * (s / len);
    cut = Math.max(cut, 1 - smooth(r * (1 - params.rim), r, d));
  }
  // Vegetation close to the camera.
  if (view.near) {
    const nr = Math.min(params.nearFade, reach);
    cut = Math.max(cut, 1 - smooth(nr - params.nearSoft, nr, Math.hypot(rx, ry, rz)));
  }
  return cut;
}

function smooth(e0: number, e1: number, x: number): number {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return k * k * (3 - 2 * k);
}

interface Point {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A small prop goes as soon as this much of any part of it is in the way, and comes back below the second. */
const WHOLE_FROM = 0.35;
const WHOLE_UNTIL = 0.02;
/** Closer to the camera than this it is in the way wherever it stands on the screen (m). */
const WHOLE_NEAR = 1.6;
/**
 * In a fight, the way to the one being struck is kept clear by more, and past them too: a post
 * beside them would stand on the blow. Wide enough that it is gone before the camera, moving over
 * the shoulder, carries it across the player.
 */
const WHOLE_FIGHT: OccluderFadeParams = {
  ...OCCLUDER_FADE,
  farRadius: 1.4,
  margin: 0,
  marginFraction: 0,
};
/** How fast it goes and comes back (1/s). */
const WHOLE_RATE = 16;
/** About how many points of a prop are looked at. */
const WHOLE_POINTS = 48;

/**
 * A small prop (a lantern post, a crate) that fades as one piece (#310): with a round window cut in
 * it, half a lantern hung in the air in front of a fight. The same shader as the window; one number
 * says how much of the whole prop is gone.
 */
export class WholeOccluder {
  /** How much of all of it is gone (0..1). */
  readonly cut = { value: 0 };
  /** In the prop's own space, since it can be put somewhere else later. */
  private readonly points: Vector3[] = [];
  private readonly at = new Vector3();
  private readonly root: Object3D;
  private hiding = false;

  constructor(root: Object3D) {
    this.root = root;
    root.updateWorldMatrix(true, true);
    const toRoot = root.matrixWorld.clone().invert();
    const meshes: Mesh[] = [];
    root.traverse((o) => {
      if (o instanceof Mesh) meshes.push(o);
    });
    for (const m of meshes) {
      const at = m.geometry.getAttribute('position');
      const step = Math.max(1, Math.floor((at.count * meshes.length) / WHOLE_POINTS));
      for (let i = 0; i < at.count; i += step)
        this.points.push(
          new Vector3().fromBufferAttribute(at, i).applyMatrix4(m.matrixWorld).applyMatrix4(toRoot),
        );
    }
  }

  /** `feet`: the player's; `target`: the feet of who they are fighting, who must show too. */
  update(cam: Point, feet: Point, target: Point | null, dt: number): void {
    let most = 0;
    const p = this.at;
    for (let i = 0; i < this.points.length; i++) {
      p.copy(this.points[i]!).applyMatrix4(this.root.matrixWorld);
      if (Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z) < WHOLE_NEAR) most = 1;
      most = Math.max(most, occlusionCut(p, cam, feet));
      if (target) most = Math.max(most, occlusionCut(p, cam, target, WHOLE_FIGHT));
      if (most >= 1) break;
    }
    if (most > WHOLE_FROM) this.hiding = true;
    else if (most < WHOLE_UNTIL) this.hiding = false;
    const to = this.hiding ? 1 : 0;
    const next = to + (this.cut.value - to) * Math.exp(-WHOLE_RATE * dt);
    this.cut.value = Math.abs(next - to) < 0.02 ? to : next;
  }
}

/** Every material that is not a small prop's: the window decides. */
const BY_WINDOW = { value: -1 };

export class OccluderFade {
  readonly uniforms = {
    ocOn: { value: 0 },
    ocCam: { value: new Vector3() },
    ocFeet: { value: new Vector3() },
    ocTargetHeight: { value: OCCLUDER_TARGET_HEIGHT },
    ocNearRadius: { value: OCCLUDER_FADE.nearRadius },
    ocFarRadius: { value: OCCLUDER_FADE.farRadius },
    ocRim: { value: OCCLUDER_FADE.rim },
    ocMargin: { value: OCCLUDER_FADE.margin },
    ocMarginFraction: { value: OCCLUDER_FADE.marginFraction },
    ocFloor: { value: OCCLUDER_FADE.floor },
    ocFwd: { value: new Vector3(0, 0, -1) },
    ocViewRadius: { value: OCCLUDER_FADE.viewRadius },
    ocNearFade: { value: OCCLUDER_FADE.nearFade },
    ocNearSoft: { value: OCCLUDER_FADE.nearSoft },
  };
  private readonly patched = new WeakSet<Material>();
  /** Each patched material's own `ocNearOn` (1 for vegetation): a value, not a program variant. */
  private readonly nearOn = new WeakMap<Material, { value: number }>();
  private readonly faded = new WeakSet<Material>();

  /** Whether `material` has been compiled with the cut (false until its first compile). */
  isFaded(material: Material): boolean {
    return this.faded.has(material);
  }

  /** Aim the window from the camera at the player standing at `feet`. Allocates nothing. */
  update(
    camera: Vector3,
    feet: { x: number; y: number; z: number },
    forward?: { x: number; y: number; z: number },
  ): void {
    this.uniforms.ocOn.value = 1;
    this.uniforms.ocCam.value.copy(camera);
    this.uniforms.ocFeet.value.set(feet.x, feet.y, feet.z);
    if (forward) this.uniforms.ocFwd.value.set(forward.x, forward.y, forward.z);
  }

  /** No player to show (menus, spectating): draw everything. */
  disable(): void {
    this.uniforms.ocOn.value = 0;
  }

  /**
   * Patch every material under `root` (idempotent). The game scene calls this for the vegetation,
   * every zone's scenery and the lantern, so a material added to those roots opts in by default.
   */
  applyTo(root: Object3D, options: { near?: boolean; whole?: WholeOccluder } = {}): void {
    root.traverse((o) => {
      const m = (o as { material?: Material | Material[] }).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m])
        this.patch(mat, options.near ?? false, options.whole);
    });
  }

  /** Whether `material` is cut close to the camera too (vegetation, #277). */
  isNear(material: Material): boolean {
    return (this.nearOn.get(material)?.value ?? 0) > 0.5;
  }

  /**
   * The hook any material opts into (#254, for #259's leaf cards and any later scenery). Works
   * on every built-in three.js material, and on a `ShaderMaterial` whose shaders keep the
   * standard `#include <project_vertex>` and `#include <clipping_planes_fragment>` chunks (the
   * cut is injected after them). A shader without them is left untouched: `isFaded` says false.
   * It chains any existing `onBeforeCompile` and `customProgramCacheKey`, so it composes with
   * `HeightFog` and other patches in either order. Opt a material out (something that must never
   * be seen through, or a material that is not scenery under a patched root) with
   * `material.userData.occluderFade = false` before it is first drawn.
   */
  patch(material: Material, near = false, whole?: WholeOccluder): void {
    if (material.userData.occluderFade === false) return;
    const nearOn = this.nearOn.get(material) ?? { value: 0 };
    if (near) nearOn.value = 1;
    if (this.patched.has(material)) return;
    this.patched.add(material);
    this.nearOn.set(material, nearOn);
    const previous = material.onBeforeCompile.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
      previous(shader, renderer);
      if (
        material.userData.occluderFade === false ||
        !shader.vertexShader.includes('#include <project_vertex>') ||
        !shader.fragmentShader.includes('#include <clipping_planes_fragment>')
      )
        return;
      this.faded.add(material);
      Object.assign(shader.uniforms, this.uniforms);
      shader.uniforms.ocNearOn = nearOn;
      shader.uniforms.ocWhole = whole?.cut ?? BY_WINDOW;
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', `varying vec3 vOcWorld;\nvoid main() {`)
        .replace('#include <project_vertex>', OC_VERTEX);
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${OC_PARS_FRAGMENT}\nvoid main() {`)
        .replace('#include <clipping_planes_fragment>', OC_FRAGMENT);
    };
    const previousKey = material.customProgramCacheKey.bind(material);
    material.customProgramCacheKey = () => `${previousKey()}|occ`;
    material.needsUpdate = true;
  }
}

const OC_VERTEX = /* glsl */ `#include <project_vertex>
  {
    vec4 ocW = vec4( transformed, 1.0 );
    #ifdef USE_INSTANCING
      ocW = instanceMatrix * ocW;
    #endif
    vOcWorld = ( modelMatrix * ocW ).xyz;
  }`;

const OC_PARS_FRAGMENT = /* glsl */ `varying vec3 vOcWorld;
uniform float ocOn;
uniform vec3 ocCam;
uniform vec3 ocFeet;
uniform float ocTargetHeight;
uniform float ocNearRadius;
uniform float ocFarRadius;
uniform float ocRim;
uniform float ocMargin;
uniform float ocMarginFraction;
uniform float ocFloor;
uniform vec3 ocFwd;
uniform float ocViewRadius;
uniform float ocNearFade;
uniform float ocNearSoft;
uniform float ocNearOn;
uniform float ocWhole;
// Interleaved gradient noise (Jimenez 2014) on the integer pixel: a threshold in [0, 1) with no
// repeating grid (an ordered 4x4 matrix read as a dot pattern at native size, #277) and no time
// term, so the edge holds still while the camera does.
float ocNoise( vec2 p ) {
  return fract( 52.9829189 * fract( dot( floor( p ), vec2( 0.06711056, 0.00583715 ) ) ) );
}`;

const OC_FRAGMENT = /* glsl */ `#include <clipping_planes_fragment>
  // A small prop goes all at once (#310).
  if ( ocWhole >= 0.0 ) {
    if ( ocWhole > ocNoise( gl_FragCoord.xy ) ) discard;
  } else if ( ocOn > 0.5 && vOcWorld.y >= ocFeet.y + ocFloor ) {
    vec3 ocTarget = ocFeet + vec3( 0.0, ocTargetHeight, 0.0 );
    vec3 ocAB = ocTarget - ocCam;
    float ocLen2 = max( dot( ocAB, ocAB ), 1e-4 );
    float ocLen = sqrt( ocLen2 );
    float ocKeep = min( ocMargin / ocLen, ocMarginFraction );
    vec3 ocRel = vOcWorld - ocCam;
    float ocT = clamp( dot( ocRel, ocAB ) / ocLen2, 0.0, 1.0 );
    float ocCut = 0.0;
    if ( ocT <= 1.0 - ocKeep ) {
      float ocD = length( ocRel - ocAB * ocT );
      float ocR = mix( ocNearRadius, ocFarRadius, ocT );
      ocCut = 1.0 - smoothstep( ocR * ( 1.0 - ocRim ), ocR, ocD );
    }
    // Along the crosshair, out to the player's depth (#277).
    float ocReach = ocLen * ( 1.0 - ocKeep );
    float ocS = dot( ocRel, ocFwd );
    if ( ocS > 0.0 && ocS <= ocReach ) {
      float ocD = length( ocRel - ocFwd * ocS );
      float ocR = mix( ocNearRadius, ocViewRadius, ocS / ocLen );
      ocCut = max( ocCut, 1.0 - smoothstep( ocR * ( 1.0 - ocRim ), ocR, ocD ) );
    }
    // Vegetation close to the camera (#277).
    float ocNR = min( ocNearFade, ocReach );
    ocCut = max( ocCut, ocNearOn * ( 1.0 - smoothstep( ocNR - ocNearSoft, ocNR, length( ocRel ) ) ) );
    if ( ocCut > ocNoise( gl_FragCoord.xy ) ) discard;
  }`;
