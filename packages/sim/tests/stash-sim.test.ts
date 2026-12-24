import type { Intent, SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { DEFAULT_STASH } from '../src/stash/config';
import { createSim } from '../src/sim';

/** Player p1 spawns at (2, 0); the stash stands 0.9 m in front of them, p2 1.7 m from its edge. */
const NEAR = { x: 2, z: -0.9 };

function setup(
  opts: { slots?: number; near?: boolean; mode?: 'SINGLE_PLAYER' | 'MULTIPLAYER' } = {},
) {
  const sim = createSim({
    seed: 'stash',
    mode: opts.mode ?? 'MULTIPLAYER',
    config: {
      inventory: { playerSlots: 4 },
      stash: { slots: opts.slots ?? 3, ...(opts.near === false ? {} : NEAR) },
    },
  });
  sim.addPlayer('p1', { displayName: 'P1' });
  sim.events.drain();
  const act = (intent: Intent, who = 'p1') => sim.handleIntent(who, intent);
  const pack = (who = 'p1') => sim.getInventory(who)!;
  const idAt = (slot: number, who = 'p1') => pack(who).slots[slot]!.instanceId;
  const stashIdAt = (slot: number) => sim.stash.get().slots[slot]!.instanceId;
  const ticks = (n: number) => {
    for (let i = 0; i < n; i++) sim.tickOnce();
  };
  return { sim, act, pack, idAt, stashIdAt, ticks };
}

const ofType = <K extends SimEvent['type']>(events: readonly SimEvent[], type: K) =>
  events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);
const counts = (inv: { slots: ({ itemId: string; count: number } | null)[] }) =>
  inv.slots.map((s) => (s ? `${s.itemId.slice(5)}:${s.count}` : '-'));

