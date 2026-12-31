/**
 * Contact shadows (#198): a soft dark blob on the ground under every character, so feet read as
 * standing on it in any light. Without one, an overcast day (no visible shadow-casting light)
 * left figures looking as if they hovered, even with their soles on the terrain.
 *
 * One pool draws every blob as a single instanced mesh with one shared material: one draw call
 * and one shader program, whatever the number of characters. Anything with a footprint can cast
 * one (players, remote players, bots, and later creatures): each frame, `begin()`, then `add()`
 * per caster, then `end()`. A blob is sized from the caster's footprint, and fades and spreads as
 * the caster rises off the ground, so a jump reads as a jump. It needs no shadow maps and runs on
 * every preset, the software Low one included.
 *
 * The material darkens what is already drawn (`dst × (1 − k)`), so the blob tints the ground under
 * it by its own lighting instead of painting a grey disc over it. Only the ground is in shadow, not
 * the air in front of it, so it adds back `k ×` the fog there: without that, the shade under far
 * trees at night showed as black dashes in the fog (#259).
 */
import {
  Color,
  CustomBlending,
  DataTexture,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Matrix4,
  MeshBasicMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  Quaternion,
  RGBAFormat,
  Vector3,
  ZeroFactor,
} from 'three';

/** Where a caster stands this frame. */
export interface Footprint {
  /** Centre of the contact on the ground plane (world). */
  x: number;
  z: number;
  /** The ground's height there. */
  ground: number;
  /** The ground's rise per metre along x and z there (level when omitted): the blob lies on it. */
  slopeX?: number;
  slopeZ?: number;
  /** How much longer than wide it is (1 when omitted), and which way that is (world). */
  long?: number;
  alongX?: number;
  alongZ?: number;
  /** Half the footprint's width (metres), before the blob's soft edge. */
  radius: number;
  /** How far apart the feet stand, if both are down and have shades of their own (metres). */
  apart?: number;
  /** How far the caster's lowest point is above the ground (metres; ≤ 0 standing on it). */
  height: number;
  /** How much of the caster shows (1 when omitted): one drawn see-through has as faint a shade. */
  shown?: number;
}

/** Tunables (agent's choice). */
export const CONTACT_SHADOW = {
  /** Darkness at the centre, standing on the ground (0..1). */
  strength: 0.7,
  /** The blob's radius as a multiple of the footprint's (the soft edge reaches past the feet). */
  spread: 1.5,
  /** Height (metres) at which the blob has faded out completely. */
  fadeHeight: 1.2,
  /** How much wider it grows per metre of height (a higher caster's shadow is softer). */
  growPerMetre: 0.5,
  /**
   * Both feet down and set wide apart, as in a lunge: from this far to that (metres), the blob gives
   * way to this share. Its dark middle would lie between them, where nobody stands (#326).
   */
  wideFrom: 0.7,
  wideTo: 0.95,
  wideShare: 0.25,
  /** Lift off the terrain as drawn (metres). */
  lift: 0.004,
  /**
   * How much nearer the camera the blob counts as, for the depth test only (metres). The blob is
   * flat and the terrain creases, so ground rising beside the feet cut it with a hard edge (#262).
   * Characters are drawn after it, so it can't darken a shoe.
   */
  pull: 0.35,
  /** Camera distance (metres) over which far blobs fade out, where the fog hides feet anyway. */
  fadeFrom: 30,
  fadeTo: 45,
};

/**
 * The solid things' drawing order: the props (0), the ground under them, which costs the most per
 * pixel, the blobs on it, and the characters, whose feet then cover the blobs (#262).
 */
export const GROUND_ORDER = 1;
export const CONTACT_SHADOW_ORDER = 2;
export const CHARACTER_ORDER = 3;

const SIZE = 64;

const CORE = 0.3;

