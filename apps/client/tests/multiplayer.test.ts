import { describe, expect, it } from 'vitest';
import { multiplayerAvailable } from '../src/net/multiplayer';

describe('multiplayerAvailable (#163)', () => {
  it('is on unless the build turns it off', () => {
    expect(multiplayerAvailable({})).toBe(true);
    expect(multiplayerAvailable({ VITE_MULTIPLAYER: 'on' })).toBe(true);
    expect(multiplayerAvailable({ VITE_MULTIPLAYER: 'off' })).toBe(false);
    expect(multiplayerAvailable({ VITE_MULTIPLAYER: ' OFF ' })).toBe(false);
  });
});
