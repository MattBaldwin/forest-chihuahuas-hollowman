import type { EntityState } from '@fch/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { meleeAssistTarget, meleeAssistYaw, yawToward } from '../src/input/touch/aim-assist';
import { foeMark, onFoeMark, setFoeMark } from '../src/state/foe-mark';

/**
 * #296 round 12: the target look is drawn on the foe a swing would land on, which is the melee
 * assist's own choice (no rule of the HUD's own), at a point the scene publishes each frame.
 */
const enemy = (x: number, z: number, defeated = false): EntityState => ({
  kind: 'ENEMY',
  transform: { x, y: 0, z, yaw: 0 },
  combat: { health: 10, healthMax: 10, action: defeated ? 'DEFEATED' : 'NONE', phase: 'NONE' },
});

afterEach(() => setFoeMark(null));

describe('the foe mark (#296 round 12)', () => {
  it('marks the same foe the swing turns to, and none when no blow would land', () => {
    const ents: Record<number, EntityState> = {
      1: { kind: 'PLAYER', transform: { x: 0, y: 0, z: 0, yaw: 0 } },
      2: enemy(0.6, -1.4), // in front, slightly right: the one
      3: enemy(-1.2, -1.6), // in reach but further off-centre
      4: enemy(0, 5), // behind and far
      5: enemy(0, -1, true), // defeated
    };
    const t = meleeAssistTarget(0, 0, 0, ents, 1, 1.6)!;
    expect(t.id).toBe(2);
    expect(t.yaw).toBeCloseTo(yawToward(0, 0, 0.6, -1.4));
    expect(meleeAssistYaw(0, 0, 0, ents, 1, 1.6)).toBe(t.yaw);
    // Facing away: none in the cone, so no mark (the centre dot stays plain).
    expect(meleeAssistTarget(0, 0, Math.PI, { 1: ents[1]!, 2: ents[2]! }, 1, 1.6)).toBeNull();
  });

  it('publishes the point to the HUD only when it moves a pixel', () => {
    const seen: (object | null)[] = [];
    const off = onFoeMark((p) => seen.push(p));
    expect(seen).toEqual([null]);
    setFoeMark({ x: 100.2, y: 300.4 });
    setFoeMark({ x: 100.4, y: 300.1 }); // same pixel: nothing
    setFoeMark({ x: 140, y: 310 });
    setFoeMark(null);
    off();
    setFoeMark({ x: 1, y: 1 });
    expect(seen).toEqual([
      null,
      { x: 100.2, y: 300.4, covered: false },
      { x: 140, y: 310, covered: false },
      null,
    ]);
    expect(foeMark()).toEqual({ x: 1, y: 1, covered: false });
  });

  it('publishes it again when its foe goes behind something, on the same pixel (#397)', () => {
    setFoeMark(null);
    const seen: (object | null)[] = [];
    const off = onFoeMark((p) => seen.push(p));
    setFoeMark({ x: 50, y: 60 });
    setFoeMark({ x: 50, y: 60, covered: true });
    setFoeMark({ x: 50.2, y: 60, covered: true }); // same: nothing
    off();
    expect(seen).toEqual([null, { x: 50, y: 60, covered: false }, { x: 50, y: 60, covered: true }]);
  });
});
