import { describe, expect, it } from 'vitest';
import type { BenchResult } from '../../../apps/client/src/engine/perf/bench-results';
import type { ProgramCensus } from '../../../apps/client/src/engine/perf/program-census';
import { programListing, programSummary } from '../src/program-report';

const census: ProgramCensus = {
  alive: 3,
  drawnInPlay: 1,
  drawnAtLoadOnly: 1,
  neverDrawn: 1,
  entries: [
    {
      id: 1,
      name: 'forest-floor',
      use: 'play',
      alive: true,
      pass: 'scene',
      askedBy: ['MeshStandardMaterial "forest-floor" on "terrain-chunk"'],
    },
    {
      id: 2,
      name: 'Skin',
      use: 'load',
      alive: true,
      pass: 'scene',
      askedBy: ['MeshStandardMaterial "Skin" on "Casual2_Body_2" (skinned, see-through)'],
    },
    {
      id: 3,
      name: 'Stubble',
      use: 'never',
      alive: true,
      pass: 'scene',
      side: 'back',
      variantOf: 2,
      askedBy: ['a', 'b'],
    },
    { id: 4, name: 'menu', use: 'play', alive: false, pass: 'post', askedBy: [] },
  ],
};
const views = { LOW: { programCensus: census } as BenchResult, HIGH: {} as BenchResult };

describe('program report (#339)', () => {
  it('summarises alive, drawn in play, drawn only while loading and never drawn per preset', () => {
    const summary = programSummary(views);
    expect(summary).toContain('| LOW | 3 | 1 | 1 | 1 |');
    // A preset with no census has no row.
    expect(summary).not.toContain('| HIGH |');
    expect(programSummary({})).toBe('');
  });

  it('lists every alive program under its use, with what asked for it', () => {
    const listing = programListing(views);
    expect(listing).toContain('## LOW: 3 alive');
    expect(listing).toContain('### Drawn in play: 1');
    expect(listing).toContain(
      '- #1 forest-floor: MeshStandardMaterial "forest-floor" on "terrain-chunk"',
    );
    expect(listing).toContain('### Compiled, never drawn: 1');
    expect(listing).toContain('- #3 Stubble [back pass, variant of #2]: a; b');
    // Released programs are not held, so not listed.
    expect(listing).not.toContain('menu');
  });
});
