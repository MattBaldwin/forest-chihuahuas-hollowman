import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * Playable build 1 (#393): the owner plays the ORDINARY production build (`pnpm build`, no VITE_
 * variables), so nothing the build is for may hang on a debug or test-kit variable. Once the new
 * Hollowed loaded only with VITE_DEBUG_HANDLES (the people lane's find): every lazy load of the
 * look trial's code in the game scene must also be open to PLAYABLE_BUILD, and PLAYABLE_BUILD must
 * be on in every build but the unit tests'.
 */
const read = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8');

/** The condition of the closest `if (...)` that opens before `at`. */
function guardBefore(source: string, at: number): string {
  const open = source.lastIndexOf('if (', at);
  let depth = 0;
  for (let i = open + 3; i < source.length; i++) {
    if (source[i] === '(') depth++;
    else if (source[i] === ')' && --depth === 0) return source.slice(open + 4, i);
  }
  return '';
}

describe('the ordinary build carries the playable build', () => {
  it('turns PLAYABLE_BUILD on everywhere but unit tests, and the new look with it', () => {
    const flags = read('src/net/playable-build.ts');
    expect(flags).toMatch(/PLAYABLE_BUILD: boolean = import\.meta\.env\.MODE !== 'test';/);
    expect(flags).toMatch(/PLAYABLE_LOOK: boolean = true;/);
  });

  it('loads the look trial and its new people in it, not only with debug or test-kit variables', () => {
    const scene = read('src/scenes/game-scene.ts');
    const loads = [...scene.matchAll(/await import\('\.\/look-trial\/([\w-]+)'\)/g)];
    expect(loads.map((m) => m[1])).toEqual(expect.arrayContaining(['look-trial', 'people']));
    for (const m of loads) {
      expect(guardBefore(scene, m.index), `the load of look-trial/${m[1]}`).toContain(
        'PLAYABLE_BUILD',
      );
    }
  });
});
