/**
 * The first wound cap of a single-player fight linked a shader program in play (#353, #310): the
 * look trial skips the stand-in bodies in single player, and the combat extras (a wound cap and
 * the pools' particles) were skipped with them, although an enemy is still cut there.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../src');

describe('the warm-up shows a wound cap in every mode (#353)', () => {
  it('shows the combat extras whenever it warms up, not only with the stand-ins', () => {
    const scene = readFileSync(resolve(SRC, 'scenes/game-scene.ts'), 'utf8');
    const extras = scene.match(/const fxWarm = (\w+)\s*\?\s*combat\.warmUpExtras\(/);
    expect(extras?.[1]).toBe('warmUp');
  });
});
