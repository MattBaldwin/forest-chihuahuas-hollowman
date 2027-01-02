import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import GuideStepType, { GUIDE_CONTROLS } from '../src/types/guide-step';

describe('the control a guide step asks for (#397 rule 5)', () => {
  const steps = () => loadGameContent().all(GuideStepType);
  it('every teaching step names one, and each is a kind of control', () => {
    const asks = Object.fromEntries(steps().map((s) => [s.id, s.asks ?? null]));
    expect(asks['guide-step.walk']).toBe('STICK');
    expect(asks['guide-step.equip']).toBe('PACK');
    expect(asks['guide-step.search']).toBe('USE');
    expect(asks['guide-step.light-dark']).toBe('LIGHT');
    for (const a of Object.values(asks)) if (a) expect(GUIDE_CONTROLS).toContain(a);
  });
  it('refuses a control that is not one', () => {
    expect(() => GuideStepType.schema.shape.asks.parse('JUMP')).toThrow();
  });
});