/** A radial falloff, darkest in the middle. */
function blobTexture(): DataTexture {
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = (x + 0.5) / SIZE - 0.5;
      const dy = (y + 0.5) / SIZE - 0.5;
      const r = Math.min(1, Math.hypot(dx, dy) * 2);
      // A flat core under the feet out to `CORE` of the radius, then a smoothstep to zero at the
      // rim (no visible edge). A narrower profile hid all its darkness under the feet.
      const t = Math.min(1, Math.max(0, (r - CORE) / (1 - CORE)));
      const s = 1 - t * t * (3 - 2 * t);
      const v = Math.round(255 * s);
      const i = (y * SIZE + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  const tex = new DataTexture(data, SIZE, SIZE, RGBAFormat);
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * What the shade under a character darkens toward (linear light): black, unless the look sets it. Over
 * a tree's shade several of these patches were a black hole; they stop at this tone instead (#326).
 */
export const CONTACT_FLOOR = { value: new Color(0, 0, 0) };
const BLACK = { value: new Color(0, 0, 0) };

/**
 * The soft dark blob's material: black (or `floor`), as strong as the texture times the instance's colour. The
 * fog turns the black into the fog's light in front of it, then three premultiplies by the strength
 * k: `dst × (1 − k) + k × fog`, exactly the ground darkened behind the same fog.
 * `pull`: see `CONTACT_SHADOW.pull`. A uniform, so characters and trees share one program.
 */
export function contactBlobMaterial(
  map: DataTexture = blobTexture(),
  pull = 0,
  floor: { value: Color } = BLACK,
): MeshBasicMaterial {
  const material = new MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    premultipliedAlpha: true,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    // Alpha untouched: the scene target's alpha is its coverage, and zeroing it let the
    // background show through as a pale square.
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
    fog: true,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  material.name = 'contact-shadow';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.blobPull = { value: pull };
    shader.uniforms.blobFloor = floor;
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float blobPull;\nvoid main() {')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        float away = length( mvPosition.xyz );
        float near = 1.0 - min( blobPull / max( away, 0.001 ), 0.5 );
        vec4 pulled = projectionMatrix * vec4( mvPosition.xyz * near, 1.0 );
        gl_Position.z = pulled.z / pulled.w * gl_Position.w;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 blobFloor;\nvoid main() {')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      diffuseColor = vec4( blobFloor, diffuseColor.r );`,
      );
  };
  material.customProgramCacheKey = () => 'contact-shadow';
  return material;
}

const UP = new Vector3(0, 1, 0);
const FACE = new Vector3(0, 0, 1);
const ROUND = new Quaternion();
const FLAT = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);

/** The pool of every character's contact shadow. */
export class ContactShadows {
  readonly mesh: InstancedMesh;
  private readonly material: MeshBasicMaterial;
  private readonly texture: DataTexture;
  private readonly capacity: number;
  private count = 0;
  /**
   * The ground's height, where it is sculpted finely enough to cut a flat blob: each blob is then
   * raised clear of it. Used in place of the footprint's own slope.
   */
  slopeOf: ((x: number, z: number) => number) | null = null;
  private readonly q = new Quaternion();
  private readonly n = new Vector3();
  private readonly eye = new Vector3();
  private readonly m = new Matrix4();
  private readonly p = new Vector3();
  private readonly s = new Vector3();
  private readonly up = new Vector3();
  private readonly turn = new Quaternion();
  private readonly color: InstancedBufferAttribute;

  constructor(capacity = 32) {
    this.capacity = capacity;
    this.texture = blobTexture();
    this.material = contactBlobMaterial(this.texture, CONTACT_SHADOW.pull, CONTACT_FLOOR);
    // Drawn with the solid things, before the characters, who then cover it. The see-through
    // pass comes too late for that: the shoes are there already.
    this.material.transparent = false;
    this.material.polygonOffset = false;
    const geometry = new PlaneGeometry(1, 1);
    this.mesh = new InstancedMesh(geometry, this.material, capacity);
    this.mesh.name = 'contact-shadows';
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.color = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.color.setUsage(DynamicDrawUsage);
    this.mesh.instanceColor = this.color;
    // Blobs are spread over the whole map; the pool is one draw, never culled as a whole.
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    // Drawn after the opaque ground it darkens, before other transparent effects.
    this.mesh.renderOrder = CONTACT_SHADOW_ORDER;
    this.mesh.count = 0;
  }

  /** Start a frame. `eye` is the camera position, for the distance fade. */
  begin(eye: Vector3): void {
    this.eye.copy(eye);
    this.count = 0;
  }

  /** One caster's blob for this frame (ignored once the pool is full, or for a bad footprint). */
  add(f: Footprint): void {
    if (this.count >= this.capacity) return;
    if (!Number.isFinite(f.ground) || !Number.isFinite(f.x) || !Number.isFinite(f.z)) return;
    const T = CONTACT_SHADOW;
    const wide = MathUtils.smoothstep(f.apart ?? 0, T.wideFrom, T.wideTo);
    const k =
      (f.shown ?? 1) *
      contactShadowStrength(f.height, Math.hypot(f.x - this.eye.x, f.z - this.eye.z)) *
      MathUtils.lerp(1, T.wideShare, wide);
    if (k <= 0) return;
    const lift = Math.max(0, f.height);
    const size = 2 * f.radius * T.spread * (1 + T.growPerMetre * lift);
    const i = this.count++;
    this.p.set(f.x, f.ground + T.lift, f.z);
    this.s.set(size, size, 1);
    // `||`: no slope is known at the edge of the loaded ground (NaN).
    this.up.set(-(f.slopeX || 0), 1, -(f.slopeZ || 0)).normalize();
    this.turn.setFromUnitVectors(UP, this.up).multiply(FLAT);
    const long = f.long ?? 1;
    const turn = this.slopeOf ? this.lie(f, (size / 2) * long) : this.turn;
    if (long > 1) {
      // The plane's own x runs along the body (it lies on its back, so round it turns by z).
      turn.multiply(ROUND.setFromAxisAngle(FACE, Math.atan2(-(f.alongZ ?? 0), f.alongX ?? 0)));
      this.s.x *= long;
    }
    this.m.compose(this.p, turn, this.s);
    this.mesh.setMatrixAt(i, this.m);
    this.color.setXYZ(i, k, k, k);
  }

  /**
   * Turned to the slope across the footprint (`e`: the blob's radius), and raised until no part of
   * the ground under it stands through. Moves `this.p`.
   */
  private lie(f: Footprint, e: number): Quaternion {
    const h = this.slopeOf!;
    this.n
      .set(h(f.x - e, f.z) - h(f.x + e, f.z), 2 * e, h(f.x, f.z - e) - h(f.x, f.z + e))
      .normalize();
    const { x, y, z } = this.n;
    let over = 0;
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 4;
      const r = i < 8 ? e : e / 2;
      const [dx, dz] = [Math.cos(a) * r, Math.sin(a) * r];
      over = Math.max(over, h(f.x + dx, f.z + dz) - (f.ground - (x * dx + z * dz) / y));
    }
    this.p.y += over;
    return this.q.setFromUnitVectors(UP, this.n).multiply(FLAT);
  }

  /** Finish the frame: upload this frame's blobs. */
  end(): void {
    this.mesh.count = this.count;
    if (this.count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.color.needsUpdate = true;
    }
  }

  /** Blobs drawn this frame (for tests). */
  get drawn(): number {
    return this.count;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}

/**
 * A blob's centre darkness for a caster `height` metres off the ground and `distance` metres
 * from the camera: full on the ground, fading out by `fadeHeight`, and out past the fog.
 */
export function contactShadowStrength(height: number, distance: number): number {
  const T = CONTACT_SHADOW;
  const h = Math.min(1, Math.max(0, height) / T.fadeHeight);
  const d = Math.min(1, Math.max(0, (distance - T.fadeFrom) / (T.fadeTo - T.fadeFrom)));
  const k = T.strength * (1 - h) * (1 - h) * (1 - d);
  return k > 1e-3 ? k : 0;
}
