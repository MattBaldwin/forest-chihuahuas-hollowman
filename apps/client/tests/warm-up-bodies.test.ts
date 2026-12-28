import { describe, expect, it } from 'vitest';
import { warmUpStandIns } from '../src/scenes/warm-up-bodies';

describe('the stand-in bodies in the warm-up (#353)', () => {
  it('are drawn wherever another body can appear', () => {
    // Multiplayer, or the old look.
    expect(warmUpStandIns(true, true, false, '')).toBe(true);
    expect(warmUpStandIns(true, false, true, '')).toBe(true);
    // Single player in the look trial, with bots or on the sparring ground.
    expect(warmUpStandIns(true, true, true, '?bots=3')).toBe(true);
    expect(warmUpStandIns(true, true, true, '?spar=1')).toBe(true);
    expect(warmUpStandIns(true, true, true, '?spar=down')).toBe(true);
  });

  it('are left out where nobody else can appear, and with no warm-up', () => {
    expect(warmUpStandIns(true, true, true, '')).toBe(false);
    expect(warmUpStandIns(true, true, true, '?bots=0')).toBe(false);
    expect(warmUpStandIns(false, false, false, '?bots=3')).toBe(false);
  });
});
