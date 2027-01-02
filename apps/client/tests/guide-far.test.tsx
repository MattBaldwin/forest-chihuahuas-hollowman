import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GuideStepType } from '@fch/content';
import { gameContent } from '../src/content';
import { GuideCard } from '../src/ui/guide/GuideLine';
import { farFrom, stepText } from '../src/ui/guide/guide-model';

const step = (id: string) => gameContent().get(GuideStepType, id)!;
const lit = (kind: string, verb: string, name: string) => ({ kind, verb, name });
const card = (id: string, use: ReturnType<typeof lit> | null) =>
  renderToStaticMarkup(<GuideCard step={step(id)} done={false} lit={use} />).replace(
    /<[^>]+>/g,
    '',
  );

describe('the words match the buttons (#397 rule 6)', () => {
  it('beside a grey Use, the step says what to do from there, not "press Search"', () => {
    expect(card('guide-step.search', null)).toMatch(/Go to the container to search it/);
    expect(card('guide-step.search', null)).not.toMatch(/press/i);
    expect(card('guide-step.gather', null)).toMatch(/Go to the deadfall for a stick/);
    expect(card('guide-step.fire', null)).toMatch(/go to the fire/);
  });
  it('#397 follow-up 4: fiber, go to the reeds first, then strip them', () => {
    expect(card('guide-step.gather-fiber', null)).toMatch(/^.?Go to the tall reeds for fiber$/);
    expect(card('guide-step.gather-fiber', null)).not.toMatch(/strip/i);
    // Beside a lit Gather on a deadfall, a node too: by the kind, the near words (as the stick's).
    expect(card('guide-step.gather-fiber', lit('RESOURCE_NODE', 'Strip', 'Dry reeds'))).toMatch(
      /Strip the tall reeds for fiber: press Strip/,
    );
  });
  it('names the button once the button says it', () => {
    expect(card('guide-step.search', lit('CONTAINER', 'Search', 'Cooler'))).toMatch(/press Search/);
    expect(card('guide-step.fire', lit('CAMPFIRE', 'Feed', 'Camp fire'))).toMatch(/press Feed/);
  });
  it('by the kind of thing, never by which', () => {
    expect(farFrom(step('guide-step.gather'), 'RESOURCE_NODE')).toBe(false);
    expect(farFrom(step('guide-step.gather'), 'CONTAINER')).toBe(true);
    expect(farFrom(step('guide-step.walk'), null)).toBe(false);
    expect(stepText(step('guide-step.walk'), false, null)).toMatch(/^Walk/);
  });
  it('no step says "press" in its far words, and the fire needs a crafted torch', () => {
    for (const s of gameContent().all(GuideStepType)) {
      const far = s.far === undefined ? '' : typeof s.far === 'string' ? s.far : s.far.en;
      expect(far, s.id).not.toMatch(/press/i);
      const text = typeof s.text === 'string' ? s.text : s.text.en;
      if (/torch/.test(text) && /light/i.test(text)) expect(text, s.id).toMatch(/crafted torch/);
    }
  });
});
