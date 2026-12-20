import type { Camera } from 'three';

let current: Camera | null = null;

/**
 * The camera the player is looking through this frame (the third-person camera sets itself each
 * update). Read-only consumers such as the spatial audio listener (#75) follow it without the
 * scene having to hand it around.
 */
export function activeCamera(): Camera | null {
  return current;
}

export function setActiveCamera(camera: Camera | null): void {
  current = camera;
}
