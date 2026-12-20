/**
 * Rapier (WASM) loading. Call `initPhysics()` (or `initSim()`) once before creating a sim.
 *
 * `@dimforge/rapier3d-compat` embeds its WASM as base64, so a plain `initPhysics()` works
 * anywhere: Node (server, tests) and a browser. The browser client does not ship that copy
 * (#161, ADR 0025): its build rewrites the package's `init` to take a compiled
 * `WebAssembly.Module`, which the client compiles once from the separately served `.wasm` file
 * and passes here as `wasm`. In Node the argument is ignored and the embedded copy is used.
 */
import RAPIER from '@dimforge/rapier3d-compat';

/**
 * A compiled `WebAssembly.Module` (typed loosely: this package is built without DOM or Node
 * types).
 */
export type CompiledWasm = object;
/** The compiled Rapier module, or a promise of one (from `WebAssembly.compileStreaming`). */
export type RapierWasm = CompiledWasm | PromiseLike<CompiledWasm>;

export interface InitPhysicsOptions {
  /** The compiled Rapier WASM. Required by the browser client's build; ignored in Node. */
  wasm?: RapierWasm;
}

let ready: Promise<void> | null = null;
let initialized = false;

/** The package's `init`, as the client build rewrites it (it then reads the module argument). */
type InitWithModule = (module?: CompiledWasm) => Promise<void>;

export function initPhysics(options: InitPhysicsOptions = {}): Promise<void> {
  ready ??= Promise.resolve(options.wasm)
    .then((module) => (RAPIER.init as InitWithModule)(module))
    .then(() => {
      initialized = true;
    })
    .catch((error: unknown) => {
      // Let a later call try again (e.g. the `.wasm` fetch failed while offline).
      ready = null;
      throw error;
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
