import {
  RecipeType,
  ResourceNodeType,
  SessionPresetType,
  loadGameContent,
  worldContent,
} from '@fch/content';
import { INPUT_BUTTON, type InputCommand, type Intent, type SimEvent } from '@fch/protocol';
import { generateWorld } from '@fch/worldgen';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MOVEMENT } from '../src/movement';
import { createSim } from '../src/sim';

/**
 * #307: crafting. Recipes come from content only; these tests use the first three (the torch,
 * made by hand and known from the start; gloves and the jacket, made at the campfire and learnt
 * from their materials) but every rule they check is generic.
 *
 * Player p1 spawns at (2, 0) facing −z; the test campfire stands just in front of them.
 */
const content = loadGameContent();
const FIRE = { x: 2, z: -1.2, radius: 0.4 };
const HZ = 20;

type StartItems = { itemId: string; count: number }[];

function setup(
  opts: {
    on?: boolean;
    slots?: number;
    fire?: typeof FIRE;
    stash?: StartItems;
    content?: ReturnType<typeof loadGameContent>;
  } = {},
) {
  const sim = createSim({
    seed: 'crafting',
    mode: 'MULTIPLAYER',
    content: opts.content ?? content,
    craftingOn: opts.on ?? true,
    ...(opts.stash ? { start: { stash: opts.stash } } : {}),
    config: {
      inventory: { playerSlots: opts.slots ?? 6 },
      crafting: { campfire: opts.fire ?? FIRE },
    },
  });
  sim.addPlayer('p1', { displayName: 'P1' });
  sim.events.drain();
  const act = (intent: Intent, who = 'p1') => sim.handleIntent(who, intent);
  const craft = (recipeId: string, count = 1) => act({ type: 'CRAFT', recipeId, count });
  const ticks = (n: number) => {
    for (let i = 0; i < n; i++) sim.tickOnce();
  };
  /** Every item the player holds, by id (pack only). */
  const held = (who = 'p1') => {
    const out: Record<string, number> = {};
    for (const s of sim.getInventory(who)!.slots) {
      if (s) out[s.itemId] = (out[s.itemId] ?? 0) + s.count;
    }
    return out;
  };
  return { sim, act, craft, ticks, held };
}

let seq = 0;
const input = (patch: Partial<InputCommand>): InputCommand => ({
  seq: ++seq,
  tick: 0,
  moveX: 0,
  moveY: 0,
  yaw: 0,
  pitch: 0,
  buttons: 0,
  ...patch,
});

const ofType = <K extends SimEvent['type']>(events: readonly SimEvent[], type: K) =>
  events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);

const recipe = (id: string) => content.get(RecipeType, id as never)!;

/**
 * The game's content plus test-only recipes (fixtures): a NOTE unlock, and the requirements no
 * camp can meet yet (a structure, a chihuahua in the party). Every rule they exercise is generic.
 */
function withFixtures() {
  return loadGameContent()
    .register([
      RecipeType.define({
        id: 'recipe.zz-test-note',
        inputs: [{ item: 'item.stick', count: 1 }],
        outputs: [{ item: 'item.fiber', count: 1 }],
        seconds: 1,
        unlock: { kind: 'NOTE', note: 'item.bone' },
      }),
      RecipeType.define({
        id: 'recipe.zz-test-structure',
        inputs: [{ item: 'item.stick', count: 1 }],
        outputs: [{ item: 'item.fiber', count: 1 }],
        seconds: 1,
        unlock: { kind: 'START' },
        requiresStructure: 'structure.workbench',
      }),
      RecipeType.define({
        id: 'recipe.zz-test-chihuahua',
        inputs: [{ item: 'item.stick', count: 1 }],
        outputs: [{ item: 'item.fiber', count: 1 }],
        seconds: 1,
        unlock: { kind: 'START' },
        requiresChihuahua: { role: 'KEEPER' },
      }),
    ])
    .assertValid();
}
const ticksFor = (id: string) => Math.ceil(recipe(id).seconds * HZ) + 1;

