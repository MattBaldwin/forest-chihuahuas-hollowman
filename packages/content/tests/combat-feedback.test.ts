import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import CombatFeedbackType, {
  checkCombatFeedback,
  combatFeedbackFor,
} from '../src/types/combat-feedback';

describe('combat-feedback (#251)', () => {
  it('ships one valid definition, sized for a phone', () => {
    const content = loadGameContent();
    const all = content.all(CombatFeedbackType);
    expect(all.map((d) => d.id)).toEqual(['combat-feedback.default']);
    expect(checkCombatFeedback(all)).toEqual([]);
    const fb = combatFeedbackFor(content);
    // A block reads: a flash a good fraction of a 390 px tall phone screen, and visible sparks.
    expect(fb.blockFlash.px).toBeGreaterThanOrEqual(40);
    expect(fb.sparkMinPx).toBeGreaterThan(0);
    // A landed hit flashes too, smaller and quicker than a block (any background, no gore).
    expect(fb.hitFlash.px).toBeGreaterThan(0);
    expect(fb.hitFlash.px).toBeLessThan(fb.blockFlash.px / 2);
    expect(fb.hitFlash.seconds).toBeLessThan(fb.blockFlash.seconds);
    // A downed body keeps an edge.
    expect(fb.fadeRim.strength).toBeGreaterThan(0);
    expect(fb.fadeRim.opacity).toBeGreaterThan(0);
  });

  it('never lets a lower blood level show bigger droplets, and wants exactly one definition', () => {
    const def = (MINIMAL: number, LIGHT: number, FULL: number) => ({
      id: 'combat-feedback.a',
      bloodMinPx: { MINIMAL, LIGHT, FULL },
      mistMinPx: { MINIMAL: 1, LIGHT: 2, FULL: 3 },
    });
    expect(checkCombatFeedback([def(2, 3, 4)])).toEqual([]);
    expect(checkCombatFeedback([def(5, 3, 4)])).toEqual([
      expect.objectContaining({ path: ['bloodMinPx', 'MINIMAL'] }),
    ]);
    expect(checkCombatFeedback([def(2, 6, 4)])).toEqual([
      expect.objectContaining({ path: ['bloodMinPx', 'LIGHT'] }),
    ]);
    expect(
      checkCombatFeedback([{ ...def(2, 3, 4), mistMinPx: { MINIMAL: 9, LIGHT: 2, FULL: 3 } }]),
    ).toEqual([expect.objectContaining({ path: ['mistMinPx', 'MINIMAL'] })]);
    expect(checkCombatFeedback([])).toEqual([
      { message: 'Need exactly one combat-feedback, found 0' },
    ]);
  });

  it('rejects out-of-range values', () => {
    const base = loadGameContent().all(CombatFeedbackType)[0]!;
    const fields = base;
    expect(CombatFeedbackType.schema.safeParse(fields).success).toBe(true);
    expect(
      CombatFeedbackType.schema.safeParse({ ...fields, fadeRim: { ...fields.fadeRim, opacity: 2 } })
        .success,
    ).toBe(false);
    expect(
      CombatFeedbackType.schema.safeParse({
        ...fields,
        blockFlash: { ...fields.blockFlash, seconds: 0 },
      }).success,
    ).toBe(false);
    expect(
      CombatFeedbackType.schema.safeParse({
        ...fields,
        adultDrops: { ...fields.adultDrops, shadeMin: 0 },
      }).success,
    ).toBe(false);
  });

  it('mixes adult drops: fine floors for most, the level floor for a few, streaks longer (#251)', () => {
    const fb = combatFeedbackFor(loadGameContent());
    const d = fb.adultDrops;
    expect(d.smallMaxPx).toBeLessThan(fb.bloodMinPx.FULL / 2);
    expect(d.largeShare).toBeGreaterThan(0);
    expect(d.largeShare).toBeLessThan(0.5);
    expect(d.streakAspect).toBeGreaterThanOrEqual(2.5);
    expect(d.shadeMin).toBeLessThan(1);
    expect(
      checkCombatFeedback([{ ...fb, adultDrops: { ...d, smallMinPx: 3, smallMaxPx: 2 } }]).length,
    ).toBe(1);
  });
});
