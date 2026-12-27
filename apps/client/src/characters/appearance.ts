import {
  FACE_VARIANTS,
  type Appearance,
  type BodyType,
  type BottomStyle,
  type FacialHairStyle,
  type FootwearStyle,
  type HairStyle,
  type TopStyle,
} from '@fch/protocol';
import { type Color, type Material, Mesh, type Object3D } from 'three';
import { setScalpLine } from './scalp';
import type { SurfaceSpec } from './surfaces';

/** Which appearance colour tints a material. */
export type ColorSlot = 'skin' | 'hair' | 'facialHair' | 'primary' | 'secondary' | 'accent';

/** Style → names of the modular mesh nodes shown for it. */
type PartMap<S extends string> = Readonly<Partial<Record<S, readonly string[]>>>;

/**
 * How a rig expresses an `Appearance` on its shared skeleton. Rigs differ in what they offer
 * (the placeholder robot has no hair meshes), so this is data per rig, and `applyAppearance`
 * applies whatever the map covers. It never reads the age band: age-dependent presentation
 * (gore) goes through the content gore policy.
 */
export interface RigAppearance {
  /** The model's standing height in metres at the rig's base scale. */
  baseHeight: number;
  /** Horizontal (x/z) scale per body type. */
  girth: Readonly<Record<BodyType, number>>;
  /** Material name in the GLB → the colour that replaces its base colour. */
  materials: Readonly<Record<string, ColorSlot>>;
  /** Material name → how much of its slot's colour it keeps (1 when omitted): worn, darker parts. */
  shades?: Readonly<Record<string, number>>;
  /**
   * Surface override for every material (standard PBR materials only), for models exported
   * shinier than the art direction allows: cloth and skin are matte.
   */
  surface?: { roughness: number; metalness: number };
  /**
   * Material name in the GLB → its surface detail (`surfaces.ts`): textured skin, cloth and
   * hair. These materials keep their own roughness instead of `surface`.
   */
  surfaces?: Readonly<Record<string, SurfaceSpec>>;
  /** Morph target weights per face variant (index = `Appearance.face`). */
  faces: readonly Readonly<Record<string, number>>[];
  /** Modular meshes per part. A node listed for any style of a part shows only for that style. */
  parts?: {
    hair?: PartMap<HairStyle>;
    facialHair?: PartMap<FacialHairStyle>;
    top?: PartMap<TopStyle>;
    bottom?: PartMap<BottomStyle>;
    footwear?: PartMap<FootwearStyle>;
  };
}

function slotColor(appearance: Appearance, slot: ColorSlot): string {
  switch (slot) {
    case 'skin':
      return appearance.skinTone;
    case 'hair':
      return appearance.hair.color;
    case 'facialHair':
      return appearance.facialHair.color;
    default:
      return appearance.colors[slot];
  }
}

/** Scale factors for the model root: height on y, height × girth on x/z. */
export function appearanceScale(
  appearance: Appearance,
  map: RigAppearance,
): { x: number; y: number; z: number } {
  const h = appearance.height / map.baseHeight;
  const g = map.girth[appearance.bodyType];
  return { x: h * g, y: h, z: h * g };
}

const OWN_MATERIAL = Symbol('ownMaterial');
type Tintable = Material & {
  color?: Color;
  roughness?: number;
  metalness?: number;
  [OWN_MATERIAL]?: true;
};

/** Clone a mesh's materials once, so tinting one character never recolours its clones. */
function ownMaterials(mesh: Mesh): Tintable[] {
  const list = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Tintable[];
  const owned = list.map((m) => {
    if (m[OWN_MATERIAL]) return m;
    const copy = m.clone() as Tintable;
    copy.name = m.name;
    copy[OWN_MATERIAL] = true;
    return copy;
  });
  mesh.material = Array.isArray(mesh.material) ? owned : (owned[0] as Material);
  return owned;
}

/**
 * Apply an appearance to one character model (a skinned clone of the rig): tint materials,
 * set face morphs, show the modular parts for each style, and return the root scale to use.
 * Safe to call again with a new appearance.
 */
export function applyAppearance(
  model: Object3D,
  appearance: Appearance,
  map: RigAppearance,
): { x: number; y: number; z: number } {
  const face = map.faces[Math.min(appearance.face, FACE_VARIANTS - 1)] ?? {};
  const shown = new Set<string>();
  const managed = new Set<string>();
  const parts = map.parts ?? {};
  const styles: [PartMap<string> | undefined, string][] = [
    [parts.hair, appearance.hair.style],
    [parts.facialHair, appearance.facialHair.style],
    [parts.top, appearance.clothing.top],
    [parts.bottom, appearance.clothing.bottom],
    [parts.footwear, appearance.clothing.footwear],
  ];
  for (const [part, style] of styles) {
    if (!part) continue;
    for (const [key, nodes] of Object.entries(part)) {
      for (const node of nodes ?? []) {
        managed.add(node);
        if (key === style) shown.add(node);
      }
    }
  }

  model.traverse((node) => {
    if (managed.has(node.name)) node.visible = shown.has(node.name);
    if (!(node instanceof Mesh)) return;
    for (const material of ownMaterials(node)) {
      const slot = map.materials[material.name];
      if (slot && material.color) {
        material.color.set(slotColor(appearance, slot));
        material.color.multiplyScalar(map.shades?.[material.name] ?? 1);
      }
      const own = map.surfaces?.[material.name] !== undefined;
      if (
        map.surface &&
        !own &&
        material.roughness !== undefined &&
        material.metalness !== undefined
      ) {
        material.roughness = map.surface.roughness;
        material.metalness = map.surface.metalness;
      }
    }
    const dict = node.morphTargetDictionary;
    const influences = node.morphTargetInfluences;
    if (dict && influences) {
      for (const [name, index] of Object.entries(dict)) influences[index] = face[name] ?? 0;
    }
  });
  // The skin's soft hairline follows whichever scalp hair is shown now, in its colour.
  setScalpLine(model);
  return appearanceScale(appearance, map);
}
