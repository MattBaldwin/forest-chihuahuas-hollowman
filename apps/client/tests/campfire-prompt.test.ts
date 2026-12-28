import { ItemType } from '@fch/content';
import type { CampfireState, Intent, InventoryState, SimEvent } from '@fch/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import {
  FIRE_REFUSALS,
  fireKey,
  fireLeft,
  firePrompt,
  type FireUse,
} from '../src/scenes/gathering/fire-prompt';
import { InteractionTargets } from '../src/scenes/gathering/interaction-targets';
import { bindIntentSink, gameStore } from '../src/state/game-store';
import {
  fireRefusalText,
  interactionStore,
  pressInteract,
  receiveInteractionEvents,
  resetInteractionState,
  setPromptTarget,
} from '../src/state/interaction-store';

/** What items do for a fire, from the real content (never by id in the code under test). */
const fireUse: FireUse = (id) => gameContent().get(ItemType, id)?.fire;
const burning = { entityId: 50, lit: true, fuel: 100, fuelMax: 600 };
const pack = (...ids: string[]): InventoryState =>
  // A stand-in pack: the prompt reads only item ids (other stack fields vary by branch).
  ({
    capacity: 8,
    slots: [...ids.map((itemId, i) => ({ itemId, count: 1, instanceId: i + 1 })), null],
  }) as unknown as InventoryState;
const fuels = gameContent()
  .all(ItemType)
  .filter((d) => (d.fire?.fuelSeconds ?? 0) > 0)
  .sort((a, b) => (b.fire!.fuelSeconds ?? 0) - (a.fire!.fuelSeconds ?? 0));
const starter = gameContent()
  .all(ItemType)
  .find((d) => d.fire?.starter === true);
const inert = gameContent()
  .all(ItemType)
  .find((d) => !d.fire);

