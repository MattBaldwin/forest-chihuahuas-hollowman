import { describe, expect, it } from 'vitest';
import { wantsScares } from '../src/net/starter-kit';

/** Staged scares (#491): on by default in the playable build (play build 16), asked for elsewhere. */
describe('the scares switch (#491)', () => {
  it('is on by default in the playable build, and off there with ?scares=off', () => {
    expect(wantsScares('', false, true)).toBe(true);
    expect(wantsScares('?scares=on', false, true)).toBe(true);
    expect(wantsScares('?scares=off', false, true)).toBe(false);
    expect(wantsScares('?scares=off', true, true)).toBe(false);
  });

  it('elsewhere only when asked for: ?scares=on in a test kit, never in a shipped build', () => {
    expect(wantsScares('', true, false)).toBe(false);
    expect(wantsScares('?scares=on', true, false)).toBe(true);
    expect(wantsScares('?scares=on', false, false)).toBe(false);
    expect(wantsScares('', false, false)).toBe(false);
  });
});
