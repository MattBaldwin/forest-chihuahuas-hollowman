import type { Intent, SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { createSim } from '../src/sim';

function setup(slots = 4) {
  const sim = createSim({
    seed: 'inv',
    mode: 'SINGLE_PLAYER',
    config: { inventory: { playerSlots: slots } },
  });
  const eid = sim.addPlayer('p1', { displayName: 'P1' });
  sim.events.drain();
  const inv = () => sim.getInventory('p1')!;
  const idAt = (slot: number) => inv().slots[slot]!.instanceId;
  const act = (intent: Intent) => sim.handleIntent('p1', intent);
  return { sim, eid, inv, idAt, act };
}

const ofType = <K extends SimEvent['type']>(events: SimEvent[], type: K) =>
  events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);

describe('personal inventory in the sim', () => {
  it('gives every player an empty inventory of the configured size', () => {
    const { inv } = setup();
    expect(inv()).toEqual({ capacity: 4, slots: [null, null, null, null] });
    const sim = createSim({ seed: 's', mode: 'SINGLE_PLAYER' });
    sim.addPlayer('a', { displayName: 'A' });
    expect(sim.getInventory('a')?.capacity).toBe(20);
    expect(sim.getInventory('nobody')).toBeUndefined();
  });

  it('grants items server-side and announces the new inventory', () => {
    const { sim, eid, inv } = setup(1);
    expect(sim.giveItem('p1', 'item.wood', 25)).toBe(5);
    const [event] = ofType(sim.events.drain(), 'INVENTORY_CHANGED');
    expect(event).toMatchObject({ entityId: eid, reason: 'ADDED', inventory: inv() });
    expect(sim.giveItem('p1', 'item.stone', 1)).toBe(1); // nothing fit: no event
    expect(sim.events.drain()).toEqual([]);
    expect(() => sim.giveItem('p1', 'item.nope', 1)).toThrow();
    expect(() => sim.giveItem('ghost', 'item.wood', 1)).toThrow();
  });

  it('hands out copies, so callers cannot change the authoritative inventory', () => {
    const { sim, inv } = setup();
    sim.giveItem('p1', 'item.wood', 3);
    const copy = inv();
    copy.slots[0]!.count = 99;
    expect(inv().slots[0]!.count).toBe(3);
  });

  it('moves and splits stacks by intent, emitting an event for each change', () => {
    const { sim, inv, idAt, act } = setup();
    sim.giveItem('p1', 'item.wood', 10);
    sim.events.drain();
    expect(act({ type: 'SPLIT_STACK', itemInstanceId: idAt(0), count: 4 })).toEqual({ ok: true });
    expect(act({ type: 'MOVE_ITEM', itemInstanceId: idAt(1), toSlot: 3 })).toEqual({ ok: true });
    expect(inv().slots.map((s) => s?.count ?? 0)).toEqual([6, 0, 0, 4]);
    const reasons = ofType(sim.events.drain(), 'INVENTORY_CHANGED').map((e) => e.reason);
    expect(reasons).toEqual(['SPLIT', 'MOVED']);
  });

  it('drops items into the world as an ITEM entity at the player', () => {
    const { sim, eid, inv, idAt, act } = setup();
    sim.giveItem('p1', 'item.stone', 5);
    sim.events.drain();
    expect(act({ type: 'DROP_ITEM', itemInstanceId: idAt(0), count: 2 })).toEqual({ ok: true });
    expect(inv().slots[0]!.count).toBe(3);
    const events = sim.events.drain();
    const [dropped] = ofType(events, 'ITEM_DROPPED');
    expect(dropped).toMatchObject({ entityId: eid, itemId: 'item.stone', count: 2 });
    expect(ofType(events, 'INVENTORY_CHANGED')[0]?.reason).toBe('DROPPED');
    const snap = sim.snapshot();
    const world = snap.entities[dropped!.worldItemId];
    expect(world).toMatchObject({ kind: 'ITEM', item: { itemId: 'item.stone', count: 2 } });
    expect(world?.transform?.x).toBeCloseTo(snap.entities[eid]!.transform!.x);
    expect(act({ type: 'DROP_ITEM', itemInstanceId: idAt(0), count: 3 })?.ok).toBe(true);
    expect(inv().slots[0]).toBeNull();
  });

  it('uses a consumable: restores stamina and consumes one unit', () => {
    const { sim, eid, inv, idAt, act } = setup();
    sim.giveItem('p1', 'item.marshmallow', 2);
    const motion = sim.getPlayerMotion('p1')!;
    sim.setPlayerMotion('p1', { ...motion, stamina: 10 });
    sim.events.drain();
    expect(act({ type: 'USE_ITEM', itemInstanceId: idAt(0) })).toEqual({ ok: true });
    expect(sim.getPlayerMotion('p1')!.stamina).toBe(45); // marshmallow restores 35
    expect(inv().slots[0]!.count).toBe(1);
    const events = sim.events.drain();
    expect(ofType(events, 'ITEM_USED')[0]).toMatchObject({
      entityId: eid,
      itemId: 'item.marshmallow',
      consumed: true,
    });
    expect(ofType(events, 'INVENTORY_CHANGED')[0]?.reason).toBe('USED');
  });

  it('keeps the item when using it would do nothing', () => {
    const { sim, inv, idAt, act } = setup();
    sim.giveItem('p1', 'item.marshmallow', 1); // stamina is already full
    sim.giveItem('p1', 'item.flashlight-battery', 1); // no light-charge pool on players yet
    sim.giveItem('p1', 'item.wood', 1); // not usable at all
    sim.events.drain();
    expect(act({ type: 'USE_ITEM', itemInstanceId: idAt(0) })).toEqual({
      ok: false,
      reason: 'NO_EFFECT',
    });
    expect(act({ type: 'USE_ITEM', itemInstanceId: idAt(1) })).toEqual({
      ok: false,
      reason: 'NO_EFFECT',
    });
    expect(act({ type: 'USE_ITEM', itemInstanceId: idAt(2) })).toEqual({
      ok: false,
      reason: 'NOT_USABLE',
    });
    expect(inv().slots.map((s) => s?.count)).toEqual([1, 1, 1, undefined]);
    expect(sim.events.drain()).toEqual([]);
  });

  it('refuses malformed and invalid intents without changing anything', () => {
    const { sim, inv, idAt, act } = setup();
    sim.giveItem('p1', 'item.wood', 5);
    sim.events.drain();
    const before = inv();
    const id = idAt(0);
    const refused = (intent: unknown) => act(intent as Intent);
    expect(refused({ type: 'MOVE_ITEM', itemInstanceId: 'x', toSlot: 1 })).toEqual({
      ok: false,
      reason: 'INVALID_INTENT',
    });
    expect(refused({ type: 'MOVE_ITEM', itemInstanceId: id })).toMatchObject({ ok: false });
    expect(refused({ type: 'SPLIT_STACK', itemInstanceId: id, count: -1 })).toMatchObject({
      reason: 'INVALID_INTENT',
    });
    expect(
      refused({ type: 'SPLIT_STACK', itemInstanceId: id, count: 1, toSlot: 'a' }),
    ).toMatchObject({ reason: 'INVALID_INTENT' });
    expect(refused({ type: 'DROP_ITEM', itemInstanceId: id, count: 1e20 })).toMatchObject({
      reason: 'INVALID_INTENT',
    });
    expect(refused({ type: 'USE_ITEM' })).toMatchObject({ reason: 'INVALID_INTENT' });
    expect(act({ type: 'MOVE_ITEM', itemInstanceId: id, toSlot: 9 })).toMatchObject({
      reason: 'INVALID_SLOT',
    });
    expect(act({ type: 'DROP_ITEM', itemInstanceId: id, count: 6 })).toMatchObject({
      reason: 'INVALID_COUNT',
    });
    expect(act({ type: 'DROP_ITEM', itemInstanceId: 4242, count: 1 })).toMatchObject({
      reason: 'NO_SUCH_ITEM',
    });
    expect(inv()).toEqual(before);
    expect(sim.events.drain()).toEqual([]);
  });

  it('only acts for connected players, and leaves other intents to other handlers', () => {
    const { sim, idAt } = setup();
    sim.giveItem('p1', 'item.wood', 1);
    const move: Intent = { type: 'MOVE_ITEM', itemInstanceId: idAt(0), toSlot: 1 };
    expect(sim.handleIntent('ghost', move)).toEqual({ ok: false, reason: 'NOT_IN_GAME' });
    sim.setPlayerConnected('p1', false);
    expect(sim.handleIntent('p1', move)).toEqual({ ok: false, reason: 'NOT_IN_GAME' });
    expect(sim.handleIntent('p1', { type: 'CHAT', text: 'hi' })).toBeNull();
    expect(sim.handleIntent('p1', { type: 'SET_READY', ready: true })).toBeNull();
  });

  it('never resolves prototype keys as intent handlers', () => {
    const { act } = setup();
    for (const type of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
      expect(act({ type } as unknown as Intent)).toBeNull();
    }
    expect(act({ type: 7 } as unknown as Intent)).toBeNull();
  });

  it('addresses inventory events to the owning player only; effects stay public', () => {
    const { sim, idAt, act } = setup();
    sim.giveItem('p1', 'item.stone', 2);
    act({ type: 'DROP_ITEM', itemInstanceId: idAt(0), count: 1 });
    const events = sim.events.drain();
    for (const e of ofType(events, 'INVENTORY_CHANGED')) expect(e.audience).toBe('p1');
    expect(ofType(events, 'ITEM_DROPPED')[0]?.audience).toBeUndefined();
  });

  it('builds a SYNC event with the full inventory, without emitting it', () => {
    const { sim, eid, inv } = setup();
    sim.giveItem('p1', 'item.wood', 3);
    sim.events.drain();
    expect(sim.inventorySync('p1')).toEqual({
      type: 'INVENTORY_CHANGED',
      tick: sim.tick,
      audience: 'p1',
      entityId: eid,
      reason: 'SYNC',
      inventory: inv(),
    });
    expect(sim.events.drain()).toEqual([]);
    expect(sim.inventorySync('ghost')).toBeUndefined();
  });

  it('keeps inventories separate per player and frees them on removal', () => {
    const { sim } = setup();
    sim.addPlayer('p2', { displayName: 'P2' });
    sim.giveItem('p1', 'item.wood', 1);
    sim.giveItem('p2', 'item.stone', 1);
    const p1Stack = sim.getInventory('p1')!.slots[0]!.instanceId;
    // p2 cannot touch p1's stack, even knowing its id.
    expect(
      sim.handleIntent('p2', { type: 'DROP_ITEM', itemInstanceId: p1Stack, count: 1 }),
    ).toEqual({ ok: false, reason: 'NO_SUCH_ITEM' });
    expect(sim.getInventory('p1')!.slots[0]?.itemId).toBe('item.wood');
    sim.removePlayer('p2');
    expect(sim.getInventory('p2')).toBeUndefined();
  });

  it('allocates the same instance ids for the same sequence of actions', () => {
    const run = () => {
      const { sim, idAt, act } = setup();
      sim.giveItem('p1', 'item.wood', 30);
      act({ type: 'SPLIT_STACK', itemInstanceId: idAt(0), count: 5 });
      return sim.getInventory('p1');
    };
    expect(run()).toEqual(run());
  });
});
