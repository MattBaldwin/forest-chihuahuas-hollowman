import { GuideStepType, checkGuideSteps, type GuideStepDef } from '@fch/content';
import type { SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import {
  NO_PROGRESS,
  currentStep,
  deedOf,
  stepText,
  withEvents,
  withPhase,
  WALK_STEP,
  trackWalk,
  walkTarget,
  withPosition,
  withWalk,
  withState,
} from '../src/ui/guide/guide-model';
import { FIRST_MINUTES_GUIDE, guideOn } from '../src/ui/guide/guide-switch';

const ME = 7;
const steps = (): GuideStepDef[] =>
  [...gameContent().all(GuideStepType)].sort((a, b) => a.order - b.order);
const ev = (e: Record<string, unknown>) => ({ tick: 1, ...e }) as unknown as SimEvent;

describe('the first minutes guide (#296, the playable build)', () => {
  it('is off on main, and ?guide=1 or ?guide=0 says otherwise', () => {
    expect(FIRST_MINUTES_GUIDE).toBe(false);
    expect(guideOn('')).toBe(false);
    expect(guideOn('?guide=1')).toBe(true);
    expect(guideOn('?guide=0')).toBe(false);
  });

  it('has its steps as content: valid, in order, each a short line', () => {
    const all = steps();
    expect(all.map((s) => s.id)).toEqual([
      'guide-step.walk',
      'guide-step.search',
      'guide-step.gather',
      'guide-step.craft',
      'guide-step.equip',
      'guide-step.fire',
      'guide-step.night',
      'guide-step.fire-out',
    ]);
    expect(checkGuideSteps(all)).toEqual([]);
    const done = { kind: 'WALKED', meters: 1 };
    expect(
      checkGuideSteps([{ id: 'guide-step.x', order: 0, text: 'x'.repeat(65), done }]),
    ).toHaveLength(1);
    // Exactly one of done and while (#393).
    expect(checkGuideSteps([{ id: 'guide-step.y', order: 1, text: 'y' }])).toHaveLength(1);
    expect(
      checkGuideSteps([{ id: 'guide-step.z', order: 2, text: 'z', done, while: 'FIRE_OUT' }]),
    ).toHaveLength(1);
  });

  it("counts only the player's own deeds", () => {
    expect(
      deedOf(ev({ type: 'CONTAINER_SEARCHED', entityId: ME, containerId: 0, items: [] }), ME),
    ).toBe('CONTAINER_SEARCHED');
    expect(
      deedOf(
        ev({ type: 'CRAFTED', entityId: 9, recipeId: 'r', made: [], dropped: [], used: [] }),
        ME,
      ),
    ).toBe(null);
    expect(deedOf(ev({ type: 'CAMPFIRE', reason: 'FED', by: ME }), ME)).toBe('FIRE_FED');
    expect(deedOf(ev({ type: 'CAMPFIRE', reason: 'TICK' }), ME)).toBe(null);
    expect(
      deedOf(
        ev({
          type: 'EQUIPMENT_CHANGED',
          entityId: ME,
          reason: 'EQUIPPED',
          equipment: { MAIN_HAND: { itemId: 'item.club', count: 1 } },
        }),
        ME,
      ),
    ).toBe('EQUIPPED');
    expect(
      deedOf(
        ev({
          type: 'EQUIPMENT_CHANGED',
          entityId: ME,
          reason: 'EQUIPPED',
          equipment: { MAIN_HAND: null },
        }),
        ME,
      ),
    ).toBe(null);
  });

  it('sets the walk a few times in a run, not on every snapshot (#393, React #185)', () => {
    // 200 m straight out at 5 m/s, a snapshot every 50 ms: 800 positions. The guide must hear of
    // the walk only when what it counts changes, or a slow phone hits React's update limit.
    const upTo = walkTarget(steps());
    expect(upTo).toBe(3);
    const walks: number[] = [];
    const track = trackWalk(upTo, (w) => walks.push(w.walked));
    for (let i = 0; i <= 800; i++) track({ x: 10 + i * 0.25, z: -4 });
    expect(walks.length).toBeLessThanOrEqual(1 + upTo / WALK_STEP);
    expect(walks.at(-1)).toBe(3);
    // Standing still, or walking back and forth inside what is counted: nothing more.
    for (let i = 0; i < 400; i++) track({ x: 10 + (i % 7), z: -4 });
    expect(walks.length).toBeLessThanOrEqual(1 + upTo / WALK_STEP);
    // And the walk it hands over finishes the walk step.
    let p = withPhase(NO_PROGRESS, 'DAY', 1);
    const seen: Parameters<typeof withWalk>[1][] = [];
    const track2 = trackWalk(upTo, (w) => seen.push(w));
    track2({ x: 0, z: 0 });
    track2({ x: 4, z: 0 });
    for (const w of seen) p = withWalk(p, w);
    expect(currentStep(steps(), p)?.id).toBe('guide-step.search');
  });

  it('walks the steps in order as the sim says each is done', () => {
    const all = steps();
    let p = withPhase(NO_PROGRESS, 'DAY', 1);
    expect(currentStep(all, p)?.id).toBe('guide-step.walk');
    p = withPosition(withPosition(p, { x: 0, z: 0 }), { x: 1.5, z: 2 });
    expect(p.walked).toBe(2.5);
    expect(currentStep(all, p)?.id).toBe('guide-step.walk');
    p = withPosition(p, { x: 6, z: 0 });
    expect(currentStep(all, p)?.id).toBe('guide-step.search');
    // Gathered before searching: those count when gathering's turn comes.
    const gather = ev({
      type: 'RESOURCES_GATHERED',
      entityId: ME,
      nodeId: 1,
      items: [],
      dropped: [],
    });
    p = withEvents(p, [gather, gather, gather], ME);
    // Gathered without searching the crate: the search step no longer holds the line.
    expect(currentStep(all, p)?.id).toBe('guide-step.craft');
    p = withEvents(
      p,
      [ev({ type: 'CONTAINER_SEARCHED', entityId: ME, containerId: 0, items: [] })],
      ME,
    );
    expect(currentStep(all, p)?.id).toBe('guide-step.craft');
    p = withEvents(
      p,
      [ev({ type: 'CRAFTED', entityId: ME, recipeId: 'r', made: [], dropped: [], used: [] })],
      ME,
    );
    p = withEvents(
      p,
      [
        ev({
          type: 'EQUIPMENT_CHANGED',
          entityId: ME,
          reason: 'EQUIPPED',
          equipment: { MAIN_HAND: { itemId: 'i', count: 1 } },
        }),
      ],
      ME,
    );
    expect(currentStep(all, p)?.id).toBe('guide-step.fire');
    p = withEvents(p, [ev({ type: 'CAMPFIRE', reason: 'FED', by: ME })], ME);
    expect(stepText(currentStep(all, p)!)).toMatch(/fire/i);
    p = withPhase(p, 'NIGHT', 1);
    expect(currentStep(all, p)?.id).toBe('guide-step.night');
    p = withPhase(p, 'DAWN', 1);
    expect(currentStep(all, p)).toBe(null);
  });

  it('gives the day steps way to the night at dusk, and brings them back at dawn (#393)', () => {
    const all = steps();
    let p = withPhase(NO_PROGRESS, 'DAY', 1);
    p = withPosition(withPosition(p, { x: 0, z: 0 }), { x: 9, z: 0 });
    p = withEvents(
      p,
      [ev({ type: 'CONTAINER_SEARCHED', entityId: ME, containerId: 0, items: [] })],
      ME,
    );
    expect(currentStep(all, p)?.id).toBe('guide-step.gather');
    p = withPhase(p, 'DUSK', 1);
    const night = currentStep(all, p);
    expect(night?.id).toBe('guide-step.night');
    expect(night?.point).toEqual({ kind: 'CAMPFIRE' });
    p = withPhase(p, 'NIGHT', 1);
    expect(currentStep(all, p)?.id).toBe('guide-step.night');
    p = withPhase(p, 'DAWN', 1);
    expect(currentStep(all, p)?.id).toBe('guide-step.gather');
    // The second night: the night's own step is done, and the sticks still wait for day.
    p = withPhase(p, 'NIGHT', 2);
    expect(currentStep(all, p)).toBe(null);
  });

  it('says the fire is out, ahead of everything, until it is lit again (#393)', () => {
    const all = steps();
    let p = withPhase(NO_PROGRESS, 'DAY', 1);
    expect(currentStep(all, p)?.id).toBe('guide-step.walk');
    p = withState(p, 'FIRE_OUT', true);
    const out = currentStep(all, p);
    expect(out?.id).toBe('guide-step.fire-out');
    expect(stepText(out!)).toMatch(/no safety or healing/);
    expect(stepText(out!)).toMatch(/torch/);
    expect(out?.point).toEqual({ kind: 'CAMPFIRE' });
    p = withPhase(p, 'NIGHT', 1);
    expect(currentStep(all, p)?.id).toBe('guide-step.fire-out');
    p = withState(p, 'FIRE_OUT', false);
    expect(currentStep(all, p)?.id).toBe('guide-step.night');
  });

  it('skips the search where the game has no containers', () => {
    let p = withPosition(withPosition(NO_PROGRESS, { x: 0, z: 0 }), { x: 9, z: 0 });
    p = withEvents(p, [ev({ type: 'CONTAINERS_CHANGED', searched: [], full: true, count: 0 })], ME);
    expect(currentStep(steps(), p)?.id).toBe('guide-step.gather');
  });

  it('keeps clear of the bar and steps aside for the downed rows (the same place, CSS)', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(
      new URL('../src/ui/guide/GuideLine.module.css', import.meta.url),
      'utf8',
    );
    expect(css).toMatch(
      /top: calc\(max\(var\(--space-4\), env\(safe-area-inset-top\)\) \+ 132px\)/,
    );
    expect(css).toMatch(/pointer-events: none/);
  });
});