describe('Use at the camp fire (#52, the playable build)', () => {
  afterEach(() => {
    bindIntentSink(null);
    resetInteractionState();
  });

  it('feeds the item that burns longest, one at a time', () => {
    expect(fuels.length).toBeGreaterThanOrEqual(2);
    const [best, worse] = [fuels[0]!.id as string, fuels.at(-1)!.id as string];
    const p = firePrompt(burning, pack(worse, best), fireUse);
    expect(p.verb).toBe('Feed');
    // The time is the name's detail (#393): a line of its own on a phone, never broken.
    expect(p.name).toBe('Camp fire');
    expect(p.detail).toBe('1 min left');
    expect(p.act).toEqual({ intent: { type: 'ADD_FUEL', itemId: best } });
  });

  it('says why when there is nothing to burn, or the fire is full', () => {
    expect(firePrompt(burning, pack(inert!.id), fireUse).act).toEqual({
      refuse: FIRE_REFUSALS.NOTHING_TO_BURN,
    });
    expect(firePrompt(burning, null, fireUse).act).toEqual({
      refuse: FIRE_REFUSALS.NOTHING_TO_BURN,
    });
    const full = { ...burning, fuel: burning.fuelMax };
    expect(firePrompt(full, pack(fuels[0]!.id), fireUse).act).toEqual({
      refuse: FIRE_REFUSALS.FULL,
    });
  });

  it('agrees with the authority: an item fits when at least half of its fuel does (#393)', () => {
    const [best, worse] = [fuels[0]!, fuels.at(-1)!];
    const long = best.fire!.fuelSeconds!;
    const short = worse.fire!.fuelSeconds!;
    expect(long).toBeGreaterThan(short);
    // Room for exactly half the longest: still fed.
    const half = { ...burning, fuel: burning.fuelMax - long / 2 };
    expect(firePrompt(half, pack(best.id), fireUse).act).toEqual({
      intent: { type: 'ADD_FUEL', itemId: best.id },
    });
    // Less than half of it fits: the shorter one goes in instead, if half of that fits...
    const tight = { ...burning, fuel: burning.fuelMax - Math.max(short / 2, long / 2 - 1) };
    if (tight.fuelMax - tight.fuel < long / 2) {
      expect(firePrompt(tight, pack(best.id, worse.id), fireUse).act).toEqual({
        intent: { type: 'ADD_FUEL', itemId: worse.id },
      });
    }
    // ...and with no room for half of anything in the pack, the fire is full.
    const brim = { ...burning, fuel: burning.fuelMax - short / 2 + 1 };
    expect(firePrompt(brim, pack(best.id, worse.id), fireUse).act).toEqual({
      refuse: FIRE_REFUSALS.FULL,
    });
  });

  it('lights a dead fire that has fuel; feeds one that has none', () => {
    const out = { ...burning, lit: false };
    const withStarter = firePrompt(
      out,
      pack(fuels[0]!.id, ...(starter ? [starter.id] : [])),
      fireUse,
    );
    expect(withStarter.verb).toBe('Light');
    expect(withStarter.act).toEqual(
      starter
        ? { intent: { type: 'RELIGHT_FIRE', itemId: starter.id } }
        : { refuse: FIRE_REFUSALS.NOTHING_TO_LIGHT },
    );
    const empty = firePrompt({ ...out, fuel: 0 }, pack(fuels[0]!.id), fireUse);
    expect(empty.verb).toBe('Feed');
    expect(empty.act).toEqual({ intent: { type: 'ADD_FUEL', itemId: fuels[0]!.id } });
  });

  it("the tag says how long the fire has, in minutes (the supervisor: show what's left)", () => {
    expect(fireLeft({ lit: true, fuel: 300, burnPerSecond: 0.74 })).toBe('6 min left');
    expect(fireLeft({ lit: true, fuel: 40, burnPerSecond: 0.74 })).toBe('going out');
    expect(fireLeft({ lit: false, fuel: 40, burnPerSecond: 0.74 })).toBe('out');
  });

  it('keys change exactly when what Use would do changes', () => {
    const a = firePrompt(burning, pack(fuels[0]!.id), fireUse);
    const b = firePrompt({ ...burning, fuel: 110 }, pack(fuels[0]!.id), fireUse); // the same minute
    const c = firePrompt(burning, pack(fuels.at(-1)!.id), fireUse);
    expect(fireKey(a)).toBe(fireKey(b));
    expect(fireKey(a)).not.toBe(fireKey(c));
  });

  it('pressing Use sends the fire intent, or only says why, and never begins a channel', () => {
    const sent: Intent[] = [];
    bindIntentSink({ sendIntent: (i: Intent) => (sent.push(i), sent.length) } as never);
    setPromptTarget(firePrompt(burning, pack(fuels[0]!.id), fireUse));
    expect(pressInteract()).toBe(true);
    expect(sent).toEqual([{ type: 'ADD_FUEL', itemId: fuels[0]!.id }]);
    setPromptTarget(firePrompt(burning, null, fireUse));
    expect(pressInteract()).toBe(false);
    expect(sent).toHaveLength(1);
    expect(interactionStore.getState().notice?.text).toBe(FIRE_REFUSALS.NOTHING_TO_BURN);
    expect(interactionStore.getState().notice?.tone).toBe('REFUSED');
  });

  it("a refused fire intent is said in words; the authority's fire state is kept", () => {
    const sent: Intent[] = [];
    bindIntentSink({ sendIntent: (i: Intent) => (sent.push(i), 7) } as never);
    setPromptTarget(firePrompt(burning, pack(fuels[0]!.id), fireUse));
    pressInteract();
    gameStore.setState({
      lastRefusal: {
        type: 'INTENT_RESULT',
        requestId: 7,
        ok: false,
        reason: 'OUT_OF_REACH',
      } as never,
    });
    expect(interactionStore.getState().notice?.text).toBe(fireRefusalText('OUT_OF_REACH'));
    gameStore.setState({ localEntityId: 3 });
    const fire: CampfireState = {
      ...burning,
      x: 1,
      z: 2,
      tier: 1,
      burnPerSecond: 1,
      radius: 6,
      radiusPerSecond: 0,
      fullRadius: 8,
      safeRadius: 5,
    };
    receiveInteractionEvents([
      {
        type: 'CAMPFIRE',
        tick: 1,
        ...fire,
        reason: 'FED',
        by: 3,
        itemId: fuels[0]!.id,
      } as SimEvent,
    ]);
    expect(interactionStore.getState().campfire).toMatchObject({ entityId: 50, x: 1, z: 2 });
    expect(interactionStore.getState().notice?.text).toMatch(/^Fed the fire: /);
    gameStore.setState({ localEntityId: null, lastRefusal: null });
  });

  it('the fire is offered in reach and faced, like any target', () => {
    const targets = new InteractionTargets({ nodes: [], content: gameContent(), nodeDefs: [] });
    const prompt = firePrompt(burning, pack(fuels[0]!.id), fireUse);
    const look = {
      x: 0,
      z: 2,
      yaw: 0,
      depleted: new Set<number>(),
      mainHand: undefined,
      items: [],
      item: () => undefined,
      fire: { id: 50, x: 0, z: 0, radius: 0.9, prompt },
    };
    expect(targets.pick(look)).toBe(prompt);
    expect(targets.pick({ ...look, z: 6 })).toBeNull();
    // Beside it, facing away: offered when Use can feed it; with nothing to burn, only in view
    // (the playable build starts the player 1.1 m from the ring with an empty pack).
    const away = { ...look, x: 1.2, z: 0.4, yaw: -Math.PI / 2 };
    expect(
      new InteractionTargets({ nodes: [], content: gameContent(), nodeDefs: [] }).pick(away),
    ).toBe(prompt);
    const idle = firePrompt(burning, null, fireUse);
    const fresh = new InteractionTargets({ nodes: [], content: gameContent(), nodeDefs: [] });
    expect(fresh.pick({ ...away, fire: { ...away.fire, prompt: idle } })).toBeNull();
    expect(fresh.pick({ ...look, fire: { ...look.fire, prompt: idle } })).toBe(idle);
  });
});

describe('the fire is offered by the knee, not only in view', () => {
  it('in reach but behind the player: offered; anything faced wins over it', async () => {
    const { fireScore, targetScore } = await import('../src/scenes/gathering/interaction-targets');
    // Facing -x (yaw π/2) at (0.31, -1.23): the fire at the origin is ~76° off the look.
    const yaw = Math.PI / 2;
    expect(targetScore(0.31, -1.23, yaw, 0, 0, 0.9)).toBe(Infinity);
    const fire = fireScore(0.31, -1.23, yaw, 0, 0, 0.9);
    expect(Number.isFinite(fire)).toBe(true);
    // A node straight ahead scores better than the unfaced fire.
    expect(targetScore(0.31, -1.23, yaw, -0.9, -1.23, 0.3)).toBeLessThan(fire);
    // Out of reach: never.
    expect(fireScore(0.31, -6, yaw, 0, 0, 0.9)).toBe(Infinity);
  });
});