describe('the crafting switch', () => {
  it('is off in every session preset until the crafting screen ships', () => {
    for (const preset of content.all(SessionPresetType)) {
      expect(preset.crafting ?? false, preset.id).toBe(false);
    }
    const sim = createSim({ seed: 'off', mode: 'SINGLE_PLAYER', content });
    expect(sim.craftingOn).toBe(false);
  });

  it('off, refuses CRAFT, knows no recipe and sends no sync', () => {
    const { sim, craft } = setup({ on: false });
    sim.giveItem('p1', 'item.stick', 1);
    sim.giveItem('p1', 'item.fiber', 2);
    expect(craft('recipe.torch')).toEqual({ ok: false, reason: 'CRAFTING_OFF' });
    expect(sim.knownRecipes('p1')).toEqual([]);
    expect(sim.recipesSync('p1')).toBeUndefined();
  });
});

describe('crafting (#307)', () => {
  it('knows START recipes from the beginning and syncs them to the player alone', () => {
    const { sim } = setup();
    const start = content
      .all(RecipeType)
      .filter((r) => r.unlock.kind === 'START')
      .map((r) => r.id)
      .sort();
    expect(start.length).toBeGreaterThan(0);
    expect(sim.knownRecipes('p1')).toEqual(start);
    expect(sim.recipesSync('p1')).toMatchObject({
      type: 'RECIPES_KNOWN',
      audience: 'p1',
      recipeIds: start,
      learned: [],
      full: true,
    });
  });

  it('makes a hand recipe after its channel, using its inputs only when it completes', () => {
    const { sim, craft, ticks, held } = setup();
    sim.giveItem('p1', 'item.stick', 3);
    sim.giveItem('p1', 'item.fiber', 5);
    sim.events.drain();
    expect(craft('recipe.torch')).toEqual({ ok: true });
    const [started] = ofType(sim.events.drain(), 'INTERACTION_STARTED');
    expect(started?.target.kind).toBe('CRAFT');
    expect(started?.durationMs).toBe(recipe('recipe.torch').seconds * 1000);
    ticks(ticksFor('recipe.torch') - 2);
    expect(held()).toEqual({ 'item.stick': 3, 'item.fiber': 5 }); // nothing used yet
    ticks(2);
    const events = sim.events.drain();
    expect(held()).toEqual({ 'item.stick': 2, 'item.fiber': 3, 'item.torch': 1 });
    const [crafted] = ofType(events, 'CRAFTED');
    expect(crafted).toMatchObject({
      audience: 'p1',
      recipeId: 'recipe.torch',
      made: [{ itemId: 'item.torch', count: 1 }],
      dropped: [],
      used: [
        { itemId: 'item.stick', count: 1 },
        { itemId: 'item.fiber', count: 2 },
      ],
    });
    expect(ofType(events, 'INTERACTION_ENDED')[0]?.outcome).toBe('COMPLETED');
    expect(ofType(events, 'INVENTORY_CHANGED').map((e) => e.reason)).toContain('CRAFTED');
  });

  it('refuses unknown recipes, missing materials and bad counts', () => {
    const { sim, craft } = setup();
    expect(craft('recipe.torch')).toEqual({ ok: false, reason: 'MISSING_MATERIALS' });
    expect(craft('recipe.nope')).toEqual({ ok: false, reason: 'UNKNOWN_RECIPE' });
    // Not learnt yet: only hinted at.
    expect(craft('recipe.work-gloves')).toEqual({ ok: false, reason: 'UNKNOWN_RECIPE' });
    sim.giveItem('p1', 'item.stick', 1);
    sim.giveItem('p1', 'item.fiber', 2);
    for (const count of [0, -1, 1.5, 21]) {
      expect(craft('recipe.torch', count)).toEqual({ ok: false, reason: 'INVALID_INTENT' });
    }
    expect(
      sim.handleIntent('p1', { type: 'CRAFT', recipeId: 7, count: 1 } as unknown as Intent),
    ).toEqual({ ok: false, reason: 'INVALID_INTENT' });
  });

  it('learns MATERIALS recipes once every material has been held, not necessarily at once', () => {
    const { sim, act, ticks } = setup();
    sim.giveItem('p1', 'item.cloth', 1);
    ticks(10);
    expect(sim.knownRecipes('p1')).not.toContain('recipe.work-gloves');
    // Drop the cloth, then pick up fiber: it was held before, so it still counts.
    const cloth = sim.getInventory('p1')!.slots.find((s) => s?.itemId === 'item.cloth')!;
    expect(act({ type: 'DROP_ITEM', itemInstanceId: cloth.instanceId, count: 1 })).toEqual({
      ok: true,
    });
    sim.giveItem('p1', 'item.fiber', 1);
    sim.events.drain();
    ticks(10);
    const known = ofType(sim.events.drain(), 'RECIPES_KNOWN');
    expect(known).toHaveLength(1);
    expect(known[0]).toMatchObject({ audience: 'p1' });
    expect([...known[0]!.learned].sort()).toEqual(['recipe.camp-jacket', 'recipe.work-gloves']);
    expect(sim.knownRecipes('p1')).toContain('recipe.work-gloves');
    ticks(20);
    expect(ofType(sim.events.drain(), 'RECIPES_KNOWN')).toEqual([]); // told once
  });

  it('learns at the end of the tick the pack changed, and a pause right after keeps it (#307)', () => {
    // In play: a player picks something up and opens the pack at once, which pauses a single-player
    // game. The regular look runs every 5th tick; the pack changing makes it run at that tick's end.
    const { sim, ticks } = setup();
    ticks(1); // tick 1: the next tick (2) is not one of the regular looks
    expect(sim.tick % 5).not.toBe(4);
    sim.giveItem('p1', 'item.cloth', 1);
    sim.giveItem('p1', 'item.fiber', 1);
    sim.events.drain();
    ticks(1);
    const known = ofType(sim.events.drain(), 'RECIPES_KNOWN');
    expect(known).toHaveLength(1);
    expect(known[0]).toMatchObject({ audience: 'p1', tick: sim.tick });
    expect([...known[0]!.learned].sort()).toEqual(['recipe.camp-jacket', 'recipe.work-gloves']);
    // Paused right after (no tick runs): it stays known, and nothing is told twice.
    expect(sim.knownRecipes('p1')).toContain('recipe.work-gloves');
    expect(sim.recipesSync('p1')).toMatchObject({
      recipeIds: expect.arrayContaining(['recipe.work-gloves']),
    });
    ticks(10);
    expect(ofType(sim.events.drain(), 'RECIPES_KNOWN')).toEqual([]);
  });

  it('learns nothing sooner than the regular look could: one material alone teaches nothing (#307)', () => {
    const { sim, ticks } = setup();
    ticks(1);
    sim.giveItem('p1', 'item.cloth', 1);
    ticks(1);
    expect(sim.knownRecipes('p1')).not.toContain('recipe.work-gloves');
    ticks(10);
    expect(sim.knownRecipes('p1')).not.toContain('recipe.work-gloves');
    expect(ofType(sim.events.drain(), 'RECIPES_KNOWN')).toEqual([]);
  });

  it('keeps what a player knows across a reconnect', () => {
    const { sim, ticks } = setup();
    sim.giveItem('p1', 'item.cloth', 1);
    sim.giveItem('p1', 'item.fiber', 1);
    ticks(10);
    sim.setPlayerConnected('p1', false);
    ticks(5);
    sim.setPlayerConnected('p1', true);
    expect(sim.knownRecipes('p1')).toContain('recipe.work-gloves');
  });

  it('makes campfire recipes only at the fire', () => {
    const away = setup({ fire: { x: 30, z: 30, radius: 0.4 } });
    away.sim.giveItem('p1', 'item.cloth', 2);
    away.sim.giveItem('p1', 'item.fiber', 2);
    away.ticks(10);
    expect(away.craft('recipe.work-gloves')).toEqual({ ok: false, reason: 'OUT_OF_RANGE' });

    const { sim, craft, ticks, held } = setup();
    sim.giveItem('p1', 'item.cloth', 2);
    sim.giveItem('p1', 'item.fiber', 2);
    ticks(10);
    expect(craft('recipe.work-gloves')).toEqual({ ok: true });
    ticks(ticksFor('recipe.work-gloves'));
    expect(held()).toEqual({ 'item.work-gloves': 1 });
  });

  it('says where the campfire is, and a player standing just off it, facing it, is there', () => {
    const away = setup({ fire: { x: 30, z: 30, radius: 0.4 } });
    expect(away.sim.craftingStation).toEqual({ x: 30, z: 30, radius: 0.4 });
    // As the test spawn `?spawn=campfire` stands a player: 0.6 m off its edge, looking at it (−Z).
    const { x, z, radius } = away.sim.craftingStation;
    const motion = away.sim.getPlayerMotion('p1')!;
    away.sim.setPlayerMotion('p1', { ...motion, x, z: z + radius + 0.6, yaw: 0, vx: 0, vz: 0 });
    away.sim.giveItem('p1', 'item.cloth', 2);
    away.sim.giveItem('p1', 'item.fiber', 2);
    away.ticks(10);
    expect(away.craft('recipe.work-gloves')).toEqual({ ok: true });
    away.ticks(ticksFor('recipe.work-gloves'));
    expect(away.held()).toEqual({ 'item.work-gloves': 1 });
  });

  it('tells the player whether they stand at the campfire, when it changes and after a sync (#362)', () => {
    const { sim, ticks } = setup();
    const { x, z, radius } = sim.craftingStation;
    const place = () =>
      ofType(sim.events.drain(), 'CRAFT_PLACE').map((e) => ({
        to: e.audience,
        at: e.atCampfire,
      }));
    const standAt = (dz: number) => {
      const motion = sim.getPlayerMotion('p1')!;
      sim.setPlayerMotion('p1', { ...motion, x, z: z + dz, yaw: 0, vx: 0, vz: 0 });
    };
    standAt(40);
    ticks(1);
    expect(place()).toEqual([{ to: 'p1', at: false }]);
    ticks(3);
    expect(place()).toEqual([]); // only on a change
    standAt(radius + 0.6);
    ticks(1);
    expect(place()).toEqual([{ to: 'p1', at: true }]);
    sim.recipesSync('p1');
    ticks(1);
    expect(place()).toEqual([{ to: 'p1', at: true }]); // again after a sync
    standAt(40);
    ticks(1);
    expect(place()).toEqual([{ to: 'p1', at: false }]);
  });

  it('where it says "at the campfire", a campfire craft begins, facing any way; where not, never', () => {
    const { sim, craft, ticks } = setup({ stash: [{ itemId: 'item.cloth', count: 50 }] });
    sim.giveItem('p1', 'item.fiber', 50);
    sim.giveItem('p1', 'item.cloth', 1); // held, it teaches the gloves; the stash has the rest
    sim.events.drain();
    ticks(10);
    const { x, z } = sim.craftingStation;
    let told = ofType(sim.events.drain(), 'CRAFT_PLACE').at(-1)?.atCampfire;
    const seen = new Set<boolean>();
    for (let d = 0.5; d <= 4; d += 0.1) {
      for (const yaw of [0, Math.PI / 2, Math.PI]) {
        const motion = sim.getPlayerMotion('p1')!;
        sim.setPlayerMotion('p1', { ...motion, x, z: z + d, yaw, vx: 0, vz: 0 });
        ticks(1);
        for (const e of ofType(sim.events.drain(), 'CRAFT_PLACE')) told = e.atCampfire;
        const result = craft('recipe.work-gloves');
        expect(result?.ok, `${d.toFixed(1)} m, yaw ${yaw.toFixed(2)}`).toBe(told);
        seen.add(result?.ok === true);
        if (result?.ok) sim.handleIntent('p1', { type: 'CANCEL_INTERACTION' });
        ticks(1);
      }
    }
    expect([...seen].sort()).toEqual([false, true]); // both sides of the edge were tried
  });

  it('at the campfire, takes from the pack first and the camp stash for the rest', () => {
    const { sim, craft, ticks, held } = setup({
      stash: [
        { itemId: 'item.cloth', count: 5 },
        { itemId: 'item.fiber', count: 1 },
      ],
    });
    sim.giveItem('p1', 'item.cloth', 1);
    sim.giveItem('p1', 'item.fiber', 1);
    ticks(10);
    sim.events.drain();
    expect(craft('recipe.work-gloves')).toEqual({ ok: true });
    ticks(ticksFor('recipe.work-gloves'));
    const [crafted] = ofType(sim.events.drain(), 'CRAFTED');
    expect(crafted?.used).toEqual([
      { itemId: 'item.cloth', count: 1 },
      { itemId: 'item.fiber', count: 1 },
      { itemId: 'item.cloth', count: 1 },
      { itemId: 'item.fiber', count: 1 },
    ]);
    expect(held()).toEqual({ 'item.work-gloves': 1 });
    expect(sim.stash.count('item.cloth')).toBe(4);
    expect(sim.stash.count('item.fiber')).toBe(0);
  });

  it('never uses the stash for a hand recipe', () => {
    const { sim, craft } = setup({ stash: [{ itemId: 'item.fiber', count: 5 }] });
    sim.giveItem('p1', 'item.stick', 1);
    expect(craft('recipe.torch')).toEqual({ ok: false, reason: 'MISSING_MATERIALS' });
  });

  it('is interrupted by moving, and then uses nothing', () => {
    const { sim, craft, ticks, held } = setup();
    sim.giveItem('p1', 'item.stick', 1);
    sim.giveItem('p1', 'item.fiber', 2);
    sim.events.drain();
    expect(craft('recipe.torch')).toEqual({ ok: true });
    ticks(5);
    sim.applyInput('p1', input({ moveY: 1 }));
    ticks(ticksFor('recipe.torch'));
    const events = sim.events.drain();
    expect(ofType(events, 'INTERACTION_ENDED')[0]).toMatchObject({
      outcome: 'INTERRUPTED',
      reason: 'MOVED',
    });
    expect(ofType(events, 'CRAFTED')).toEqual([]);
    expect(held()).toEqual({ 'item.stick': 1, 'item.fiber': 2 });
  });

  it('is interrupted by damage, and then uses nothing', () => {
    const { sim, craft, ticks, held } = setup();
    sim.giveItem('p1', 'item.stick', 1);
    sim.giveItem('p1', 'item.fiber', 2);
    const at = sim.getPlayerMotion('p1')!;
    const foe = sim.spawnCombatant({
      faction: 'HOLLOW',
      position: { x: at.x, y: at.y, z: at.z + 1.2 },
      yaw: 0,
      healthMax: 50,
    });
    sim.events.drain();
    expect(craft('recipe.torch')).toEqual({ ok: true });
    sim.setCombatantControl(foe, { buttons: INPUT_BUTTON.ATTACK_LIGHT, yaw: 0 });
    ticks(1);
    sim.setCombatantControl(foe, { buttons: 0, yaw: 0 });
    ticks(ticksFor('recipe.torch'));
    const events = sim.events.drain();
    expect(ofType(events, 'ENTITY_DAMAGED').length).toBeGreaterThan(0);
    expect(ofType(events, 'INTERACTION_ENDED')[0]).toMatchObject({
      outcome: 'INTERRUPTED',
      reason: 'DAMAGED',
    });
    expect(ofType(events, 'CRAFTED')).toEqual([]);
    expect(held()).toEqual({ 'item.stick': 1, 'item.fiber': 2 });
  });

  it('two players at the fire drawing on the same stash: one craft, nothing lost or doubled', () => {
    // Each needs two fiber and holds one; the stash has one more: enough for only one of them.
    const { sim, act, ticks, held } = setup({ stash: [{ itemId: 'item.fiber', count: 1 }] });
    sim.addPlayer('p2', { displayName: 'P2' });
    // Beside p1, at the fire too.
    const here = sim.getPlayerMotion('p1')!;
    sim.setPlayerMotion('p2', { ...here, x: here.x + 0.3 });
    for (const who of ['p1', 'p2']) {
      sim.giveItem(who, 'item.cloth', 2);
      sim.giveItem(who, 'item.fiber', 1);
    }
    ticks(10);
    sim.events.drain();
    const craft = (who: string) =>
      act({ type: 'CRAFT', recipeId: 'recipe.work-gloves', count: 1 }, who);
    // Both start in the same tick, and both may: each sees the stash's fiber.
    expect(craft('p1')).toEqual({ ok: true });
    expect(craft('p2')).toEqual({ ok: true });
    ticks(ticksFor('recipe.work-gloves') + 2);
    const events = sim.events.drain();
    // Exactly one finishes; the other ends for want of materials and keeps everything.
    expect(ofType(events, 'CRAFTED')).toHaveLength(1);
    expect(ofType(events, 'INTERACTION_ENDED')).toContainEqual(
      expect.objectContaining({ outcome: 'INTERRUPTED', reason: 'MISSING_MATERIALS' }),
    );
    const all = { ...held('p1') };
    for (const [k, v] of Object.entries(held('p2'))) all[k] = (all[k] ?? 0) + v;
    expect(all).toEqual({ 'item.work-gloves': 1, 'item.cloth': 2, 'item.fiber': 1 });
    expect(sim.stash.count('item.fiber')).toBe(0);
  });

  it('is interrupted when a shared input leaves the stash mid-channel', () => {
    const { sim, craft, ticks, held } = setup({ stash: [{ itemId: 'item.fiber', count: 1 }] });
    sim.giveItem('p1', 'item.cloth', 2);
    sim.giveItem('p1', 'item.fiber', 1);
    ticks(10);
    sim.events.drain();
    expect(craft('recipe.work-gloves')).toEqual({ ok: true });
    ticks(3);
    expect(sim.stash.take('item.fiber', 1)).toBe(true); // someone else took it
    ticks(ticksFor('recipe.work-gloves'));
    const [ended] = ofType(sim.events.drain(), 'INTERACTION_ENDED');
    expect(ended).toMatchObject({ outcome: 'INTERRUPTED', reason: 'MISSING_MATERIALS' });
    expect(held()).toEqual({ 'item.cloth': 2, 'item.fiber': 1 });
  });

  it('repeats a craft while the materials last, then stops', () => {
    const { sim, craft, ticks, held } = setup();
    sim.giveItem('p1', 'item.stick', 2);
    sim.giveItem('p1', 'item.fiber', 5);
    sim.events.drain();
    expect(craft('recipe.torch', 5)).toEqual({ ok: true });
    ticks(ticksFor('recipe.torch') * 6);
    const events = sim.events.drain();
    expect(ofType(events, 'CRAFTED')).toHaveLength(2);
    expect(ofType(events, 'INTERACTION_STARTED')).toHaveLength(2);
    expect(held()).toEqual({ 'item.fiber': 1, 'item.torch': 2 });
    expect(sim.getInteraction('p1')).toBeUndefined();
  });

  it('drops what does not fit at the crafter’s feet', () => {
    const { sim, craft, ticks, held } = setup({ slots: 3 });
    // After the craft a stick, a fiber and the wood still fill all three slots.
    sim.giveItem('p1', 'item.stick', 2);
    sim.giveItem('p1', 'item.fiber', 3);
    sim.giveItem('p1', 'item.wood', 1);
    sim.events.drain();
    expect(craft('recipe.torch')).toEqual({ ok: true });
    ticks(ticksFor('recipe.torch'));
    const [crafted] = ofType(sim.events.drain(), 'CRAFTED');
    expect(crafted).toMatchObject({ made: [], dropped: [{ itemId: 'item.torch', count: 1 }] });
    expect(held()).toEqual({ 'item.stick': 1, 'item.fiber': 1, 'item.wood': 1 });
    expect(groundCount(sim.snapshot(), 'item.torch')).toBe(1);
  });

  it('conserves items: every craft removes exactly its inputs and adds exactly its outputs', () => {
    const { sim, craft, ticks, held } = setup({
      slots: 12,
      stash: [{ itemId: 'item.cloth', count: 6 }],
    });
    sim.giveItem('p1', 'item.stick', 4);
    sim.giveItem('p1', 'item.fiber', 20);
    sim.giveItem('p1', 'item.cloth', 10);
    ticks(10);
    const total = (id: string) =>
      (held()[id] ?? 0) + sim.stash.count(id) + groundCount(sim.snapshot(), id);
    for (const id of sim.knownRecipes('p1')) {
      const r = recipe(id);
      const before = Object.fromEntries(
        [...r.inputs, ...r.outputs].map((l) => [l.item, total(l.item)]),
      );
      sim.events.drain();
      if (!craft(id)?.ok) continue;
      ticks(ticksFor(id));
      expect(ofType(sim.events.drain(), 'CRAFTED'), id).toHaveLength(1);
      for (const l of r.inputs) expect(total(l.item), id).toBe(before[l.item]! - l.count);
      for (const l of r.outputs) expect(total(l.item), id).toBe(before[l.item]! + l.count);
    }
    expect(sim.knownRecipes('p1').length).toBeGreaterThanOrEqual(3);
  });
});