describe('the shared camp stash', () => {
  it('stands at camp with the configured capacity, empty, and is not a snapshot entity', () => {
    const sim = createSim({ seed: 's', mode: 'SINGLE_PLAYER' });
    expect(sim.stash.get()).toEqual({
      capacity: DEFAULT_STASH.slots,
      slots: Array<null>(DEFAULT_STASH.slots).fill(null),
    });
    expect(sim.stash.position).toMatchObject({ x: DEFAULT_STASH.x, z: DEFAULT_STASH.z });
    expect(Math.hypot(DEFAULT_STASH.x, DEFAULT_STASH.z)).toBeGreaterThan(3); // clear of spawns
    expect(sim.snapshot().entities[sim.stash.id]).toBeUndefined();
    expect(sim.stashSync()).toMatchObject({
      type: 'STASH_CHANGED',
      reason: 'SYNC',
      entityId: sim.stash.id,
      position: sim.stash.position,
    });
    expect(sim.stashSync()).not.toHaveProperty('audience');
  });

  it('opens with a short channel and tells only the player who opened it', () => {
    const { sim, act, ticks } = setup();
    const target = { kind: 'STASH', id: sim.stash.id } as const;
    expect(act({ type: 'BEGIN_INTERACTION', target })).toEqual({ ok: true });
    ticks(Math.ceil(DEFAULT_STASH.openSeconds * 20) + 1);
    const [opened] = ofType(sim.events.drain(), 'STASH_OPENED');
    expect(opened).toMatchObject({ audience: 'p1', stashId: sim.stash.id });
    expect(act({ type: 'BEGIN_INTERACTION', target: { kind: 'STASH', id: 9999 } })).toEqual({
      ok: false,
      reason: 'NO_TARGET',
    });
  });

  it('deposits and withdraws, announcing the pack privately and the stash to everyone', () => {
    const { sim, act, pack, idAt, stashIdAt } = setup();
    sim.giveItem('p1', 'item.wood', 12);
    sim.events.drain();
    expect(act({ type: 'STASH_DEPOSIT', itemInstanceId: idAt(0), count: 5 })).toEqual({ ok: true });
    let events = sim.events.drain();
    expect(ofType(events, 'INVENTORY_CHANGED')[0]).toMatchObject({
      audience: 'p1',
      reason: 'DEPOSITED',
    });
    const [changed] = ofType(events, 'STASH_CHANGED');
    expect(changed).toMatchObject({ reason: 'DEPOSITED', by: sim.playerEntity('p1') });
    expect(changed).not.toHaveProperty('audience');
    expect(counts(changed!.inventory)).toEqual(['wood:5', '-', '-']);
    expect(counts(pack())).toEqual(['wood:7', '-', '-', '-']);

    expect(
      act({ type: 'STASH_WITHDRAW', itemInstanceId: stashIdAt(0), count: 2, toSlot: 3 }),
    ).toEqual({ ok: true });
    events = sim.events.drain();
    expect(ofType(events, 'INVENTORY_CHANGED')[0]?.reason).toBe('WITHDRAWN');
    expect(ofType(events, 'STASH_CHANGED')[0]?.reason).toBe('WITHDRAWN');
    expect(counts(pack())).toEqual(['wood:7', '-', '-', 'wood:2']);
    expect(sim.stash.count('item.wood')).toBe(3);
  });

  it('rearranges the stash by intent', () => {
    const { sim, act, idAt, stashIdAt } = setup();
    sim.giveItem('p1', 'item.wood', 3);
    act({ type: 'STASH_DEPOSIT', itemInstanceId: idAt(0), count: 3 });
    sim.events.drain();
    expect(act({ type: 'STASH_MOVE', itemInstanceId: stashIdAt(0), toSlot: 2 })).toEqual({
      ok: true,
    });
    expect(counts(sim.stash.get())).toEqual(['-', '-', 'wood:3']);
    expect(ofType(sim.events.drain(), 'STASH_CHANGED')[0]?.reason).toBe('MOVED');
    expect(act({ type: 'STASH_MOVE', itemInstanceId: stashIdAt(2), toSlot: 3 })).toEqual({
      ok: false,
      reason: 'INVALID_SLOT',
    });
  });

  it('is all or nothing: a full stash or a full pack refuses and changes neither', () => {
    const { sim, act, pack, idAt, stashIdAt } = setup({ slots: 1 });
    sim.giveItem('p1', 'item.wood', 20);
    sim.giveItem('p1', 'item.stone', 2);
    act({ type: 'STASH_DEPOSIT', itemInstanceId: idAt(0), count: 20 });
    sim.events.drain();
    const before = [counts(pack()), counts(sim.stash.get())];
    expect(act({ type: 'STASH_DEPOSIT', itemInstanceId: idAt(1), count: 1 })).toEqual({
      ok: false,
      reason: 'STASH_FULL',
    });
    expect(sim.giveItem('p1', 'item.stone', 999)).toBeGreaterThan(0); // the pack is now full
    const packNow = counts(pack());
    expect(act({ type: 'STASH_WITHDRAW', itemInstanceId: stashIdAt(0), count: 1 })).toEqual({
      ok: false,
      reason: 'INVENTORY_FULL',
    });
    expect(counts(sim.stash.get())).toEqual(before[1]);
    expect(counts(pack())).toEqual(packNow);
  });

  it('is conflict-free: two players taking the same stack at once, the second is refused', () => {
    const { sim, act, idAt, stashIdAt, pack } = setup();
    sim.addPlayer('p2', { displayName: 'P2' });
    sim.giveItem('p1', 'item.wood', 6);
    act({ type: 'STASH_DEPOSIT', itemInstanceId: idAt(0), count: 6 });
    const shared = stashIdAt(0);
    sim.events.drain();
    expect(act({ type: 'STASH_WITHDRAW', itemInstanceId: shared, count: 6 }, 'p2')).toEqual({
      ok: true,
    });
    expect(act({ type: 'STASH_WITHDRAW', itemInstanceId: shared, count: 6 })).toEqual({
      ok: false,
      reason: 'NO_SUCH_ITEM',
    });
    expect(counts(pack('p2'))[0]).toBe('wood:6');
    expect(counts(pack('p1'))).toEqual(['-', '-', '-', '-']);
    expect(sim.stash.count('item.wood')).toBe(0);
    // Units never appear or vanish: one STASH_CHANGED, one pack change, for p2 only.
    const events = sim.events.drain();
    expect(ofType(events, 'STASH_CHANGED')).toHaveLength(1);
    expect(ofType(events, 'INVENTORY_CHANGED').map((e) => e.audience)).toEqual(['p2']);
  });

  it('refuses players out of reach, malformed payloads and players not in the game', () => {
    const { sim, act, idAt } = setup({ near: false });
    sim.giveItem('p1', 'item.wood', 2);
    expect(act({ type: 'STASH_DEPOSIT', itemInstanceId: idAt(0), count: 1 })).toEqual({
      ok: false,
      reason: 'OUT_OF_REACH',
    });
    const bad = [
      { type: 'STASH_DEPOSIT', itemInstanceId: -1, count: 1 },
      { type: 'STASH_DEPOSIT', itemInstanceId: idAt(0), count: 0 },
      { type: 'STASH_WITHDRAW', itemInstanceId: 1, count: 1, toSlot: 'x' },
      { type: 'STASH_MOVE', itemInstanceId: 1 },
    ] as unknown as Intent[];
    for (const intent of bad) {
      expect(act(intent)).toEqual({ ok: false, reason: 'INVALID_INTENT' });
    }
    const ghost = sim.handleIntent('ghost', { type: 'STASH_MOVE', itemInstanceId: 1, toSlot: 0 });
    expect(ghost?.ok ?? false).toBe(false);
    expect(counts(sim.getInventory('p1')!)[0]).toBe('wood:2');
  });

  it('lets sim systems query and take from it (a thief), all or nothing', () => {
    const { sim, act, idAt } = setup();
    sim.giveItem('p1', 'item.marshmallow', 4);
    act({ type: 'STASH_DEPOSIT', itemInstanceId: idAt(0), count: 4 });
    sim.events.drain();
    expect(sim.stash.count('item.marshmallow')).toBe(4);
    expect(sim.stash.take('item.marshmallow', 5)).toBe(false);
    expect(sim.events.drain()).toEqual([]);
    expect(sim.stash.take('item.marshmallow', 3)).toBe(true);
    expect(sim.stash.count('item.marshmallow')).toBe(1);
    const [changed] = ofType(sim.events.drain(), 'STASH_CHANGED');
    expect(changed).toMatchObject({ reason: 'REMOVED' });
    expect(changed).not.toHaveProperty('by');
  });

  it('keeps its contents when the player who filled it leaves', () => {
    const { sim, act, idAt } = setup();
    sim.giveItem('p1', 'item.stone', 3);
    act({ type: 'STASH_DEPOSIT', itemInstanceId: idAt(0), count: 3 });
    sim.removePlayer('p1');
    expect(sim.stash.count('item.stone')).toBe(3);
  });

  it('works the same in single player', () => {
    const { sim, act, idAt } = setup({ mode: 'SINGLE_PLAYER' });
    sim.giveItem('p1', 'item.wood', 1);
    expect(act({ type: 'STASH_DEPOSIT', itemInstanceId: idAt(0), count: 1 })).toEqual({ ok: true });
    expect(sim.stash.count('item.wood')).toBe(1);
  });

  it('is deterministic: the same actions give the same instance ids and contents', () => {
    const run = () => {
      const { sim, act, idAt, stashIdAt } = setup();
      sim.giveItem('p1', 'item.wood', 9);
      act({ type: 'STASH_DEPOSIT', itemInstanceId: idAt(0), count: 4 });
      act({ type: 'STASH_WITHDRAW', itemInstanceId: stashIdAt(0), count: 1, toSlot: 2 });
      return [sim.stash.get(), sim.getInventory('p1')];
    };
    expect(run()).toEqual(run());
  });
});
