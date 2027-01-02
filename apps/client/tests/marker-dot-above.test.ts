import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIRE_FLAME_TOP, FIRE_HEIGHT, nodeHeight } from '../src/scenes/gathering/target-heights';

/**
 * #397 blind review of 6b8eaa8b, point 9: the guide marker's dot sat on the reeds and in the
 * flame. It goes `DOT_GAP` over the height the guide gives the thing, so that height must reach
 * the thing's drawn top.
 */
describe('the guide dot over the thing, not on it', () => {
  it('reeds: their blades reach the node size (cards on top); the dot goes over them', () => {
    for (const size of [0.9, 1.4])
      expect(nodeHeight(size, 'FIBER_PATCH')).toBeGreaterThanOrEqual(size);
  });

  it("reeds: over the model's tallest part, the spikes over the seed heads (#397 review of 8bf8fb88, should 4)", async () => {
    const { buildNodeGeometry } = await import('../src/scenes/gathering/node-geometry');
    const { drawnShape } = await import('../src/scenes/gathering/drawn-shape');
    const { gameContent } = await import('../src/content');
    const { ResourceNodeType } = await import('@fch/content');
    const def = gameContent().require(ResourceNodeType, 'resource-node.dry-reeds');
    for (const stout of [false, true]) {
      // In model units (one unit is the node's size): the dot's height per size clears the top.
      const top = drawnShape(buildNodeGeometry(def, stout)).height;
      expect(nodeHeight(1, 'FIBER_PATCH'), `stout ${stout}`).toBeGreaterThan(top);
    }
  });

  it('other forms, and the prompt (no form), keep the old height', () => {
    expect(nodeHeight(2, 'LOG')).toBeCloseTo(1.4);
    expect(nodeHeight(2)).toBeCloseTo(1.4);
  });

  it('the fire: over its flame (tongues to 1.15 m x 0.8-1.1), not in it', () => {
    expect(FIRE_FLAME_TOP).toBeGreaterThanOrEqual(1.0);
    expect(FIRE_FLAME_TOP).toBeGreaterThan(FIRE_HEIGHT);
    const guide = readFileSync(new URL('../src/ui/guide/guide-point.ts', import.meta.url), 'utf8');
    expect(guide).toMatch(/top: FIRE_FLAME_TOP/);
    expect(guide).toMatch(/top: nodeHeight\(site\.size, def\.form\)/);
  });
});
