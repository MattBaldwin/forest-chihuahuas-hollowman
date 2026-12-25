import type { Material, Object3D } from 'three';
import { Vector3, Vector4 } from 'three';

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
 * camera (`nearRadius`) and as wide as the body at the player (`farRadius`), with a `rim` over
 * which the cut goes from 0 to 1. No surface is ever dithered: any pattern of dots reads as
 * pixelated at native size (#293). What a partial cut means depends on the surface:
 *
 * - **Leaf cards** (alpha-tested) thin out along a blurred copy of their own cut-out, so the edge
 *   follows the leaves. They also go before they are close enough to the camera to smear.
 * - **Small plants** (`plant()`) are never cut: the whole instance sinks into its root, so
 *   it is solid at every size.
 * - **Trunks** (`trunk()`) narrow to nothing about their own axis up to `TRUNK_TOP`. A window cut
 *   through one left splinters hanging over a jagged stump.
 * - **Everything else** (walls, vehicles, rocks, gatherables) is cut cleanly at half.
 *
 * Which one is a uniform or a define the material has already, so it adds no shader program.
 * Nothing within `margin`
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
  /** The outer fraction of the radius over which the cut comes in. */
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
  /**
   * The same for leaf cards: a card this close is blown up past what its texture holds, and
   * smears. A conifer's bough has about 170 texels a metre, so on a phone one texel is 3 pixels
   * wide at 4 m and 2 at 6 m. Not held back by the player's distance, unlike the rest (#293).
   */
  leafFade: number;
  leafSoft: number;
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
  leafFade: 5.5,
  leafSoft: 1.5,
};

/** How an upright instance gives way: its form for one unit of size, and the room it needs. */
export interface GiveWay {
  way: 'sink' | 'narrow';
  /** Its height and its reach round its axis. */
  height: number;
  reach: number;
  /** Metres between its reach and the camera where it is gone, and where it is full size. */
  near: readonly [number, number];
  /** The same from the line of sight to the player, and along the crosshair. */
  sight: readonly [number, number];
  /** Metres its root is beyond the player along that line where it stops giving way, and is whole. */
  past: readonly [number, number];
}

/**
 * `material.userData.occluderFade` for a small instanced plant, `height` tall per unit of size: it
 * sinks into its root. A low one may stand at the player's legs; a `tall` one gives way until they
 * are through it, since its crown would cover them. Agent's choice (#293).
 */
