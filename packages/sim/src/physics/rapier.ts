/**
 * Rapier (WASM) loading. `@dimforge/rapier3d-compat` embeds its WASM as base64,
 * so the same call works in Node (server, tests) and in a Web Worker (single
 * player). Call `initPhysics()` (or `initSim()`) once before creating a sim.
 */
import RAPIER from '@dimforge/rapier3d-compat';

let ready: Promise<void> | null = null;
let initialized = false;

export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init().then(() => {
    initialized = true;
  });
  return ready;
}

export function isPhysicsReady(): boolean {
  return initialized;
}

export function requireRapier(): typeof RAPIER {
  if (!initialized) {
    throw new Error(
      'Physics is not initialized. Await initSim() (or initPhysics()) before createSim().',
    );
  }
  return RAPIER;
}

export type Rapier = typeof RAPIER;