/** Units of `itemId` lying on the ground as world items. */
function groundCount(
  snapshot: ReturnType<ReturnType<typeof createSim>['snapshot']>,
  itemId: string,
): number {
  let n = 0;
  for (const e of Object.values(snapshot.entities)) {
    if (e.item?.itemId === itemId) n += e.item.count;
  }
  return n;
}

describe('recipe rules from data (fixtures)', () => {
  it('learns a NOTE recipe the moment the note is held, and only then', () => {
    const { sim, craft, ticks, held } = setup({ content: withFixtures() });
    sim.giveItem('p1', 'item.stick', 1);
    expect(craft('recipe.zz-test-note')).toEqual({ ok: false, reason: 'UNKNOWN_RECIPE' });
    sim.events.drain();
    sim.giveItem('p1', 'item.bone', 1);
    ticks(10);
    const known = ofType(sim.events.drain(), 'RECIPES_KNOWN');
    expect(known.flatMap((e) => e.recipeIds)).toContain('recipe.zz-test-note');
    expect(craft('recipe.zz-test-note')).toEqual({ ok: true });
    ticks(Math.ceil(1 * HZ) + 1);
    expect(held()).toMatchObject({ 'item.fiber': 1, 'item.bone': 1 });
  });

  it('refuses a recipe whose structure or chihuahua the camp cannot meet yet', () => {
    const { sim, craft } = setup({ content: withFixtures() });
    sim.giveItem('p1', 'item.stick', 2);
    expect(craft('recipe.zz-test-structure')).toEqual({ ok: false, reason: 'NEEDS_STATION' });
    expect(craft('recipe.zz-test-chihuahua')).toEqual({ ok: false, reason: 'NEEDS_STATION' });
    expect(sim.getInventory('p1')!.slots.find((s) => s?.itemId === 'item.stick')?.count).toBe(2);
  });
});

