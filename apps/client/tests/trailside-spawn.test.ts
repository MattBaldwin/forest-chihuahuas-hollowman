/**
 * `?spawn=poi.<kind>` (#442, review captures): debug and test-kit builds can stand the player
 * beside a find, as they can beside a node or a container; other builds ignore it.
 */
import { describe, expect, it } from 'vitest';
import { wantsTestSpawn } from '../src/net/starter-kit';

describe('a review spawn beside a trailside find (#442)', () => {
  it('takes a poi kind where test spawns are allowed, and nothing else new', () => {
    expect(wantsTestSpawn('?kit=1&spawn=poi.trail-sign', true)).toBe('poi.trail-sign');
    expect(wantsTestSpawn('?kit=1&spawn=poi.dropped-camp', false)).toBeNull();
    expect(wantsTestSpawn('?kit=1&spawn=poi.', true)).toBeNull();
    expect(wantsTestSpawn('?kit=1&spawn=pois.trail-sign', true)).toBeNull();
  });
});
