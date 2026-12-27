import type { MeshBasicMaterial } from 'three';
import { contactBlobMaterial } from '../../engine/contact-shadows';

let shared: MeshBasicMaterial | null = null;

/**
 * The dark under a boot or a paw: one material for every figure, the player's included. The game
 * puts its height fog into the materials of whoever it draws as a player, and a second material
 * that never got it was a program of its own (Low allows 40).
 */
export function contactShade(): MeshBasicMaterial {
  if (!shared) {
    shared = contactBlobMaterial();
    shared.userData.occluderFade = false;
  }
  return shared;
}

/** The next game's fog is another one: it gets a material of its own. */
export function dropContactShade(): void {
  shared?.map?.dispose();
  shared?.dispose();
  shared = null;
}
