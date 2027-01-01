import type { MeshBasicMaterial } from 'three';
import { CONTACT_FLOOR, contactBlobMaterial } from '../../engine/contact-shadows';

let shared: MeshBasicMaterial | null = null;

/**
 * The dark under a boot or a paw: one material for every figure, the player's included. The game
 * puts its height fog into the materials of whoever it draws as a player, and a second material
 * that never got it was a program of its own (Low allows 40).
 */
export function contactShade(): MeshBasicMaterial {
  if (!shared) {
    shared = contactBlobMaterial(undefined, 0, CONTACT_FLOOR);
    shared.userData.occluderFade = false;
  }
  return shared;
}

/**
 * How dark the ground gets under them by day (linear light), at most: earth in the deepest shade of a
 * tree, and a bit. By night they are as dark as ever.
 */
const FLOOR = [0.021, 0.015, 0.009] as const;
export function contactFloor(day: number): void {
  CONTACT_FLOOR.value.setRGB(...FLOOR).multiplyScalar(day);
}

/** The next game's fog is another one: it gets a material of its own. */
export function dropContactShade(): void {
  shared?.map?.dispose();
  shared?.dispose();
  shared = null;
  contactFloor(0);
}
