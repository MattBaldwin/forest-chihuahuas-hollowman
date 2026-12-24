import { initSim } from '@fch/sim';

/**
 * Initialise the sim and return Rapier's own WebAssembly memory (#301), for tests that check a
 * Rapier world is freed. That memory grows only when Rapier's allocator needs more room and never
 * shrinks, so after a warm-up its size counts only what Rapier still holds: unlike
 * `process.memoryUsage()`, garbage collection timing can't change it.
 *
 * Call it in place of `initSim()` in the file's `beforeAll`. Vitest gives each test file its own
 * modules, so Rapier is instantiated here, while the hook listens.
 */
export async function initSimWithRapierMemory(): Promise<WebAssembly.Memory> {
  const original = WebAssembly.instantiate;
  let memory: WebAssembly.Memory | null = null;
  const hooked = async (...args: Parameters<typeof WebAssembly.instantiate>) => {
    const result: unknown = await (original as (...a: unknown[]) => Promise<unknown>)(...args);
    const instance =
      (result as { instance?: WebAssembly.Instance }).instance ?? (result as WebAssembly.Instance);
    // Rapier's instance: the one with its collider-set bindings.
    if ('__wbg_rawcolliderset_free' in instance.exports) {
      memory = instance.exports.memory as WebAssembly.Memory;
    }
    return result;
  };
  WebAssembly.instantiate = hooked as typeof WebAssembly.instantiate;
  try {
    await initSim();
  } finally {
    WebAssembly.instantiate = original;
  }
  if (!memory) throw new Error('Rapier was instantiated before this hook: no memory to measure');
  return memory;
}
