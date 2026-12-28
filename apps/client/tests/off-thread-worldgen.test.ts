import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * #149 / ADR 0025: the client generates worlds only on worker threads, in single player and
 * multiplayer alike. The page asks the world worker (`loadClientWorld`), and single player's sim
 * worker generates the authority's world itself. This walks the static and dynamic imports from
 * each entry (a worker started with `new URL(...)` is its own entry, not an import) and checks
 * where the calls into worldgen can be reached from.
 */
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
/** Relative imports and re-exports, static or dynamic; `import type` is erased, so skipped. */
const IMPORT =
  /\b(?:import|export)\s+(?!type\s)[^'"]*?from\s*['"](\.[^'"]+)['"]|import\(\s*['"](\.[^'"]+)['"]\s*\)/g;
/** A call that generates a world (the generator, or the client's cached wrapper around it). */
const GENERATES = /\b(?:generateWorld|worldForSeed)\s*\(/;

function resolveModule(from: string, spec: string): string | null {
  const base = resolve(dirname(from), spec);
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) {
    if (candidate.startsWith(SRC) && existsSync(candidate) && /\.tsx?$/.test(candidate)) {
      return candidate;
    }
  }
  return null;
}

/** Every module under `src/` an entry reaches through imports, with its source. */
function reachable(entry: string): Map<string, string> {
  const seen = new Map<string, string>();
  const stack = [resolve(SRC, entry)];
  while (stack.length > 0) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    const source = readFileSync(file, 'utf8');
    seen.set(file, source);
    for (const m of source.matchAll(IMPORT)) {
      const next = resolveModule(file, m[1] ?? m[2]!);
      if (next) stack.push(next);
    }
  }
  return seen;
}

/** Source without comments, and without the one definition `function worldForSeed(`. */
function code(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/function\s+worldForSeed\s*\(/, '');
}

/**
 * Modules that generate a world when they run. `world.ts` only defines `worldForSeed` (its one
 * `generateWorld` call is inside it), so it counts only if something there calls it.
 */
function generators(modules: Map<string, string>): string[] {
  return [...modules]
    .filter(([file, source]) => {
      if (relative(SRC, file) === 'world.ts') return /\bworldForSeed\s*\(/.test(code(source));
      return GENERATES.test(code(source));
    })
    .map(([file]) => relative(SRC, file))
    .sort();
}

describe('client worldgen stays off the main thread (#149, ADR 0025)', () => {
  it('keeps world.ts to defining worldForSeed', () => {
    const source = code(readFileSync(resolve(SRC, 'world.ts'), 'utf8'));
    expect(source.match(/\bgenerateWorld\s*\(/g)).toHaveLength(1);
    expect(source).not.toMatch(/\bworldForSeed\s*\(/);
  });

  it('never generates a world in a module the page loads', () => {
    const page = reachable('main.ts');
    expect(page.size).toBeGreaterThan(50); // the walk follows the page's imports
    expect(page.has(resolve(SRC, 'scenes/game-scene.ts'))).toBe(true);
    expect(generators(page)).toEqual([]);
  });

  it('generates the page’s world (single player and multiplayer) in the world worker', () => {
    expect(generators(reachable('world-worker/world.worker.ts'))).toEqual([
      'world-worker/build.ts',
    ]);
    // Both modes load the rendered world through it: `loadClientWorld(seed)`.
    const scene = readFileSync(resolve(SRC, 'scenes/game-scene.ts'), 'utf8');
    expect(scene).toMatch(/loadClientWorld\(\s*SINGLE_PLAYER_SEED\b/);
    expect(scene).toMatch(/loadClientWorld\(seed\)/);
  });

  it('generates single player’s authoritative world in the sim worker', () => {
    expect(generators(reachable('net/worker/sim.worker.ts'))).toEqual(['net/worker/sim.worker.ts']);
  });
});