export const plant = (height: number, reach = 0.3, tall = false): GiveWay => ({
  way: 'sink',
  height,
  reach,
  near: [0.2, 0.9],
  sight: [-0.05, 0.4],
  past: tall ? [0.2, 0.8] : [-1, -0.4],
});
/** The same for the bark of trees: the trunk narrows about its axis, up to `TRUNK_TOP`. */
export const trunk = (reach = 0.026): GiveWay => ({
  way: 'narrow',
  height: 1,
  reach,
  near: [0.2, 0.8],
  sight: [0.15, 0.7],
  past: [-0.3, 0.2],
});
/** Metres up a trunk, out of the picture, over which it comes back to its full width. */
export const TRUNK_TOP = [4.5, 8] as const;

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
 * How much of the scenery at `p` is cut away (0 = drawn, 1 = gone; the rim is in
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

/**
 * How large an instance of `size` rooted at `base` is drawn (1 = full size, 0 = gone), or how wide
 * for a trunk: the shader's rule in TypeScript, for tests. Only what is close to the camera, or stands between it
 * and the player or the crosshair's reach, gives way.
 */
export function roomScale(
  base: { x: number; y: number; z: number },
  size: number,
  shape: GiveWay,
  cam: { x: number; y: number; z: number },
  feet: { x: number; y: number; z: number },
  fwd: { x: number; y: number; z: number },
): number {
  const h = shape.height * size;
  const r = shape.reach * size;
  /** From the point `t` along `d` from the camera to the plant's upright axis. */
  const away = (dx: number, dy: number, dz: number, t: number) => {
    const y = cam.y + dy * t;
    return Math.hypot(
      cam.x + dx * t - base.x,
      y - Math.min(base.y + h, Math.max(base.y, y)),
      cam.z + dz * t - base.z,
    );
  };
  const ab = [feet.x - cam.x, feet.y + OCCLUDER_TARGET_HEIGHT - cam.y, feet.z - cam.z] as const;
  const len = Math.max(Math.hypot(...ab), 1e-2);
  const line = (dx: number, dy: number, dz: number) => {
    const flat = Math.max(Math.hypot(dx, dz), 1e-2);
    const t = ((base.x - cam.x) * dx + (base.z - cam.z) * dz) / (flat * flat);
    const room = away(dx, dy, dz, Math.min(1, Math.max(0, t))) - r;
    const clear = smooth(shape.sight[0], shape.sight[1], room);
    return Math.max(clear, smooth(shape.past[0], shape.past[1], (t - 1) * flat));
  };
  return Math.min(
    smooth(shape.near[0], shape.near[1], away(0, 0, 0, 0) - r),
    line(...ab),
    line(fwd.x * len, fwd.y * len, fwd.z * len),
  );
}

function smooth(e0: number, e1: number, x: number): number {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return k * k * (3 - 2 * k);
}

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
    ocLeafFade: { value: OCCLUDER_FADE.leafFade },
    ocLeafSoft: { value: OCCLUDER_FADE.leafSoft },
  };
  private readonly patched = new WeakSet<Material>();
  /**
   * Each patched material's own `ocNearOn` (0 scenery, 1 vegetation, 2 sinks, 3 narrows) and
   * the shape of what gives way: values, not program variants.
   */
  private readonly own = new WeakMap<
    Material,
    { ocNearOn: { value: number }; ocShape: { value: Vector4 } }
  >();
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
  applyTo(root: Object3D, options: { near?: boolean } = {}): void {
    root.traverse((o) => {
      const m = (o as { material?: Material | Material[] }).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) this.patch(mat, options.near ?? false);
    });
  }

  /** Whether `material` is cut close to the camera too (vegetation, #277). */
  isNear(material: Material): boolean {
    return (this.own.get(material)?.ocNearOn.value ?? 0) > 0.5;
  }

  /**
   * The hook any material opts into (#254, for #259's leaf cards and any later scenery). Works
   * on every built-in three.js material, and on a `ShaderMaterial` whose shaders keep the
   * standard `#include <project_vertex>` and `#include <clipping_planes_fragment>` chunks (the
   * cut is injected after them). A shader without them is left untouched: `isFaded` says false.
   * It chains any existing `onBeforeCompile` and `customProgramCacheKey`, so it composes with
   * `HeightFog` and other patches in either order. Opt a material out (something that must never
   * be seen through, or a material that is not scenery under a patched root) with
   * `material.userData.occluderFade = false` before it is first drawn;
   * `= plant(…)` and `= trunk()` make an instanced plant or trunk give way instead of being cut.
   */
  patch(material: Material, near = false): void {
    if (material.userData.occluderFade === false) return;
    const own = this.own.get(material) ?? {
      ocNearOn: { value: 0 },
      ocShape: { value: new Vector4() },
    };
    const shape = material.userData.occluderFade as GiveWay | undefined;
    if (shape) {
      own.ocNearOn.value = shape.way === 'sink' ? 2 : 3;
      own.ocShape.value.set(shape.height, shape.reach, ...shape.past);
    } else if (near) own.ocNearOn.value = 1;
    if (this.patched.has(material)) return;
    this.patched.add(material);
    this.own.set(material, own);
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
      Object.assign(shader.uniforms, this.uniforms, own);
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', `${OC_PARS_VERTEX}\nvoid main() {`)
        .replace('#include <project_vertex>', OC_VERTEX);
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${OC_PARS_FRAGMENT}\nvoid main() {`)
        .replace('#include <clipping_planes_fragment>', OC_FRAGMENT)
        // After every edit of the leaf's alpha, before it is tested.
        .replace('#include <alphamap_fragment>', OC_LEAF);
    };
    const previousKey = material.customProgramCacheKey.bind(material);
    material.customProgramCacheKey = () => `${previousKey()}|occ`;
    material.needsUpdate = true;
  }
}

const glsl = (x: number) => x.toFixed(3);

const OC_UNIFORMS = /* glsl */ `varying vec3 vOcWorld;
uniform float ocOn;
uniform vec3 ocCam;
uniform vec3 ocFeet;
uniform float ocTargetHeight;
uniform float ocMargin;
uniform float ocMarginFraction;
uniform vec3 ocFwd;
uniform float ocNearOn;`;

const vec2 = (r: readonly [number, number]) => `vec2( ${glsl(r[0])}, ${glsl(r[1])} )`;

const PLANT = plant(1);
const TRUNK = trunk();

/** `roomScale` in GLSL. */
const OC_PARS_VERTEX = /* glsl */ `${OC_UNIFORMS}
uniform vec4 ocShape;
float ocAway( vec3 at, vec3 base, float h ) {
  return length( at - vec3( base.x, clamp( at.y, base.y, base.y + h ), base.z ) );
}
float ocClear( vec3 d, vec3 base, float h, float r, vec2 sight ) {
  float flatLen = max( length( d.xz ), 1e-2 );
  float t = dot( base.xz - ocCam.xz, d.xz ) / ( flatLen * flatLen );
  float room = ocAway( ocCam + d * clamp( t, 0.0, 1.0 ), base, h ) - r;
  return max( smoothstep( sight.x, sight.y, room ),
    smoothstep( ocShape.z, ocShape.w, ( t - 1.0 ) * flatLen ) );
}
float ocRoomScale( vec3 base, float h, float r, vec2 near, vec2 sight ) {
  vec3 ab = ocFeet + vec3( 0.0, ocTargetHeight, 0.0 ) - ocCam;
  float len = max( length( ab ), 1e-2 );
  return min( smoothstep( near.x, near.y, ocAway( ocCam, base, h ) - r ),
    min( ocClear( ab, base, h, r, sight ), ocClear( ocFwd * len, base, h, r, sight ) ) );
}`;

const OC_VERTEX = /* glsl */ `
  #ifdef USE_INSTANCING
    // Towards its own root or axis: the model stands on its origin.
    if ( ocOn > 0.5 && ocNearOn > 1.5 ) {
      vec3 ocBase = ( modelMatrix * vec4( instanceMatrix[ 3 ].xyz, 1.0 ) ).xyz;
      float ocSize = length( instanceMatrix[ 1 ].xyz );
      vec2 ocBody = ocShape.xy * ocSize;
      if ( ocNearOn < 2.5 )
        transformed *= ocRoomScale( ocBase, ocBody.x, ocBody.y, ${vec2(PLANT.near)}, ${vec2(PLANT.sight)} );
      else {
        float ocWide = ocRoomScale( ocBase, ocBody.x, ocBody.y, ${vec2(TRUNK.near)}, ${vec2(TRUNK.sight)} );
        transformed.xz *= mix( ocWide, 1.0, smoothstep( ${glsl(TRUNK_TOP[0])}, ${glsl(TRUNK_TOP[1])}, transformed.y * ocSize ) );
      }
    }
  #endif
  #include <project_vertex>
  {
    vec4 ocW = vec4( transformed, 1.0 );
    #ifdef USE_INSTANCING
      ocW = instanceMatrix * ocW;
    #endif
    vOcWorld = ( modelMatrix * ocW ).xyz;
  }`;

const OC_PARS_FRAGMENT = /* glsl */ `${OC_UNIFORMS}
uniform float ocNearRadius;
uniform float ocFarRadius;
uniform float ocRim;
uniform float ocFloor;
uniform float ocViewRadius;
uniform float ocNearFade;
uniform float ocNearSoft;
uniform float ocLeafFade;
uniform float ocLeafSoft;
#if defined( USE_MAP ) && defined( USE_ALPHATEST )
  #define OC_LEAFY
#endif`;

const OC_FRAGMENT = /* glsl */ `#include <clipping_planes_fragment>
  float ocCut = 0.0;
  if ( ocOn > 0.5 && ocNearOn < 1.5 && vOcWorld.y >= ocFeet.y + ocFloor ) {
    vec3 ocTarget = ocFeet + vec3( 0.0, ocTargetHeight, 0.0 );
    vec3 ocAB = ocTarget - ocCam;
    float ocLen2 = max( dot( ocAB, ocAB ), 1e-4 );
    float ocLen = sqrt( ocLen2 );
    float ocKeep = min( ocMargin / ocLen, ocMarginFraction );
    vec3 ocRel = vOcWorld - ocCam;
    float ocT = clamp( dot( ocRel, ocAB ) / ocLen2, 0.0, 1.0 );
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
    #ifdef OC_LEAFY
      float ocNR = ocLeafFade;
      float ocSoft = ocLeafSoft;
    #else
      float ocNR = min( ocNearFade, ocReach );
      float ocSoft = ocNearSoft;
    #endif
    ocCut = max( ocCut, ocNearOn * ( 1.0 - smoothstep( ocNR - ocSoft, ocNR, length( ocRel ) ) ) );
    #ifdef OC_LEAFY
      if ( ocCut >= 1.0 ) discard;
    #else
      if ( ocCut > 0.5 ) discard;
    #endif
  }`;

/** A leaf's blurred alpha is high in its middle and low at its edge: thin it from the edge in. */
const OC_LEAF = /* glsl */ `#include <alphamap_fragment>
  #ifdef OC_LEAFY
    if ( ocCut > 0.0 )
      diffuseColor.a = min( diffuseColor.a,
        alphaTest + ( texture2D( map, vMapUv, 3.0 ).a - ocCut * 1.05 ) * 6.0 );
  #endif`;
