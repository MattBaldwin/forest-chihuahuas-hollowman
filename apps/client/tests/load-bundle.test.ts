import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { compileWasm } from '../src/physics/rapier-wasm';
import { SceneManager } from '../src/scenes/scene-manager';
import type { ClientScene, SceneServices } from '../src/scenes/types';
import { RAPIER_INIT_PATTERN, rapierWasmPath, rewriteRapierInit } from '../vite.config';

const rapierBundle = () =>
  readFileSync(
    join(
      dirname(createRequire(import.meta.url).resolve('@dimforge/rapier3d-compat')),
      'rapier.mjs',
    ),
    'utf8',
  );

describe('Rapier packaging (ADR 0025)', () => {
  it('rewrites the compat package’s init to take a compiled module and drops the base64', () => {
    const code = rapierBundle();
    expect(code.length).toBeGreaterThan(4_000_000);
    const out = rewriteRapierInit(code);
    expect(out.length).toBeLessThan(400_000);
    expect(out).not.toMatch(/AGFzbQ/);
    expect(out.match(RAPIER_INIT_PATTERN)).toBeNull();
    expect(out).toContain('module_or_path:m');
  });

  it('fails the build if the package changes shape', () => {
    expect(() => rewriteRapierInit('export function init(){}')).toThrow(/found 0/);
  });

  it('finds the package’s .wasm file', () => {
    const bytes = readFileSync(rapierWasmPath());
    expect([...bytes.subarray(0, 4)]).toEqual([0x00, 0x61, 0x73, 0x6d]);
  });
});

describe('compileWasm', () => {
  // The smallest valid module: magic and version.
  const EMPTY = Uint8Array.of(0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00);
  const respond = (type: string, status = 200) =>
    vi.fn(() =>
      Promise.resolve(new Response(EMPTY, { status, headers: { 'content-type': type } })),
    );

  it('compiles while streaming when served as application/wasm', async () => {
    const streaming = vi.spyOn(WebAssembly, 'compileStreaming');
    const fetchFn = respond('application/wasm');
    const module = await compileWasm('/assets/rapier.wasm', fetchFn);
    expect(module).toBeInstanceOf(WebAssembly.Module);
    expect(fetchFn).toHaveBeenCalledWith('/assets/rapier.wasm', { credentials: 'same-origin' });
    expect(streaming).toHaveBeenCalledTimes(1);
    streaming.mockRestore();
  });

  it('falls back to compiling the bytes when a host sends another type', async () => {
    const module = await compileWasm('/x.wasm', respond('application/octet-stream'));
    expect(module).toBeInstanceOf(WebAssembly.Module);
  });

  it('rejects on an HTTP error', async () => {
    await expect(compileWasm('/x.wasm', respond('text/html', 404))).rejects.toThrow('HTTP 404');
  });
});

describe('SceneManager with scenes loaded on demand', () => {
  it('awaits an async factory', async () => {
    const log: string[] = [];
    const scene: ClientScene = {
      id: 'GAME',
      pointer: 'WORLD',
      load: () => {
        log.push('load');
        return Promise.resolve();
      },
      frame: () => undefined,
      unload: () => log.push('unload'),
    };
    const lazy = () => Promise.resolve(scene);
    const manager = new SceneManager({} as SceneServices, {
      MENU: lazy,
      LOBBY: lazy,
      BUILDER: lazy,
      GAME: lazy,
      ENDING: lazy,
    });
    await manager.goTo('GAME');
    expect(manager.active).toBe(scene);
    expect(log).toEqual(['load']);
  });
});