describe('the first minutes', () => {
  /** How far a player walks in a minute. */
  const MINUTE_WALK = DEFAULT_MOVEMENT.walkSpeed * 60;

  for (const seed of ['first-minutes', 'a', 'b']) {
    it(`every START recipe is makeable from tool-free nodes a minute's walk from camp (${seed})`, () => {
      const world = generateWorld({ seed, ...worldContent(content), vegetation: false });
      // Node id → the items it surely gives in ring 1 without a tool.
      const freeYields = new Map<string, Set<string>>();
      for (const node of content.all(ResourceNodeType)) {
        if (node.tool?.required) continue;
        const items = node.yields
          .filter((y) => y.minRing <= 1 && y.chance >= 0.5 && y.count[1] > 0)
          .map((y) => y.item);
        freeYields.set(node.id, new Set(items));
      }
      const near = world.resourceNodes.filter((n) => Math.hypot(n.x, n.z) <= MINUTE_WALK);
      const start = content.all(RecipeType).filter((r) => r.unlock.kind === 'START');
      expect(start.length).toBeGreaterThan(0);
      for (const r of start) {
        expect(r.station, r.id).toBe('NONE'); // made anywhere, on day one
        expect(r.requiresStructure, r.id).toBeUndefined();
        expect(r.requiresChihuahua, r.id).toBeUndefined();
        for (const { item } of r.inputs) {
          const sources = near.filter((n) => freeYields.get(n.node)?.has(item));
          expect(sources.length, `${r.id}: ${item} sources`).toBeGreaterThanOrEqual(2);
        }
      }
    });
  }
});
