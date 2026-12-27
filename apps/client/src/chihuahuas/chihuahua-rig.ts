/**
 * The chihuahua body every type shares (#63, built by `pnpm assets:chihuahua`), and how a type's
 * look is painted onto it.
 *
 * The coat's vertex colours in the file are masks, not colours: light points, dark points, bare
 * skin, and how open the surface is to the sky. A type's coat is those masks mixed with its four
 * colours into one small colour attribute; everything else (shape, skeleton, clips, detail map,
 * materials) is shared between types. All three materials are the players' `skin` surface with
 * vertex colours, so chihuahuas compile no shader program of their own.
 */
import type { ChihuahuaLook } from '@fch/content';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  type AnimationClip,
  type MeshStandardMaterial,
  type Object3D,
  type Texture,
  SkinnedMesh,
} from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { AssetManager } from '../assets/asset-manager';
import type { GLTF } from '../assets/three-loaders';
import type { DetailMaterial } from '../characters/surfaces';
import {
  loadSimplifier,
  lowDetailIndex,
  prepareLowDetail,
  type Simplify,
} from '../characters/low-detail';
import { applySurfaces, prepareDetailMap, type SurfaceSpec } from '../characters/surfaces';

export const CHIHUAHUA_MODEL = 'models/chihuahua';
const FUR = 'textures/fur-detail';

/** Clips in the model, by name. */
export const CHIHUAHUA_CLIPS = [
  'Idle',
  'Walk',
  'Trot',
  'Run',
  'Sprint',
  'Attack',
  'Bark',
  'Growl',
  'Hurt',
  'Downed',
  'Happy',
] as const;
export type ChihuahuaClip = (typeof CHIHUAHUA_CLIPS)[number];

const surface = (s: Omit<SurfaceSpec, 'kind' | 'detail' | 'tile'>): SurfaceSpec => ({
  kind: 'skin',
  detail: FUR,
  tile: 0.036,
  // Fur scatters light evenly: skin's red falloff made the coat look bald.
  wrap: [0.26, 0.24, 0.2],
  ...s,
});
/** Agent's choice: a short, slightly glossy coat; wet nose and eyes; oiled leather. */
export const CHIHUAHUA_SURFACES: Readonly<Record<string, SurfaceSpec>> = {
  Coat: surface({
    normalScale: 0.55,
    roughness: 0.66,
    roughnessDetail: 0.6,
    albedoDetail: 0.75,
    lowDetail: 0.4,
  }),
  Trim: surface({
    normalScale: 0.05,
    roughness: 0.34,
    roughnessDetail: 0,
    albedoDetail: 0.1,
    lowDetail: 0.4,
  }),
  Eyes: surface({ normalScale: 0, roughness: 0.14, roughnessDetail: 0, albedoDetail: 0 }),
};

export interface LoadedChihuahua {
  source: Object3D;
  clips: Readonly<Record<ChihuahuaClip, AnimationClip>>;
}

const surfaced = new WeakSet<Object3D>();

/** Load the shared body. Pair with `releaseChihuahua`. */
export async function loadChihuahua(assets: AssetManager): Promise<LoadedChihuahua> {
  const [model, fur, simplify] = await Promise.all([
    assets.acquire<GLTF>(CHIHUAHUA_MODEL),
    assets.acquire<Texture>(FUR),
    loadSimplifier(),
  ]);
  return prepareChihuahua(model, fur, simplify);
}

/** Give a loaded body its materials (once per model) and find its clips. */
export function prepareChihuahua(model: GLTF, fur: Texture, simplify: Simplify): LoadedChihuahua {
  if (!surfaced.has(model.scene)) {
    model.scene.traverse((o) => {
      if (!(o instanceof SkinnedMesh)) return;
      whiteIfUnpainted(o.geometry as BufferGeometry);
      (o.material as MeshStandardMaterial).vertexColors = true;
    });
    applySurfaces(model.scene, CHIHUAHUA_SURFACES, new Map([[FUR, prepareDetailMap(fur)]]));
    prepareLowDetail(model.scene, CHIHUAHUA_SURFACES, simplify);
    surfaced.add(model.scene);
  }
  const clips = {} as Record<ChihuahuaClip, AnimationClip>;
  for (const name of CHIHUAHUA_CLIPS) {
    const clip = model.animations.find((a) => a.name === name);
    if (!clip) throw new Error(`${CHIHUAHUA_MODEL} has no clip "${name}"`);
    clips[name] = clip;
  }
  return { source: model.scene, clips };
}
export function releaseChihuahua(assets: AssetManager): void {
  assets.release(CHIHUAHUA_MODEL);
  assets.release(FUR);
}

/** Every mesh has vertex colours, so all three materials share one shader program. */
function whiteIfUnpainted(geometry: BufferGeometry): void {
  if (geometry.getAttribute('color')) return;
  const n = geometry.getAttribute('position').count;
  geometry.setAttribute('color', new BufferAttribute(new Uint8Array(n * 3).fill(255), 3, true));
}

