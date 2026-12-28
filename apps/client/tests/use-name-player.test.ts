import { describe, expect, it } from 'vitest';
import {
  nameClearOfPlayer,
  USE_NAME_GAP,
  USE_NAME_MIN,
  USE_NAME_PLAYER_GAP,
} from '../src/input/touch/touch-layout';

/** #393: the name beside Use keeps off the player's drawn body. Upright on a 390 × 844 phone. */
describe('nameClearOfPlayer', () => {
  const use = { left: 302, top: 735, right: 352, bottom: 785 };
  const max = 150;

  it('keeps its usual width with no player drawn, or none level with it', () => {
    expect(nameClearOfPlayer(use, max, null, false)).toEqual({ place: 'BESIDE', width: max });
    const above = { left: 120, top: 300, right: 200, bottom: 640 };
    expect(nameClearOfPlayer(use, max, above, false)).toEqual({ place: 'BESIDE', width: max });
  });

  it('narrows to the room between Use and the player, so it wraps and never reaches them', () => {
    const player = { left: 118, top: 450, right: 196, bottom: 790 };
    const at = nameClearOfPlayer(use, max, player, false);
    expect(at.place).toBe('BESIDE');
    const nameLeft = use.left - USE_NAME_GAP - at.width;
    expect(nameLeft).toBeGreaterThanOrEqual(player.right + USE_NAME_PLAYER_GAP);
    expect(at.width).toBeLessThan(max);
  });

  it('goes above Use when the room left is under the narrowest a name may be', () => {
    const player = { left: 200, top: 600, right: 280, bottom: 800 };
    const room = use.left - USE_NAME_GAP - (player.right + USE_NAME_PLAYER_GAP);
    expect(room).toBeLessThan(USE_NAME_MIN);
    expect(nameClearOfPlayer(use, max, player, false).place).toBe('ABOVE');
  });

  it('left-handed, the same towards the other side', () => {
    const mirrored = { left: 38, top: 735, right: 88, bottom: 785 };
    const player = { left: 194, top: 450, right: 272, bottom: 790 };
    const at = nameClearOfPlayer(mirrored, max, player, true);
    expect(at.place).toBe('BESIDE');
    expect(mirrored.right + USE_NAME_GAP + at.width).toBeLessThanOrEqual(
      player.left - USE_NAME_PLAYER_GAP,
    );
  });
});
