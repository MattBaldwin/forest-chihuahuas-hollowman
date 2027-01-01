import type { ColorRepresentation, MeshStandardMaterial, Object3D } from 'three';

/*
 * One 3D model per item (#194, ADR 0047). A model is keyed by the item's `asset` ref in content
 * (`models/items/<name>`) and lives in its own file under `items/models/`, discovered by
 * `registry.ts`. Inventory icons are rendered from these models at build time; world drops and
 * held items reuse the same models (follow-ups to #194).
 */

/** Options for a tiling PBR surface from the `items` bundle. */
export interface SurfaceOptions {
  /** Texture repeats over the UV square, [u, v]. */
  repeat?: readonly [number, number];
  /** Multiplied with the colour map (the hue, for a grey scan). */
  color?: ColorRepresentation;
  /** Multiplied with the roughness map. */
  roughness?: number;
  metalness?: number;
  /** Normal map strength. */
  normalScale?: number;
  /** Multiply with per-vertex colours (`paint`). */
  vertexColors?: boolean;
}

/** What a model's `build` can load. Every ref it loads must be listed in the model's `uses`. */
export interface ItemModelKit {
  /**
   * A copy of a scanned model's scene, with its own geometry and materials to reshape. Its
   * packed occlusion-roughness-metal map is block compressed, which smears the occlusion and
   * metal channels, so only roughness is kept from it: scans are non-metal unless `metal` is set.
   */
  scan(ref: string, options?: { metal?: boolean }): Promise<Object3D>;
  /**
   * A material from the tiling scan `textures/props/item-<name>-{diff,nor,rough}`, with its own
   * texture repeats.
   */
  surface(name: string, options?: SurfaceOptions): Promise<MeshStandardMaterial>;
  /**
   * How finely to build (#341): 1 in the icon studio; less for an item lying on the ground, a few
   * centimetres across on a phone screen, where it must build within a frame or two and cost a
   * few thousand triangles. Procedural models scale their segment counts by it.
   */
  readonly detail: number;
  /** `n` segments at full detail, scaled by `detail`; never fewer than `min` (default 3). */
  segments(n: number, min?: number): number;
  /** A tessellation's longest edge at full detail, lengthened as `detail` falls. */
  edge(length: number): number;
}

/** How the icon camera sees the model. Angles in degrees. */
export interface IconView {
  /** Turn about the vertical axis, applied first. */
  yaw?: number;
  /** Tilt toward the camera (positive shows more of the top). */
  pitch?: number;
  /** Roll in the picture plane (positive is anticlockwise). */
  roll?: number;
  /** Size in the frame, relative to the standard fill (1). */
  zoom?: number;
  /** The studio's rim light, relative to its standard strength (1): lifts a dark item off the ground. */
  rim?: number;
}

export interface ItemModel {
  /** The item's `asset` ref in content, e.g. `models/items/rock`. */
  asset: string;
  /** Every asset ref `build` loads (scans and `textures/props/item-*` maps). */
  uses: readonly string[];
  /** Builds the model in metres, at the item's real size, centred near the origin. */
  build(kit: ItemModelKit): Promise<Object3D>;
  /** Icon framing. */
  icon?: IconView;
}

export function defineItemModel(model: ItemModel): ItemModel {
  return model;
}

/** The three asset refs of a tiling surface, for a model's `uses`. */
export function surfaceRefs(name: string): string[] {
  return ['diff', 'nor', 'rough'].map((m) => `textures/props/item-${name}-${m}`);
}
