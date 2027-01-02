import { describe, expect, it } from 'vitest';
import { wantsScares } from '../src/net/starter-kit';

/** Staged scares (#491, rough cut): only when asked for with `?scares=on`. */
describe('the scares switch (#491)', () => {
  it('is off unless asked for', () => {
    expect(wantsScares('', true, false)).toBe(false);
    expect(wantsScares('', false, true)).toBe(false);
    expect(wantsScares('?scares=off', true, true)).toBe(false);
  });

  it('is on with ?scares=on in a test kit or the playable build, never a shipped one', () => {
    expect(wantsScares('?scares=on', true, false)).toBe(true);
    expect(wantsScares('?scares=on', false, true)).toBe(true);
    expect(wantsScares('?scares=on', false, false)).toBe(false);
  });
});
