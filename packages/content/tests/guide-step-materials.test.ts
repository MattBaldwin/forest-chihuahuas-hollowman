import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import GuideStepType from '../src/types/guide-step';
import RecipeType from '../src/types/recipe';
import ResourceNodeType from '../src/types/resource-node';

/**
 * #397, the owner: "I couldn't find fiber". Every material a guide step asks the pack to hold for
 * a recipe is one of that recipe's inputs, and the step that asks for it points at a node that
 * yields it; and every input of such a recipe has its own step.
 */
describe('the guide asks for each material of the recipe it leads to', () => {
  const content = loadGameContent();
  const steps = content.all(GuideStepType);
  const has = steps.flatMap((s) => (s.done?.kind === 'HAS' ? [{ s, done: s.done }] : []));

  it('each HAS step names one of its recipe’s inputs and points at a node that yields it', () => {
    expect(has.length).toBeGreaterThanOrEqual(2);
    for (const { s, done } of has) {
      if (done.recipe) {
        const recipe = content.get(RecipeType, done.recipe)!;
        expect(
          recipe.inputs.map((i) => i.item),
          s.id,
        ).toContain(done.item);
      }
      expect(s.point, s.id).toEqual({ kind: 'NODE', item: done.item });
      const sources = content
        .all(ResourceNodeType)
        .filter((n) => n.yields.some((y) => y.item === done.item));
      expect(sources.length, s.id).toBeGreaterThan(0);
    }
  });

  it('every input of a recipe the guide leads to has a step of its own', () => {
    const recipes = new Set(has.flatMap(({ done }) => (done.recipe ? [done.recipe] : [])));
    for (const id of recipes) {
      for (const { item } of content.get(RecipeType, id)!.inputs) {
        expect(
          has.some(({ done }) => done.item === item && done.recipe === id),
          `${id}: ${item}`,
        ).toBe(true);
      }
    }
  });

  it('the stick, then taking it up, then the fiber, then making the torch', () => {
    const order = steps
      .filter((s) => s.while === undefined)
      .sort((a, b) => a.order - b.order)
      .map((s) => String(s.id));
    const at = (id: string) => order.indexOf(id);
    expect(at('guide-step.gather')).toBeLessThan(at('guide-step.equip'));
    expect(at('guide-step.equip')).toBeLessThan(at('guide-step.gather-fiber'));
    expect(at('guide-step.gather-fiber')).toBeLessThan(at('guide-step.craft'));
    expect(content.get(GuideStepType, 'guide-step.equip')!.inFight).toBe(true);
  });
});
