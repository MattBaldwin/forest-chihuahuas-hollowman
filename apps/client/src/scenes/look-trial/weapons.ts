import {
  Color,
  DataTexture,
  type Material,
  Mesh,
  type MeshStandardMaterial,
  type Object3D,
  type Texture,
} from 'three';
import type { ItemHold } from '../../items/hold';
import { paintedMaterial } from './painted';

/**
 * What a hand holds, in the trial's light (#393). The items' own material has no fill of its own as
 * everything here has, and by night the side of a stick away from the lamp was a black hole. They
 * wear the figures' surface instead: the guardian has its program loaded already, so it costs none.
 */
export function dressHeld(models: {
  items(): readonly string[];
  get(
    id: string,
  ): { readonly object: Object3D; readonly hold: Pick<ItemHold, 'painted'> } | undefined;
}): void {
  for (const id of models.items()) {
    const { object, hold } = models.get(id)!;
    const wear = (own: Material): Material => {
      const { map, normalMap, color, roughness } = own as MeshStandardMaterial;
      const paint = {
        color: map ?? plain(255, 255),
        relief: normalMap ?? plain(128, 255),
        topFirst: true,
      };
      const lit = new Color(...(hold.painted ?? PLAIN)).multiply(color);
      return paintedMaterial(paint, { color: lit, roughness: map ? 0.9 : roughness });
    };
    object.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const own = o.material as Material | Material[];
      o.material = Array.isArray(own) ? own.map(wear) : wear(own);
    });
  }
}

/** The surface lights a thing's dark side, so its own colour is held back, or by day it is bleached. */
const PLAIN = [0.8, 0.8, 0.8] as const;

/** For what has no texture: one point of this red and green, and of this blue. */
function plain(redGreen: number, blue: number): Texture {
  const t = new DataTexture(new Uint8Array([redGreen, redGreen, blue, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}
