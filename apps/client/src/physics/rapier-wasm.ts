/**
 * The Rapier physics WASM, as one separately served file (#161, ADR 0025).
 *
 * The build drops the base64 copy that `@dimforge/rapier3d-compat` inlines in its JS (see
 * `vite.config.ts`) and emits the package's `.wasm` as a hashed asset under the build's base
 * path, so it downloads once and stays in the HTTP cache. The main thread compiles it here, once,
 * with `WebAssembly.compileStreaming` (compiled off the main thread as it downloads), and hands
 * the compiled module to the sim worker: one download and one compile for the page.
 */
// The package's own `rapier_wasm3d_bg.wasm`, aliased in vite.config.ts (its exports hide it).
import rapierWasmUrl from '@fch/rapier-wasm-file?url';

let compiled: Promise<WebAssembly.Module> | null = null;

export { rapierWasmUrl };

/** Compile a fetched `.wasm`, streaming when the server labels it `application/wasm`. */
export async function compileWasm(
  url: string,
  fetchFn: typeof fetch = (input, init) => fetch(input, init),
): Promise<WebAssembly.Module> {
  const response = await fetchFn(url, { credentials: 'same-origin' });
  if (!response.ok) throw new Error(`Rapier WASM: HTTP ${response.status} for ${url}`);
  const type = response.headers.get('content-type') ?? '';
  if (typeof WebAssembly.compileStreaming === 'function' && type.startsWith('application/wasm'))
    return WebAssembly.compileStreaming(response);
  // A host that serves .wasm with another type: compile from the bytes instead.
  return WebAssembly.compile(await response.arrayBuffer());
}

/** The compiled Rapier module (memoized; a failed load is retried on the next call). */
export function rapierModule(): Promise<WebAssembly.Module> {
  compiled ??= compileWasm(rapierWasmUrl).catch((error: unknown) => {
    compiled = null;
    throw error;
  });
  return compiled;
}
