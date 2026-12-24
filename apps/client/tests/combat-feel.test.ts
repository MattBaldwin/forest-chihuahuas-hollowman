import { COMBAT_ACTIONS } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import {
  blendCombatWeight,
  combatClipFor,
  COMBAT_CLIPS,
  fitRate,
  flinchWeight,
  FLINCH_SECONDS,
} from '../src/characters/combat-pose';
import {
  IMPACT_EFFECT_LEVELS,
  type Impact,
  impactFeel,
  SHAKE_SECONDS,
  shakeOffset,
} from '../src/combat-fx/impact-feel';
import { DEFAULT_SETTINGS } from '../src/state/app-store';
import { parseSettings } from '../src/state/settings-storage';

const hit = (damage: number, over: Partial<Impact> = {}): Impact => ({
  damage,
  healthMax: 100,
  blocked: false,
  parried: false,
  local: 'VICTIM',
  ...over,
});
const FULL = { impactEffects: 'FULL', reducedMotion: false } as const;

describe('impactFeel (#40)', () => {
  it('scales hit-stop and shake with damage', () => {
    const small = impactFeel(hit(2), FULL);
    const big = impactFeel(hit(25), FULL);
    expect(small.hitStopMs).toBeGreaterThan(0);
    expect(big.hitStopMs).toBeGreaterThan(small.hitStopMs);
    expect(big.shake).toBeGreaterThan(small.shake);
    expect(big.shake).toBeLessThanOrEqual(1);
    expect(impactFeel(hit(0), FULL)).toEqual({ hitStopMs: 0, shake: 0 });
  });

  it('shakes only the camera of a player in the fight, the victim hardest', () => {
    expect(impactFeel(hit(20, { local: 'NONE' }), FULL).shake).toBe(0);
    expect(impactFeel(hit(20, { local: 'NONE' }), FULL).hitStopMs).toBeGreaterThan(0);
    expect(impactFeel(hit(20, { local: 'ATTACKER' }), FULL).shake).toBeLessThan(
      impactFeel(hit(20), FULL).shake,
    );
  });

  it('softens a blocked blow and gives a parry its own clash', () => {
    expect(impactFeel(hit(20, { blocked: true }), FULL).hitStopMs).toBeLessThan(
      impactFeel(hit(20), FULL).hitStopMs,
    );
    expect(impactFeel(hit(0, { parried: true }), FULL).hitStopMs).toBeGreaterThan(100);
  });

  it('gives a local player a block nudge however little gets through (#251)', () => {
    const floor = { shake: 0.35, hitStopMs: 60 };
    const chip = hit(0, { blocked: true });
    // Without a floor a blow that is wholly absorbed is not felt; with one it is.
    expect(impactFeel(chip, FULL)).toEqual({ hitStopMs: 0, shake: 0 });
    expect(impactFeel(chip, FULL, floor)).toEqual({ hitStopMs: 60, shake: 0.35 });
    expect(impactFeel(hit(1, { blocked: true, local: 'ATTACKER' }), FULL, floor).shake).toBe(0.35);
    // Only for a player in the fight, never on an unblocked hit, and a big blow still outweighs it.
    expect(impactFeel(hit(0, { blocked: true, local: 'NONE' }), FULL, floor)).toEqual({
      hitStopMs: 0,
      shake: 0,
    });
    expect(impactFeel(hit(0), FULL, floor)).toEqual({ hitStopMs: 0, shake: 0 });
    expect(impactFeel(hit(100, { blocked: true }), FULL, floor).shake).toBeGreaterThan(0.35);
    // The setting and reduced motion still scale it or take it away.
    expect(impactFeel(chip, { impactEffects: 'OFF', reducedMotion: false }, floor)).toEqual({
      hitStopMs: 0,
      shake: 0,
    });
    const reduced = impactFeel(chip, { impactEffects: 'REDUCED', reducedMotion: false }, floor);
    expect(reduced.hitStopMs).toBe(24);
    expect(reduced.shake).toBeCloseTo(0.14);
    expect(impactFeel(chip, { impactEffects: 'FULL', reducedMotion: true }, floor).shake).toBe(0);
  });

  it('can be reduced or turned off, and honours reduced motion', () => {
    const levels = IMPACT_EFFECT_LEVELS.map((impactEffects) =>
      impactFeel(hit(20), { impactEffects, reducedMotion: false }),
    );
    expect(levels[0]!.shake).toBeGreaterThan(levels[1]!.shake);
    expect(levels[0]!.hitStopMs).toBeGreaterThan(levels[1]!.hitStopMs);
    expect(levels[2]).toEqual({ hitStopMs: 0, shake: 0 });
    const reduced = impactFeel(hit(20), { impactEffects: 'FULL', reducedMotion: true });
    expect(reduced.shake).toBe(0);
    expect(reduced.hitStopMs).toBeLessThanOrEqual(levels[1]!.hitStopMs);
  });

  it('shakes smoothly and dies away', () => {
    const o = { yaw: 0, pitch: 0, roll: 0 };
    shakeOffset(0.05, 1, o);
    expect(Math.abs(o.pitch) + Math.abs(o.yaw)).toBeGreaterThan(0);
    expect(Math.abs(o.pitch)).toBeLessThan(0.03);
    shakeOffset(SHAKE_SECONDS, 1, o);
    expect(o).toEqual({ yaw: 0, pitch: 0, roll: 0 });
    shakeOffset(0.05, 0, o);
    expect(o).toEqual({ yaw: 0, pitch: 0, roll: 0 });
  });
});

describe('combat pose (#40)', () => {
  it('gives every acting state a clip, and NONE none', () => {
    for (const action of COMBAT_ACTIONS) {
      const clip = combatClipFor(action);
      if (action === 'NONE') expect(clip).toBeNull();
      else expect(COMBAT_CLIPS).toContain(clip);
    }
  });

  it('fits a clip to the attack length within limits', () => {
    expect(fitRate(1, 500)).toBe(2);
    expect(fitRate(1, 100)).toBe(3);
    expect(fitRate(1, 10_000)).toBe(0.5);
    expect(fitRate(1, undefined)).toBe(1);
  });

  it('blends the layer in fast and settles exactly', () => {
    let w = 0;
    for (let i = 0; i < 30; i++) w = blendCombatWeight(w, true, 1 / 60);
    expect(w).toBe(1);
    for (let i = 0; i < 30; i++) w = blendCombatWeight(w, false, 1 / 60);
    expect(w).toBe(0);
    expect(flinchWeight(0.08)).toBeGreaterThan(0);
    expect(flinchWeight(FLINCH_SECONDS)).toBe(0);
  });
});

describe('combat settings (#40)', () => {
  it('default to full gore and full impact, and survive a reload', () => {
    expect(DEFAULT_SETTINGS.reduceGore).toBe(false);
    expect(DEFAULT_SETTINGS.impactEffects).toBe('FULL');
    const saved = JSON.stringify({ ...DEFAULT_SETTINGS, reduceGore: true, impactEffects: 'OFF' });
    expect(parseSettings(saved)).toMatchObject({ reduceGore: true, impactEffects: 'OFF' });
    expect(
      parseSettings(JSON.stringify({ impactEffects: 'LOUD', reduceGore: 'yes' })),
    ).toMatchObject({ reduceGore: false, impactEffects: 'FULL' });
  });
});
