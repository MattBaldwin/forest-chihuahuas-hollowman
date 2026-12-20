import { describe, expect, it } from 'vitest';
import {
  gameplayPairFromSearch,
  otherAppearance,
  otherPlacement,
} from '../src/lookdev/gameplay-pair';
import { DEFAULT_SETTINGS } from '../src/state/app-store';

describe('look-dev gameplay pair (#151)', () => {
  it('reads the styles, the placement and the stand-ins switch', () => {
    expect(gameplayPairFromSearch('')).toEqual({
      hair: null,
      other: null,
      otherAt: { ahead: 6, right: 1.4 },
      standins: true,
    });
    expect(gameplayPairFromSearch('?hair=long&other=BUN&otherAt=5,-1&standins=0')).toEqual({
      hair: 'LONG',
      other: 'BUN',
      otherAt: { ahead: 5, right: -1 },
      standins: false,
    });
    expect(gameplayPairFromSearch('?hair=mohawk').hair).toBeNull();
  });

  it('gives the second player the other body frame and the chosen style', () => {
    const local = DEFAULT_SETTINGS.appearance;
    const other = otherAppearance(local, 'PONYTAIL');
    expect(other.bodyFrame).not.toBe(local.bodyFrame);
    expect(other.hair.style).toBe('PONYTAIL');
    expect(other.hair.color).toBe(local.hair.color);
  });

  it('stands the second player ahead and to the right, facing the local player', () => {
    // Facing -Z: ahead is -Z, right is +X.
    const at = otherPlacement({ x: 1, z: 2, yaw: 0 }, { ahead: 5, right: 1 });
    expect(at.x).toBeCloseTo(2);
    expect(at.z).toBeCloseTo(-3);
    // Its facing (-sin yaw, -cos yaw) points back at the local player.
    const len = Math.hypot(1 - at.x, 2 - at.z);
    expect(-Math.sin(at.yaw)).toBeCloseTo((1 - at.x) / len);
    expect(-Math.cos(at.yaw)).toBeCloseTo((2 - at.z) / len);
  });
});
