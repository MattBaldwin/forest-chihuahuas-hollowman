import type { Intent, SimEvent } from '@fch/protocol';
import { eventsFor } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { DEFAULT_STAT_RULES } from '../src/equipment/stats';
import { createSim } from '../src/sim';

function setup(slots = 4) {
  const sim = createSim({
    seed: 'equip',
    mode: 'MULTIPLAYER',
    config: { inventory: { playerSlots: slots } },
  });
  const eid = sim.addPlayer('p1', { displayName: 'P1' });
  sim.addPlayer('p2', { displayName: 'P2' });
  sim.events.drain();
  const inv = () => sim.getInventory('p1')!;
  const idOf = (itemId: string) => inv().slots.find((s) => s?.itemId === itemId)!.instanceId;
  const act = (intent: Intent) => sim.handleIntent('p1', intent);
  const equip = (itemId: string, slot: string) =>
    act({ type: 'EQUIP', itemInstanceId: idOf(itemId), slot });
  return { sim, eid, inv, idOf, act, equip };
}

const ofType = <K extends SimEvent['type']>(events: SimEvent[], type: K) =>
  events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);

describe('equipment in the sim', () => {
  it('gives every player empty equipment and base stats, without an event', () => {
    const { sim } = setup();
    expect(Object.values(sim.getEquipment('p1')!)).toEqual(Array(8).fill(null));
    expect(sim.getStats('p1')).toMatchObject({ ARMOR: 0, DAMAGE: DEFAULT_STAT_RULES.DAMAGE.base });
    expect(sim.getEquipment('ghost')).toBeUndefined();
    expect(sim.getStats('ghost')).toBeUndefined();
  });

  it('follows the movement config for the STAMINA_MAX base', () => {
    const sim = createSim({
      seed: 's',
      mode: 'SINGLE_PLAYER',
      config: { movement: { staminaMax: 80 } },
    });
    sim.addPlayer('a', { displayName: 'A' });
    expect(sim.getStats('a')?.STAMINA_MAX).toBe(80);
  });

  it('equips by intent, recomputes stats from content, and tells only the owner', () => {
    const { sim, eid, equip, inv } = setup();
    sim.giveItem('p1', 'item.camp-jacket', 1);
    sim.giveItem('p1', 'item.hiking-boots', 1);
    sim.events.drain();
    expect(equip('item.camp-jacket', 'BODY')).toEqual({ ok: true });
    expect(equip('item.hiking-boots', 'FEET')).toEqual({ ok: true });
    expect(sim.getStats('p1')).toMatchObject({ ARMOR: 3 });
    expect(sim.getStats('p1')!.MOVE_SPEED).toBeCloseTo(1.05);

    const events = sim.events.drain();
    expect(ofType(events, 'INVENTORY_CHANGED').map((e) => e.reason)).toEqual([
      'EQUIPPED',
      'EQUIPPED',
    ]);
    const changes = ofType(events, 'EQUIPMENT_CHANGED');
    expect(changes).toHaveLength(2);
    expect(changes[1]).toMatchObject({
      audience: 'p1',
      entityId: eid,
      reason: 'EQUIPPED',
      equipment: sim.getEquipment('p1'),
      stats: sim.getStats('p1'),
    });
    expect(eventsFor(events, 'p2')).toEqual([]);
    expect(inv().slots).toEqual([null, null, null, null]);
  });

  it('unequips by intent and restores the stats', () => {
    const { sim, act, equip } = setup();
    sim.giveItem('p1', 'item.camp-jacket', 1);
    equip('item.camp-jacket', 'BODY');
    sim.events.drain();
    expect(act({ type: 'UNEQUIP', slot: 'BODY' })).toEqual({ ok: true });
    expect(sim.getStats('p1')!.ARMOR).toBe(0);
    expect(sim.getEquipment('p1')!.BODY).toBeNull();
    const events = sim.events.drain();
    expect(ofType(events, 'EQUIPMENT_CHANGED').map((e) => e.reason)).toEqual(['UNEQUIPPED']);
    expect(ofType(events, 'INVENTORY_CHANGED').map((e) => e.reason)).toEqual(['UNEQUIPPED']);
    expect(act({ type: 'UNEQUIP', slot: 'BODY' })).toEqual({ ok: false, reason: 'SLOT_EMPTY' });
  });

  it('holds a two-handed item in both hands and takes it off for an off-hand item', () => {
    const { sim, equip, inv } = setup();
    sim.giveItem('p1', 'item.stick', 1);
    sim.giveItem('p1', 'item.torch', 1);
    sim.giveItem('p1', 'item.splitting-maul', 1);
    expect(equip('item.stick', 'MAIN_HAND')).toEqual({ ok: true });
    expect(equip('item.torch', 'OFF_HAND')).toEqual({ ok: true });
    expect(sim.getStats('p1')).toMatchObject({ DAMAGE: 5, LIGHT_RADIUS: 8 });
    expect(equip('item.splitting-maul', 'MAIN_HAND')).toEqual({ ok: true });
    expect(sim.getEquipment('p1')).toMatchObject({ OFF_HAND: null });
    expect(sim.getStats('p1')).toMatchObject({ DAMAGE: 14, LIGHT_RADIUS: 0 });
    expect(sim.getStats('p1')!.MOVE_SPEED).toBeCloseTo(0.95);
    expect(equip('item.torch', 'OFF_HAND')).toEqual({ ok: true });
    expect(sim.getEquipment('p1')!.MAIN_HAND).toBeNull();
    expect(
      inv()
        .slots.map((s) => s?.itemId)
        .filter(Boolean)
        .sort(),
    ).toEqual(['item.splitting-maul', 'item.stick']);
  });

  it('refuses invalid equip intents with a reason and changes nothing', () => {
    const { sim, act, idOf } = setup(1);
    sim.giveItem('p1', 'item.camp-jacket', 1);
    sim.events.drain();
    const jacket = idOf('item.camp-jacket');
    const cases: [unknown, string][] = [
      [{ type: 'EQUIP', itemInstanceId: jacket, slot: 'HEAD' }, 'WRONG_SLOT'],
      [{ type: 'EQUIP', itemInstanceId: jacket, slot: 'TRINKET' }, 'INVALID_SLOT'],
      [{ type: 'EQUIP', itemInstanceId: jacket, slot: 'COLLAR' }, 'INVALID_SLOT'],
      [{ type: 'EQUIP', itemInstanceId: jacket, slot: '__proto__' }, 'INVALID_SLOT'],
      [{ type: 'EQUIP', itemInstanceId: jacket, slot: 'toString' }, 'INVALID_SLOT'],
      [{ type: 'EQUIP', itemInstanceId: jacket, slot: 'constructor' }, 'INVALID_SLOT'],
      [{ type: 'EQUIP', itemInstanceId: jacket, slot: 7 }, 'INVALID_SLOT'],
      [{ type: 'EQUIP', itemInstanceId: jacket }, 'INVALID_SLOT'],
      [{ type: 'EQUIP', itemInstanceId: 'x', slot: 'BODY' }, 'INVALID_INTENT'],
      [{ type: 'EQUIP', itemInstanceId: -1, slot: 'BODY' }, 'INVALID_INTENT'],
      [{ type: 'EQUIP', itemInstanceId: 1.5, slot: 'BODY' }, 'INVALID_INTENT'],
      [{ type: 'EQUIP', itemInstanceId: 424242, slot: 'BODY' }, 'NO_SUCH_ITEM'],
      [{ type: 'UNEQUIP', slot: '__proto__' }, 'INVALID_SLOT'],
      [{ type: 'UNEQUIP', slot: 'hasOwnProperty' }, 'INVALID_SLOT'],
      [{ type: 'UNEQUIP' }, 'INVALID_SLOT'],
      [{ type: 'UNEQUIP', slot: 'HEAD' }, 'SLOT_EMPTY'],
    ];
    for (const [intent, reason] of cases) {
      expect(act(intent as Intent), JSON.stringify(intent)).toEqual({ ok: false, reason });
    }
    expect(sim.events.drain()).toEqual([]);
    expect(sim.getEquipment('p1')!.BODY).toBeNull();
  });

  it("cannot equip another player's item", () => {
    const { sim, act } = setup();
    sim.giveItem('p2', 'item.camp-jacket', 1);
    const theirs = sim.getInventory('p2')!.slots[0]!.instanceId;
    expect(act({ type: 'EQUIP', itemInstanceId: theirs, slot: 'BODY' })).toEqual({
      ok: false,
      reason: 'NO_SUCH_ITEM',
    });
    expect(sim.getEquipment('p2')!.BODY).toBeNull();
  });

  it('refuses non-gear and resources with NOT_EQUIPPABLE', () => {
    const { sim, equip } = setup();
    sim.giveItem('p1', 'item.wood', 3);
    expect(equip('item.wood', 'MAIN_HAND')).toEqual({ ok: false, reason: 'NOT_EQUIPPABLE' });
  });

  it('refuses a swap when the inventory is full and nothing changes', () => {
    const { sim, equip, inv } = setup(2);
    sim.giveItem('p1', 'item.splitting-maul', 1);
    equip('item.splitting-maul', 'MAIN_HAND');
    sim.giveItem('p1', 'item.stick', 3);
    sim.giveItem('p1', 'item.wood', 20);
    sim.events.drain();
    const before = { inv: inv(), eq: sim.getEquipment('p1'), stats: sim.getStats('p1') };
    expect(equip('item.stick', 'MAIN_HAND')).toEqual({ ok: false, reason: 'INVENTORY_FULL' });
    expect({ inv: inv(), eq: sim.getEquipment('p1'), stats: sim.getStats('p1') }).toEqual(before);
    expect(sim.events.drain()).toEqual([]);
  });

  it('refuses intents from a disconnected player', () => {
    const { sim, act } = setup();
    sim.setPlayerConnected('p1', false);
    expect(act({ type: 'UNEQUIP', slot: 'BODY' })).toEqual({ ok: false, reason: 'NOT_IN_GAME' });
  });

  it('shows only the visible slots in the snapshot, and nothing when none are filled', () => {
    const { sim, eid, equip } = setup();
    const player = () => sim.snapshot().entities[eid]!.player!;
    expect(player().equipment).toBeUndefined();
    expect('equipment' in player()).toBe(false);
    sim.giveItem('p1', 'item.torch', 1);
    sim.giveItem('p1', 'item.lucky-acorn', 1);
    sim.giveItem('p1', 'item.work-gloves', 1);
    equip('item.torch', 'OFF_HAND');
    equip('item.lucky-acorn', 'TRINKET_1');
    equip('item.work-gloves', 'HANDS');
    expect(player().equipment).toEqual({ HANDS: 'item.work-gloves', OFF_HAND: 'item.torch' });
    // Stats stay private.
    expect(JSON.stringify(sim.snapshot())).not.toContain('STAMINA_MAX');
  });

  it('syncs the full equipment and stats to the owner on reconnect', () => {
    const { sim, eid, equip } = setup();
    sim.giveItem('p1', 'item.lucky-acorn', 1);
    equip('item.lucky-acorn', 'TRINKET_2');
    sim.setPlayerConnected('p1', false);
    sim.setPlayerConnected('p1', true);
    sim.events.drain();
    const sync = sim.equipmentSync('p1');
    expect(sync).toEqual({
      type: 'EQUIPMENT_CHANGED',
      tick: sim.tick,
      audience: 'p1',
      entityId: eid,
      reason: 'SYNC',
      equipment: sim.getEquipment('p1'),
      stats: sim.getStats('p1'),
    });
    expect(sim.getStats('p1')!.STAMINA_MAX).toBe(110);
    expect(sim.events.drain()).toEqual([]); // not emitted
    expect(sim.equipmentSync('ghost')).toBeUndefined();
  });

  it('hands out copies, so callers cannot change equipment or stats', () => {
    const { sim, equip } = setup();
    sim.giveItem('p1', 'item.camp-jacket', 1);
    equip('item.camp-jacket', 'BODY');
    sim.getEquipment('p1')!.BODY = null;
    sim.getStats('p1')!.ARMOR = 99;
    expect(sim.getEquipment('p1')!.BODY).not.toBeNull();
    expect(sim.getStats('p1')!.ARMOR).toBe(2);
  });

  it('frees equipment with the player', () => {
    const { sim, eid } = setup();
    sim.removePlayer('p1');
    expect(sim.getEquipment('p1')).toBeUndefined();
    expect(sim.snapshot().entities[eid]).toBeUndefined();
  });
});