/** One vertex's coat colour (linear) from its masks. */
export function coatColor(
  look: ChihuahuaLook['coat'],
  [light, dark, skin, open]: readonly [number, number, number, number],
  out = new Color(),
): Color {
  const c = coatPalette(look);
  return out
    .copy(c.base)
    .lerp(c.light, light)
    .lerp(c.dark, dark)
    .lerp(c.skin, skin)
    .multiplyScalar(open);
}
const palettes = new WeakMap<
  ChihuahuaLook['coat'],
  Record<'base' | 'light' | 'dark' | 'skin', Color>
>();
function coatPalette(coat: ChihuahuaLook['coat']) {
  let p = palettes.get(coat);
  if (!p) {
    p = {
      base: new Color(coat.base),
      light: new Color(coat.light),
      dark: new Color(coat.dark),
      skin: new Color(coat.skin),
    };
    palettes.set(coat, p);
  }
  return p;
}

/** A geometry on another's buffers, so it can have its own index or one attribute replaced. */
function sharing(source: BufferGeometry, index: BufferAttribute | null): BufferGeometry {
  const g = new BufferGeometry();
  for (const name of Object.keys(source.attributes))
    g.setAttribute(name, source.getAttribute(name));
  g.setIndex(index);
  if (!source.boundingSphere) source.computeBoundingSphere();
  g.boundingSphere = source.boundingSphere!.clone();
  return g;
}

/** The far version of a drawn geometry: the same vertices, fewer triangles. */
const far = new WeakMap<BufferGeometry, BufferGeometry>();
function farOf(drawn: BufferGeometry, source: BufferGeometry): BufferGeometry {
  const index = lowDetailIndex(source);
  if (!index) return drawn;
  let g = far.get(drawn);
  if (!g) far.set(drawn, (g = sharing(drawn, index)));
  return g;
}

/** Painted geometry per look, on the shared one's buffers: only the colours are new. */
const painted = new WeakMap<BufferGeometry, Map<string, BufferGeometry>>();
export function paintCoat(source: BufferGeometry, coat: ChihuahuaLook['coat']): BufferGeometry {
  const key = JSON.stringify(coat);
  const known = painted.get(source) ?? new Map<string, BufferGeometry>();
  painted.set(source, known);
  let g = known.get(key);
  if (g) return g;
  const masks = source.getAttribute('color');
  const colors = new Uint16Array(masks.count * 3);
  const c = new Color();
  for (let i = 0; i < masks.count; i++) {
    coatColor(coat, [masks.getX(i), masks.getY(i), masks.getZ(i), masks.getW(i)], c);
    colors[i * 3] = Math.round(Math.min(1, c.r) * 65535);
    colors[i * 3 + 1] = Math.round(Math.min(1, c.g) * 65535);
    colors[i * 3 + 2] = Math.round(Math.min(1, c.b) * 65535);
  }
  // A shallow copy: the same attributes and index, one replaced.
  g = sharing(source, source.index);
  g.setAttribute('color', new BufferAttribute(colors, 3, true));
  known.set(key, g);
  return g;
}

/** Opaque colours for the trim (the file stores four channels; the shader wants three). */
export function dropAlpha(source: BufferGeometry): BufferGeometry {
  const c = source.getAttribute('color');
  if (c.itemSize === 3) return source;
  const out = new Uint16Array(c.count * 3);
  for (let i = 0; i < c.count; i++)
    for (let k = 0; k < 3; k++) out[i * 3 + k] = Math.round(c.getComponent(i, k) * 65535);
  source.setAttribute('color', new BufferAttribute(out, 3, true));
  return source;
}

export interface ChihuahuaBody {
  root: Object3D;
  /** This animal's own eyes, so each can dim or flare. */
  eyes: DetailMaterial;
  meshes: readonly BodyMesh[];
}
export interface BodyMesh {
  mesh: SkinnedMesh;
  near: BufferGeometry;
  far: BufferGeometry;
  castsShadow: boolean;
  /** Too small to see from afar: collar, nose, teeth, claws. */
  small: boolean;
}
/** One animal of a look. */
export function buildChihuahua(loaded: LoadedChihuahua, look: ChihuahuaLook): ChihuahuaBody {
  const root = cloneSkinned(loaded.source);
  let eyes: DetailMaterial | undefined;
  const meshes: BodyMesh[] = [];
  root.traverse((o) => {
    if (!(o instanceof SkinnedMesh)) return;
    o.castShadow = o.receiveShadow = true;
    const m = o.material as DetailMaterial;
    const source = o.geometry as BufferGeometry;
    if (m.name === 'Coat') o.geometry = paintCoat(o.geometry as BufferGeometry, look.coat);
    else if (m.name === 'Trim') dropAlpha(o.geometry as BufferGeometry);
    else if (m.name === 'Eyes') {
      eyes = m.clone();
      // Almost all of what the eye shows is its glow.
      eyes.color.set(look.eyes).multiplyScalar(0.05);
      eyes.emissive.set(look.eyes);
      o.material = eyes;
      o.castShadow = false;
    }
    const near = o.geometry as BufferGeometry;
    meshes.push({
      mesh: o,
      near,
      far: farOf(near, source),
      castsShadow: o.castShadow,
      small: m.name === 'Trim',
    });
  });
  if (!eyes) throw new Error(`${CHIHUAHUA_MODEL} has no Eyes`);
  return { root, eyes, meshes };
}
