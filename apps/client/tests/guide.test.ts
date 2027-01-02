import {
  FIRE_LOW_SECONDS,
  GuideStepType,
  RecipeType,
  checkGuideSteps,
  type GuideStepDef,
} from '@fch/content';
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
  fireStates,
  withFire,
  withState,
  lineShows,
  GUIDE_DONE_MS,
  shownAfter,
  litStep,
  LIT_AFTER_WALK_M,
  withPack,
  withRecipeCounts,
  NO_LIGHT_HINT,
  nextLightHint,
} from '../src/ui/guide/guide-model';
import { FIRST_MINUTES_GUIDE, guideOn } from '../src/ui/guide/guide-switch';
import { isAgain, offStepUse, ownPackOut } from '../src/ui/guide/guide-model';

const ME = 7;
const steps = (): GuideStepDef[] =>
  withRecipeCounts(
    [...gameContent().all(GuideStepType)].sort((a, b) => a.order - b.order),
    (recipe, item) =>
      gameContent()
        .get(RecipeType, recipe as never)
        ?.inputs.find((i) => i.item === item)?.count ?? 0,
  );
const ev = (e: Record<string, unknown>) => ({ tick: 1, ...e }) as unknown as SimEvent;

describe('the first minutes guide (#296, the playable build)', () => {
  it('is on in the playable build (off on main), and ?guide=1 or ?guide=0 says otherwise', () => {
    // The playable build turns the switch on (#393, 66ddea61); on main it stays off.
    expect(FIRST_MINUTES_GUIDE).toBe(true);
    expect(guideOn('')).toBe(true);
    expect(guideOn('?guide=1')).toBe(true);
    expect(guideOn('?guide=0')).toBe(false);
  });

  it('has its steps as content: valid, in order, each a short line', () => {
    const all = steps();
    expect(all.map((s) => s.id)).toEqual([
      'guide-step.walk',
      'guide-step.search',
      'guide-step.gather',
      'guide-step.equip',
      'guide-step.gather-fiber',
      'guide-step.craft',
      'guide-step.fire',
      'guide-step.night',
      'guide-step.fire-low',
      'guide-step.fire-embers',
      'guide-step.fire-out-heals',
      'guide-step.fire-out',
      'guide-step.own-pack',
      'guide-step.light-dark',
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
    // #397, the owner could not find fiber: the stick, taking it up, then fiber, each its own
    // line, done by what the pack and the hand hold, not by three goes at anything.
    const gather = ev({
      type: 'RESOURCES_GATHERED',
      entityId: ME,
      nodeId: 1,
      items: [],
      dropped: [],
    });
    p = withEvents(p, [gather, gather, gather], ME);
    expect(currentStep(all, p)?.id).toBe('guide-step.search');
    p = withEvents(
      p,
      [ev({ type: 'CONTAINER_SEARCHED', entityId: ME, containerId: 0, items: [] })],
      ME,
    );
    expect(currentStep(all, p)?.id).toBe('guide-step.gather');
    // Two goes at the deadfall: sticks and wood, no fiber.
    p = withPack(
      p,
      [
        { itemId: 'item.stick', count: 2 },
        { itemId: 'item.wood', count: 3 },
      ],
      false,
    );
    expect(currentStep(all, p)?.id).toBe('guide-step.equip');
    p = withPack(
      p,
      [
        { itemId: 'item.stick', count: 1 },
        { itemId: 'item.wood', count: 3 },
      ],
      true,
    );
    expect(currentStep(all, p)?.id).toBe('guide-step.gather-fiber');
    expect(currentStep(all, p)?.point).toEqual({ kind: 'NODE', item: 'item.fiber' });
    // One fiber is not the two the torch takes.
    p = withPack(
      p,
      [
        { itemId: 'item.stick', count: 1 },
        { itemId: 'item.fiber', count: 1 },
      ],
      true,
    );
    expect(currentStep(all, p)?.id).toBe('guide-step.gather-fiber');
    p = withPack(
      p,
      [
        { itemId: 'item.stick', count: 1 },
        { itemId: 'item.fiber', count: 3 },
      ],
      true,
    );
    expect(currentStep(all, p)?.id).toBe('guide-step.craft');
    // The stick dropped before the torch is made: back to the stick.
    p = withPack(p, [{ itemId: 'item.fiber', count: 3 }], true);
    expect(currentStep(all, p)?.id).toBe('guide-step.gather');
    p = withPack(
      p,
      [
        { itemId: 'item.stick', count: 1 },
        { itemId: 'item.fiber', count: 3 },
      ],
      true,
    );
    p = withEvents(
      p,
      [ev({ type: 'CRAFTED', entityId: ME, recipeId: 'r', made: [], dropped: [], used: [] })],
      ME,
    );
    // Made: the materials used up no longer call their steps back.
    p = withPack(p, [{ itemId: 'item.torch', count: 1 }], true);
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
    expect(stepText(out!)).toMatch(/no safety/);
    expect(stepText(out!)).not.toMatch(/heal/);
    expect(stepText(out!)).toMatch(/torch/);
    expect(out?.point).toEqual({ kind: 'CAMPFIRE' });
    p = withPhase(p, 'NIGHT', 1);
    expect(currentStep(all, p)?.id).toBe('guide-step.fire-out');
    p = withState(p, 'FIRE_OUT', false);
    expect(currentStep(all, p)?.id).toBe('guide-step.night');
  });

  it('says wood alone relights while the embers glow, and the torch once cold (#394)', () => {
    const all = steps();
    const day = withPhase(NO_PROGRESS, 'DAY', 1);
    // Out with 30 s of embers left: the wood line, no torch.
    const warm = fireStates({ lit: false, embersLeft: 30 });
    expect(warm).toEqual({ out: true, heals: false, embersMs: 30_000, low: false, lowInMs: 0 });
    let p = withFire(day, warm);
    const embers = currentStep(all, p);
    expect(embers?.id).toBe('guide-step.fire-embers');
    expect(stepText(embers!)).toMatch(/wood/);
    expect(stepText(embers!)).not.toMatch(/torch|heal/);
    expect(embers?.point).toEqual({ kind: 'CAMPFIRE' });
    // The embers go cold: the torch line.
    p = withState(p, 'FIRE_EMBERS', false);
    expect(currentStep(all, p)?.id).toBe('guide-step.fire-out');
    // Sent cold, or without an embers rule at all (the field absent): the torch line.
    expect(currentStep(all, withFire(day, fireStates({ lit: false, embersLeft: 0 })))?.id).toBe(
      'guide-step.fire-out',
    );
    expect(currentStep(all, withFire(day, fireStates({ lit: false })))?.id).toBe(
      'guide-step.fire-out',
    );
    // Lit again: the embers no longer count, and the sequence comes back.
    p = withFire(p, fireStates({ lit: true, embersLeft: 12 }));
    expect(currentStep(all, p)?.id).toBe('guide-step.walk');
    expect(currentStep(all, withFire(day, fireStates(null)))?.id).toBe('guide-step.walk');
  });

  it('says healing stopped only where the fire heals (#393)', () => {
    const all = steps();
    const day = withPhase(NO_PROGRESS, 'DAY', 1);
    const cold = currentStep(all, withFire(day, fireStates({ lit: false, healPerSecond: 1 })));
    expect(cold?.id).toBe('guide-step.fire-out-heals');
    expect(stepText(cold!)).toMatch(/no safety or healing/);
    expect(stepText(cold!)).toMatch(/torch/);
    // Healing on, embers warm: the wood line still comes first.
    const warm = fireStates({ lit: false, embersLeft: 5, healPerSecond: 1 });
    expect(currentStep(all, withFire(day, warm))?.id).toBe('guide-step.fire-embers');
    // No line but the healing one ever says "heal".
    for (const s of all.filter((x) => String(x.id) !== 'guide-step.fire-out-heals')) {
      expect(stepText(s)).not.toMatch(/heal/i);
    }
  });

  it('in a night fight by camp, the fire line shows from low until out, without a gap (#393)', () => {
    const all = steps();
    const night = withPhase(NO_PROGRESS, 'NIGHT', 1);
    const fight = { down: false, woke: false, hidden: false, fight: true };
    // A foe at the camp's edge the whole time, the fire burning down a second at a time, as the
    // authority sends it: out at 0, with warm embers for 20 s (#396) or with no embers rule (main).
    for (const embers of [20, undefined]) {
      let p = night;
      const seen: string[] = [];
      for (let fuel = FIRE_LOW_SECONDS + 30; fuel >= -25; fuel--) {
        const lit = fuel > 0;
        const sent = lit
          ? { lit, fuel, burnPerSecond: 1 }
          : {
              lit,
              fuel: 0,
              burnPerSecond: 1,
              ...(embers === undefined ? {} : { embersLeft: Math.max(0, embers + fuel) }),
            };
        p = withFire(p, fireStates(sent));
        const step = currentStep(all, p)!;
        const shows = lineShows(step, fight);
        if (fuel > FIRE_LOW_SECONDS) {
          // Not low yet: an ordinary hint, which steps aside in the fight.
          expect(step.urgent ?? false).toBe(false);
          expect(shows).toBe(false);
          continue;
        }
        expect(shows, `a fire line shows at ${fuel} s`).toBe(true);
        seen.push(String(step.id));
      }
      expect([...new Set(seen)]).toEqual(
        embers === undefined
          ? ['guide-step.fire-low', 'guide-step.fire-out']
          : ['guide-step.fire-low', 'guide-step.fire-embers', 'guide-step.fire-out'],
      );
    }
    // Ordinary steps still step aside in a fight, and nothing shows while down or under the
    // waking card.
    const walk = all.find((s) => String(s.id) === 'guide-step.walk')!;
    expect(lineShows(walk, fight)).toBe(false);
    expect(lineShows(walk, { ...fight, fight: false })).toBe(true);
    const low = all.find((s) => String(s.id) === 'guide-step.fire-low')!;
    expect(lineShows(low, { ...fight, down: true })).toBe(false);
    expect(lineShows(low, { ...fight, woke: true })).toBe(false);
    // Nor over the card to name a recruit (#397 follow-up, item 9), the fire's warnings neither.
    expect(lineShows(walk, { ...fight, fight: false, naming: true })).toBe(false);
    expect(lineShows(low, { ...fight, naming: true })).toBe(false);
    expect(lineShows(walk, { ...fight, fight: false, naming: false })).toBe(true);
  });

  it('times the fire going low from the last message, and says Feed as the button does', () => {
    expect(fireStates({ lit: true, fuel: FIRE_LOW_SECONDS + 30, burnPerSecond: 0.5 })).toEqual(
      expect.objectContaining({ low: false, lowInMs: (FIRE_LOW_SECONDS + 60) * 1000 }),
    );
    expect(fireStates({ lit: true, fuel: 10, burnPerSecond: 1 })).toEqual(
      expect.objectContaining({ low: true, lowInMs: 0 }),
    );
    // Out, or a fire that does not burn: never low.
    expect(fireStates({ lit: false, fuel: 0, burnPerSecond: 1 }).low).toBe(false);
    expect(fireStates({ lit: true, fuel: 10, burnPerSecond: 0 }).low).toBe(false);
    // The button at the fire says Feed (fire-prompt.ts): the lines that say which to press too.
    for (const s of steps().filter(
      (x) => /press/.test(stepText(x)) && x.point?.kind === 'CAMPFIRE',
    ))
      expect(stepText(s), String(s.id)).toMatch(/press Feed/);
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

describe('a fire warning takes the line at once (#393)', () => {
  const all = steps();
  const find = (id: string) => all.find((s) => String(s.id) === id)!;
  const low = find('guide-step.fire-low');
  const walk = all.find((s) => !s.urgent)!;
  const aside = { down: false, woke: false, hidden: false, fight: false };

  it('an ordinary step ticks first; an urgent one replaces it with no tick', () => {
    const next = all.find((s) => !s.urgent && s.id !== walk.id)!;
    const ticked = shownAfter({ step: walk, done: false }, next);
    expect(ticked.now).toEqual({ step: walk, done: true });
    expect(shownAfter(ticked.now, next).then).toEqual({
      ms: walk.linger === undefined ? GUIDE_DONE_MS : walk.linger * 1000,
      shown: { step: next, done: false },
    });
    expect(shownAfter({ step: walk, done: false }, low)).toEqual({
      now: { step: low, done: false },
    });
    // Mid-tick too.
    expect(shownAfter({ step: walk, done: true }, low).now).toEqual({ step: low, done: false });
  });

  it('there the moment the pack or the card after waking closes, and in a fight', () => {
    // The fire went low while the pack was open: the line already holds the warning, hidden.
    const shown = shownAfter({ step: walk, done: false }, low).now!;
    expect(lineShows(shown.step, { ...aside, hidden: true })).toBe(false);
    expect(lineShows(shown.step, { ...aside, woke: true })).toBe(false);
    // Closed: shown on that same render, nothing between.
    expect(lineShows(shown.step, aside)).toBe(true);
    expect(lineShows(shown.step, { ...aside, fight: true })).toBe(true);
  });
});

describe('a lit thing’s hint takes over from how to walk (#397 blind review)', () => {
  it('walk stays first at spawn; gives way after 2 m or a use, or standing still for Search/Gather', () => {
    const all = steps();
    const p = withPhase(NO_PROGRESS, 'DAY', 1);
    const now = currentStep(all, p)!;
    expect(now.id).toBe('guide-step.walk');
    // At spawn, whatever is lit, walking comes first.
    for (const kind of [null, 'CAMPFIRE', 'CONTAINER', 'RESOURCE_NODE'])
      expect(litStep(all, p, now, kind)!.id).toBe('guide-step.walk');
    // Walked 2 m (the step asks 3): the lit thing's hint.
    const walked = { ...p, walked: LIT_AFTER_WALK_M };
    expect(litStep(all, walked, now, 'CONTAINER')!.id).toBe('guide-step.search');
    expect(litStep(all, walked, now, 'RESOURCE_NODE')!.id).toBe('guide-step.gather');
    expect(litStep(all, walked, now, 'CAMPFIRE')!.id).toBe('guide-step.fire');
    // Used something already (fed the fire): the same.
    const used = { ...p, deeds: { FIRE_FED: 1 } };
    expect(litStep(all, used, now, 'CONTAINER')!.id).toBe('guide-step.search');
    // Standing still: Search or Gather takes over, never the fire.
    expect(litStep(all, p, now, 'CONTAINER', true)!.id).toBe('guide-step.search');
    expect(litStep(all, p, now, 'RESOURCE_NODE', true)!.id).toBe('guide-step.gather');
    expect(litStep(all, p, now, 'CAMPFIRE', true)!.id).toBe('guide-step.walk');
    // Nothing among the steps for it (a teammate to revive): walk stays.
    expect(litStep(all, walked, now, 'DOWNED')!.id).toBe('guide-step.walk');
    // A step that points stays, whatever is lit.
    const search = all.find((s) => String(s.id) === 'guide-step.search')!;
    expect(litStep(all, walked, search, 'RESOURCE_NODE')).toBe(search);
  });
  it('equip and craft hold whatever is lit: only walking gives way (the supervisor, play of 7)', () => {
    const all = steps();
    // Walked well past the walk step, the stick gathered and not in the hand; the deadfall lit.
    const p = withPack(
      { ...withPhase(NO_PROGRESS, 'DAY', 1), walked: 40, deeds: { RESOURCES_GATHERED: 1 } },
      [{ itemId: 'item.stick', count: 1 }],
      false,
    );
    const now = all.find((s) => String(s.id) === 'guide-step.equip')!;
    for (const kind of [null, 'RESOURCE_NODE', 'CONTAINER', 'CAMPFIRE'])
      expect(litStep(all, p, now, kind)!.id, String(kind)).toBe('guide-step.equip');
    expect(litStep(all, p, now, 'RESOURCE_NODE', true)!.id).toBe('guide-step.equip');
    // The craft step holds too.
    const craft = all.find((s) => String(s.id) === 'guide-step.craft')!;
    expect(litStep(all, p, craft, 'RESOURCE_NODE')).toBe(craft);
  });
  it('the stick line names the button as it reads (GATHER), never "Use"', () => {
    const gather = steps().find((s) => String(s.id) === 'guide-step.gather')!;
    expect(stepText(gather)).toMatch(/press Gather$/);
  });
  it('the stick asked for again once the first is in the hand says why (#397, play of 7)', () => {
    const all = steps();
    const base = {
      ...withPhase(NO_PROGRESS, 'DAY', 1),
      walked: 40,
      deeds: { RESOURCES_GATHERED: 1, CONTAINER_SEARCHED: 1 },
    };
    // The first time: the plain line.
    const first = withPack(base, [], false);
    const gather = currentStep(all, first)!;
    expect(gather.id).toBe('guide-step.gather');
    expect(isAgain(all, gather, first)).toBe(false);
    expect(stepText(gather, isAgain(all, gather, first))).toMatch(/^Gather a stick/);
    // The stick taken up into the hand, none left in the pack: the step is back, and says why.
    const held = withPack(base, [], true);
    const again = currentStep(all, held)!;
    expect(again.id).toBe('guide-step.gather');
    expect(isAgain(all, again, held)).toBe(true);
    expect(stepText(again, true)).toBe(
      'One more stick, for a torch: Gather at the {target|deadfall}',
    );
    // A step with no such line keeps its own.
    const craft = all.find((s) => String(s.id) === 'guide-step.craft')!;
    expect(isAgain(all, craft, held)).toBe(false);
  });
  it('a midway start with a stick in the hand never reads "Gather a stick" (#397, playable 10)', () => {
    const all = steps();
    const start = withPhase(NO_PROGRESS, 'DAY', 1);
    // The stick in the hand from the start, nothing in the pack, nothing done yet.
    const p = withPack(start, [], true, 'item.stick');
    const gather = all.find((s) => String(s.id) === 'guide-step.gather')!;
    expect(isAgain(all, gather, p)).toBe(true);
    expect(stepText(gather, isAgain(all, gather, p))).toMatch(/^One more stick, for a torch/);
    // Holding something else: the stick asked for is the first.
    const other = withPack(start, [], true, 'item.knife');
    expect(
      isAgain(
        all.filter((s) => String(s.id) !== 'guide-step.equip'),
        gather,
        other,
      ),
    ).toBe(false);
  });
  it('the search line asks only for the search it ticks on (#397, play of 7)', () => {
    const search = steps().find((s) => String(s.id) === 'guide-step.search')!;
    expect(search.done).toMatchObject({ kind: 'DEED', deed: 'CONTAINER_SEARCHED' });
    expect(stepText(search)).not.toMatch(/pick up/);
  });
  it('the fire’s low line in the words the supervisor gave', () => {
    const low = steps().find((s) => String(s.id) === 'guide-step.fire-low')!;
    expect(stepText(low)).toBe('The fire is dying: stand by it and feed it wood');
  });
});

describe('the light at dusk: said once when it gets dark with the light off (#397)', () => {
  it('holds from dusk until the light goes on or it expires, and not again before the next dark', () => {
    let h = nextLightHint(NO_LIGHT_HINT, 'DAY', false);
    expect(h.holds).toBe(false);
    h = nextLightHint(h, 'DUSK', false);
    expect(h.holds).toBe(true);
    h = nextLightHint(h, 'DUSK', true);
    expect(h.holds).toBe(false);
    // Off again the same evening: not said again.
    h = nextLightHint(h, 'NIGHT', false);
    expect(h.holds).toBe(false);
    // Day, then the next dusk with it off: said again.
    h = nextLightHint(nextLightHint(h, 'DAWN', false), 'DAY', false);
    h = nextLightHint(h, 'DUSK', false);
    expect(h.holds).toBe(true);
    // It lets the line go after its time.
    h = nextLightHint(h, 'DUSK', false, true);
    expect(h.holds).toBe(false);
    // Light on when it gets dark: nothing to say.
    expect(nextLightHint(nextLightHint(NO_LIGHT_HINT, 'DAY', true), 'DUSK', true).holds).toBe(
      false,
    );
  });
  it('its step takes the line while it holds, and the night line comes back after', () => {
    const all = steps();
    const dusk = withPhase(NO_PROGRESS, 'DUSK', 1);
    const told = withState(dusk, 'LIGHT_OFF_IN_DARK', true);
    expect(String(currentStep(all, told)!.id)).toBe('guide-step.light-dark');
    expect(stepText(currentStep(all, told)!)).toMatch(/press Light/);
    expect(String(currentStep(all, withState(told, 'LIGHT_OFF_IN_DARK', false))?.id)).not.toBe(
      'guide-step.light-dark',
    );
    // The fire's warnings come first.
    expect(String(currentStep(all, withState(told, 'FIRE_OUT', true))!.id)).not.toBe(
      'guide-step.light-dark',
    );
  });
});

describe('in a fight bare-handed (#397, the owner met a Hollowed with nothing in hand)', () => {
  it('no gathering line; with a stick in the pack, how to take it up', () => {
    const all = steps();
    const p = withPack(
      withEvents(
        withPosition(withPosition(withPhase(NO_PROGRESS, 'DAY', 1), { x: 0, z: 0 }), {
          x: 6,
          z: 0,
        }),
        [ev({ type: 'CONTAINER_SEARCHED', entityId: ME, containerId: 0, items: [] })],
        ME,
      ),
      [],
      false,
    );
    const aside = { down: false, woke: false, hidden: false, fight: true };
    const gather = currentStep(all, p)!;
    expect(gather.id).toBe('guide-step.gather');
    expect(lineShows(gather, aside)).toBe(false);
    const armed = withPack(p, [{ itemId: 'item.stick', count: 1 }], false);
    const equip = currentStep(all, armed)!;
    expect(equip.id).toBe('guide-step.equip');
    expect(lineShows(equip, aside)).toBe(true);
    expect(stepText(equip)).toMatch(/main hand/);
    // Holding it: the fiber's line waits for the fight to end.
    const held = withPack(armed, [], true);
    expect(currentStep(all, held)!.id).toBe('guide-step.gather');
    expect(lineShows(currentStep(all, held)!, aside)).toBe(false);
  });
});

describe('the line names the button shown (#397 blind review of 2ec8df25, must 5)', () => {
  const byId = (id: string) => steps().find((s) => s.id === id)!;
  it('Use lit on loose loot while the step points at reeds: the line says what the button says', () => {
    const fiber = steps().find((s) => s.point?.kind === 'NODE' && s.point.item === 'item.fiber')!;
    expect(offStepUse(fiber, false, { kind: 'ITEM', verb: 'Pick up', name: 'Bone ×5' })).toBe(
      'Pick up the bone ×5 first: press Pick up',
    );
  });
  it('Use lit on something the player lacks the tool for: the step keeps its own line (playable 13)', () => {
    // Beside a fallen hardwood without a hatchet it said "press Chop", with "Needs a tool" on the label.
    const search = steps().find((s) => s.point?.kind === 'CONTAINER')!;
    const hardwood = { kind: 'RESOURCE_NODE', verb: 'Chop', name: 'Fallen hardwood' };
    expect(offStepUse(search, false, hardwood)).toBe('Chop the fallen hardwood first: press Chop');
    expect(offStepUse(search, false, { ...hardwood, missingTool: 'CHOPPING' })).toBeNull();
  });
  it('a name with its own word before it keeps it, and a person is named as they are', () => {
    const fiber = steps().find((s) => s.point?.kind === 'NODE' && s.point.item === 'item.fiber')!;
    // The interim shots: "Take the your pack first".
    expect(offStepUse(fiber, false, { kind: 'PACK', verb: 'Take', name: 'Your pack' })).toBe(
      'Take your pack first: press Take',
    );
    expect(offStepUse(fiber, false, { kind: 'DOWNED_PLAYER', verb: 'Revive', name: 'Ana' })).toBe(
      'Revive Ana first: press Revive',
    );
  });
  it("Use lit on the step's own kind, on nothing, or the step done or pointing nowhere: the step's words", () => {
    const gather = byId('guide-step.gather');
    expect(
      offStepUse(gather, false, { kind: 'RESOURCE_NODE', verb: 'Gather', name: 'Deadfall pile' }),
    ).toBeNull();
    expect(offStepUse(gather, false, null)).toBeNull();
    expect(offStepUse(gather, true, { kind: 'ITEM', verb: 'Pick up', name: 'Bone' })).toBeNull();
    const walk = steps().find((s) => s.point === undefined)!;
    expect(offStepUse(walk, false, { kind: 'ITEM', verb: 'Pick up', name: 'Bone' })).toBeNull();
  });
  it('no step tells the player to press a button by a name no button shows ("press Use")', () => {
    for (const s of steps()) {
      expect(stepText(s), s.id).not.toMatch(/press Use\b/);
      expect(stepText(s, true), s.id).not.toMatch(/press Use\b/);
    }
  });
});

describe("their own pack out where they fell (#397, the supervisor's play of 9)", () => {
  it('only their own pack counts', () => {
    expect(ownPackOut({}, 'me')).toBe(false);
    expect(ownPackOut({ 4: { ownerId: 'mate' } }, 'me')).toBe(false);
    expect(ownPackOut({ 4: { ownerId: 'mate' }, 9: { ownerId: 'me' } }, 'me')).toBe(true);
    expect(ownPackOut({ 9: { ownerId: 'me' } }, null)).toBe(false);
  });

  it('takes the line from the supply crate until the pack is taken; the fire comes first', () => {
    const all = steps();
    const day = withPhase(NO_PROGRESS, 'DAY', 1);
    // Walked: the sequence is at the search step.
    const walked = withPosition(withPosition(day, { x: 0, z: 0 }), { x: 6, z: 0 });
    expect(String(currentStep(all, walked)!.id)).toBe('guide-step.search');
    const out = withState(walked, 'OWN_PACK_OUT', true);
    expect(String(currentStep(all, out)!.id)).toBe('guide-step.own-pack');
    expect(stepText(currentStep(all, out)!)).toMatch(/where you fell.*Take/);
    // Taken back: the sequence again.
    expect(String(currentStep(all, withState(out, 'OWN_PACK_OUT', false))!.id)).toBe(
      'guide-step.search',
    );
    // A dying fire matters more; the light's line waits behind it.
    expect(String(currentStep(all, withState(out, 'FIRE_LOW', true))!.id)).toBe(
      'guide-step.fire-low',
    );
    const dusk = withState(withPhase(out, 'DUSK', 1), 'LIGHT_OFF_IN_DARK', true);
    expect(String(currentStep(all, dusk)!.id)).toBe('guide-step.own-pack');
  });
});
