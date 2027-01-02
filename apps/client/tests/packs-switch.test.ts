import { describe, expect, it } from 'vitest';
import { wantsPacks } from '../src/net/starter-kit';

/** Rattler packs at night (#486): only on `?packs=on` until the Rattler has its model and sounds. */
describe('the packs switch (#486)', () => {
  it('is off unless asked for, even in the playable build', () => {
    expect(wantsPacks('', true, true)).toBe(false);
    expect(wantsPacks('?packs=off', true, true)).toBe(false);
  });

  it('is on with ?packs=on in a test kit or the playable build, never a shipped one', () => {
    expect(wantsPacks('?packs=on', true, false)).toBe(true);
    expect(wantsPacks('?packs=on', false, true)).toBe(true);
    expect(wantsPacks('?packs=on', false, false)).toBe(false);
  });
});
