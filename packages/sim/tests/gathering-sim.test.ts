import { ResourceNodeType, loadGameContent, type ContentRegistry } from '@fch/content';
import { INPUT_BUTTON, type InputCommand, type Intent, type SimEvent } from '@fch/protocol';
import { createRng } from '@fch/shared';
import type { ResourceNodeSite } from '@fch/worldgen';
import { describe, expect, it } from 'vitest';
import { rollYield } from '../src/gathering/resource-nodes';
import { createSim } from '../src/sim';

/** Game content plus a few quick nodes, so tests channel for ticks rather than seconds. */
function testContent(): ContentRegistry {
  const zones = [{ zone: 'zone.campground-edge', weight: 1 }];
  return loadGameContent()
    .register([
      ResourceNodeType.define({
        id: 'resource-node.test-pile',
        name: 'Test Pile',
        form: 'WOOD_PILE',
        size: [1.4, 1.4],
        color: '#5a4330',
        gatherSeconds: 0.5,
        uses: 2,
        yields: [{ item: 'item.wood', count: [2, 2] }],
        richness: 0,
        respawn: { seconds: 1 },
        zones,
      }),
      ResourceNodeType.define({
        id: 'resource-node.test-log',
        name: 'Test Log',
        verb: 'Chop',
        form: 'LOG',
        size: [1.4, 1.4],
        color: '#3b2e24',
        gatherSeconds: 1,
        uses: 1,
        yields: [{ item: 'item.wood', count: [3, 3] }],
        richness: 0,
        tool: { kind: 'CHOPPING', required: true, speed: 2 },
        zones,
      }),
      ResourceNodeType.define({
        id: 'resource-node.test-reeds',
        name: 'Test Reeds',
        form: 'FIBER_PATCH',
        size: [1.4, 1.4],
        color: '#7a6a45',
        gatherSeconds: 0.5,
        uses: 3,
        yields: [{ item: 'item.fiber', count: [1, 1] }],
        richness: 0,
        tool: { kind: 'CHOPPING', speed: 2 },
        zones,
      }),
    ])
    .assertValid();
}
const CONTENT = testContent();

/** The first player spawns at (2, y, 0) looking down −Z; nodes sit 2 m in front of them. */
const node = (id: number, kind: string, x = 2, z = -2, ring = 1): ResourceNodeSite => ({
  id,
  node: `resource-node.${kind}`,
  ring,
  x,
  y: 0,
  z,
  yaw: 0,
  size: 1.4,
});

function setup(nodes: ResourceNodeSite[] = [node(0, 'test-pile')], slots = 20) {
  const sim = createSim({
    seed: 'gather',
    mode: 'SINGLE_PLAYER',
    content: CONTENT,
    resourceNodes: nodes,
    config: { inventory: { playerSlots: slots } },
  });
  const eid = sim.addPlayer('p1', { displayName: 'P1' });
  sim.events.drain();
  const act = (intent: Intent, who = 'p1') => sim.handleIntent(who, intent);
  const gather = (id = 0, who = 'p1') =>
    act({ type: 'BEGIN_INTERACTION', target: { kind: 'RESOURCE_NODE', id } }, who);
  const ticks = (n: number) => {
    for (let i = 0; i < n; i++) sim.tickOnce();
  };
  const count = (itemId: string, who = 'p1') =>
    sim.getInventory(who)!.slots.reduce((sum, s) => sum + (s?.itemId === itemId ? s.count : 0), 0);
  return { sim, eid, act, gather, ticks, count };
}

const ofType = <K extends SimEvent['type']>(events: readonly SimEvent[], type: K) =>
  events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);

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

describe('gathering resource nodes', () => {
  it('channels for the gather time, then puts the yield in the inventory', () => {
    const { sim, eid, gather, ticks, count } = setup();
    expect(gather()).toEqual({ ok: true });
    const [started] = ofType(sim.events.drain(), 'INTERACTION_STARTED');
    expect(started).toMatchObject({
      entityId: eid,
      target: { kind: 'RESOURCE_NODE', id: 0 },
      durationMs: 500,
    });
    ticks(9);
    expect(count('item.wood')).toBe(0);
    expect(sim.getInteraction('p1')).toBeDefined();
    ticks(1);
    expect(count('item.wood')).toBe(2);
    expect(sim.getInteraction('p1')).toBeUndefined();
    const events = sim.events.drain();
    expect(events.map((e) => e.type)).toEqual([
      'INVENTORY_CHANGED',
      'RESOURCES_GATHERED',
      'INTERACTION_ENDED',
    ]);
    expect(ofType(events, 'RESOURCES_GATHERED')[0]).toMatchObject({
      audience: 'p1',
      nodeId: 0,
      items: [{ itemId: 'item.wood', count: 2 }],
      dropped: [],
    });
    expect(ofType(events, 'INTERACTION_ENDED')[0]).toMatchObject({ outcome: 'COMPLETED' });
    expect(sim.getResourceNode(0)).toMatchObject({ remaining: 1, respawnTick: null });
  });

  it('refuses targets out of reach, unknown or malformed', () => {
    const far = node(1, 'test-pile', 2, -6);
    const { gather, act, sim } = setup([node(0, 'test-pile'), far]);
    expect(gather(1)).toEqual({ ok: false, reason: 'OUT_OF_RANGE' });
    expect(gather(9)).toEqual({ ok: false, reason: 'NO_TARGET' });
    expect(gather(-1)).toEqual({ ok: false, reason: 'INVALID_INTENT' });
    const bad = { type: 'BEGIN_INTERACTION', target: { kind: 'NOPE', id: 0 } } as unknown as Intent;
    expect(act(bad)).toEqual({ ok: false, reason: 'INVALID_INTENT' });
    expect(act({ type: 'BEGIN_INTERACTION' } as unknown as Intent)).toMatchObject({ ok: false });
    expect(sim.events.drain()).toEqual([]);
  });

  it('works a node in reach facing any way: the body turns to it, the look stays (#397)', () => {
    // Reeds behind the player, within reach (the owner's fiber step: Use gave nothing at them).
    const behind = node(1, 'test-pile', 2, 2);
    const { gather, sim, ticks, count } = setup([node(0, 'test-pile'), behind]);
    sim.applyInput('p1', input({ yaw: 0 }));
    sim.tickOnce();
    expect(sim.getPlayerMotion('p1')!.yaw).toBeCloseTo(0);
    expect(gather(1)).toEqual({ ok: true });
    // Forward is (−sin yaw, −cos yaw): facing +Z is yaw π.
    expect(Math.abs(sim.getPlayerMotion('p1')!.yaw)).toBeCloseTo(Math.PI);
    ticks(10);
    expect(count('item.wood')).toBe(2);
    // Standing still keeps the body turned; the camera's look was never touched.
    expect(Math.abs(sim.getPlayerMotion('p1')!.yaw)).toBeCloseTo(Math.PI);
  });

  it('depletes after its uses, refuses while spent, and grows back', () => {
    const { sim, gather, ticks, count } = setup();
    for (let i = 0; i < 2; i++) {
      expect(gather()).toEqual({ ok: true });
      ticks(10);
    }
    expect(count('item.wood')).toBe(4);
    const spent = ofType(sim.events.drain(), 'RESOURCE_NODES_CHANGED');
    expect(spent).toEqual([expect.objectContaining({ depleted: [0], respawned: [] })]);
    expect(sim.resourceNodeSync()).toMatchObject({ depleted: [0], respawned: [], full: true });
    expect(gather()).toEqual({ ok: false, reason: 'DEPLETED' });
    expect(sim.getResourceNode(0)?.respawnTick).toBe(sim.tick + 20);
    ticks(20);
    const back = ofType(sim.events.drain(), 'RESOURCE_NODES_CHANGED');
    expect(back).toEqual([expect.objectContaining({ depleted: [], respawned: [0] })]);
    expect(sim.getResourceNode(0)?.remaining).toBe(2);
    expect(sim.resourceNodeSync()).toMatchObject({ depleted: [] });
    expect(gather()).toEqual({ ok: true });
  });

  it('interrupts the channel when the player moves, attacks or disconnects', () => {
    const { sim, gather, ticks, count } = setup();
    const endedWith = () => ofType(sim.events.drain(), 'INTERACTION_ENDED').map((e) => e.reason);

    gather();
    ticks(3);
    sim.applyInput('p1', input({ moveY: 1 }));
    ticks(1);
    expect(endedWith()).toEqual(['MOVED']);

    sim.applyInput('p1', input({}));
    ticks(1);
    gather();
    sim.applyInput('p1', input({ buttons: INPUT_BUTTON.ATTACK_LIGHT }));
    ticks(1);
    expect(endedWith()).toEqual(['OCCUPIED']);

    sim.applyInput('p1', input({}));
    ticks(30); // let the attack finish
    sim.events.drain();
    expect(gather()).toEqual({ ok: true });
    sim.setPlayerConnected('p1', false);
    ticks(1);
    expect(endedWith()).toEqual(['DISCONNECTED']);
    ticks(20);
    expect(count('item.wood')).toBe(0);
  });

  it('cancels by intent, and starting another target cancels the first', () => {
    const second = node(1, 'test-reeds', 2.5, -2);
    const { sim, act, gather, ticks, count } = setup([node(0, 'test-pile'), second]);
    gather(0);
    expect(gather(0)).toEqual({ ok: false, reason: 'BUSY' });
    expect(act({ type: 'CANCEL_INTERACTION' })).toEqual({ ok: true });
    expect(act({ type: 'CANCEL_INTERACTION' })).toEqual({ ok: true }); // nothing to cancel
    gather(0);
    ticks(5);
    expect(gather(1)).toEqual({ ok: true });
    const ended = ofType(sim.events.drain(), 'INTERACTION_ENDED');
    expect(ended.map((e) => [e.target.id, e.outcome])).toEqual([
      [0, 'CANCELLED'],
      [0, 'CANCELLED'],
    ]);
    ticks(10);
    expect(count('item.wood')).toBe(0);
    expect(count('item.fiber')).toBe(1);
  });

  it('needs a held tool where the node says so, and gathers faster with one', () => {
    const reeds = node(1, 'test-reeds', 2.5, -2);
    const { sim, act, gather, ticks, count } = setup([node(0, 'test-log'), reeds]);
    expect(gather(0)).toEqual({ ok: false, reason: 'TOOL_REQUIRED' });
    sim.giveItem('p1', 'item.splitting-maul', 1);
    const maul = sim.getInventory('p1')!.slots[0]!.instanceId;
    expect(act({ type: 'EQUIP', itemInstanceId: maul, slot: 'MAIN_HAND' })).toEqual({ ok: true });
    sim.events.drain();
    expect(gather(0)).toEqual({ ok: true });
    // 1 s at speed 2: half a second.
    expect(ofType(sim.events.drain(), 'INTERACTION_STARTED')[0]?.durationMs).toBe(500);
    ticks(10);
    expect(count('item.wood')).toBe(3);
    expect(gather(1)).toEqual({ ok: true });
    expect(ofType(sim.events.drain(), 'INTERACTION_STARTED')[0]?.durationMs).toBe(250);
  });

  it('interrupts the other gatherer when a node runs out under them', () => {
    const { sim, gather, ticks, count } = setup([node(0, 'test-log')]);
    for (const who of ['p1', 'p2']) {
      if (who !== 'p1') sim.addPlayer(who, { displayName: who });
      sim.giveItem(who, 'item.splitting-maul', 1);
      const maul = sim.getInventory(who)!.slots[0]!.instanceId;
      sim.handleIntent(who, { type: 'EQUIP', itemInstanceId: maul, slot: 'MAIN_HAND' });
    }
    // The second player spawns elsewhere on the ring: put them next to the log, facing it.
    sim.setPlayerMotion('p2', { ...sim.getPlayerMotion('p1')!, x: 2.4, z: -0.5 });
    expect(gather(0, 'p1')).toEqual({ ok: true });
    ticks(2);
    expect(gather(0, 'p2')).toEqual({ ok: true });
    sim.events.drain();
    ticks(10);
    expect(count('item.wood', 'p1')).toBe(3);
    const ended = ofType(sim.events.drain(), 'INTERACTION_ENDED');
    expect(ended.map((e) => [e.entityId, e.outcome, e.reason])).toEqual([
      [sim.playerEntity('p1'), 'COMPLETED', undefined],
      [sim.playerEntity('p2'), 'INTERRUPTED', 'DEPLETED'],
    ]);
    expect(count('item.wood', 'p2')).toBe(0);
  });

  it('drops what does not fit on the ground, where it can be picked up again', () => {
    const { sim, eid, act, gather, ticks, count } = setup([node(0, 'test-pile')], 1);
    sim.giveItem('p1', 'item.wood', 19); // one wood fits on the stack of 20
    sim.events.drain();
    gather();
    ticks(10);
    const events = sim.events.drain();
    const [gathered] = ofType(events, 'RESOURCES_GATHERED');
    expect(gathered).toMatchObject({
      items: [{ itemId: 'item.wood', count: 1 }],
      dropped: [{ itemId: 'item.wood', count: 1 }],
    });
    const [drop] = ofType(events, 'ITEM_DROPPED');
    expect(drop).toMatchObject({ entityId: eid, itemId: 'item.wood', count: 1 });
    const world = drop!.worldItemId;
    expect(sim.snapshot().entities[world]).toMatchObject({
      kind: 'ITEM',
      item: { itemId: 'item.wood', count: 1 },
    });
    const pickUp = () =>
      act({ type: 'BEGIN_INTERACTION', target: { kind: 'WORLD_ITEM', id: world } });
    // Full: nothing to pick up into.
    expect(pickUp()).toEqual({ ok: false, reason: 'INVENTORY_FULL' });
    const stack = sim.getInventory('p1')!.slots[0]!.instanceId;
    act({ type: 'DROP_ITEM', itemInstanceId: stack, count: 5 });
    expect(pickUp()).toEqual({ ok: true });
    ticks(8);
    expect(ofType(sim.events.drain(), 'ITEM_PICKED_UP')[0]).toMatchObject({
      worldItemId: world,
      count: 1,
    });
    expect(count('item.wood')).toBe(16);
    expect(sim.snapshot().entities[world]).toBeUndefined();
    expect(pickUp()).toEqual({ ok: false, reason: 'NO_TARGET' });
  });
});

describe('resource node yields', () => {
  const def = CONTENT.require(ResourceNodeType, 'resource-node.rusted-scrap');

  it('are richer further out, and open rarer lines deeper in', () => {
    const average = (ring: number) => {
      const rng = createRng('yield');
      let total = 0;
      let batteries = 0;
      for (let i = 0; i < 400; i++) {
        for (const { itemId, count } of rollYield(def, ring, rng)) {
          total += count;
          if (itemId === 'item.flashlight-battery') batteries += count;
        }
      }
      return { total: total / 400, batteries };
    };
    const [r1, r3, r5] = [average(1), average(3), average(5)];
    expect(r3.total).toBeGreaterThan(r1.total * 1.3);
    expect(r5.total).toBeGreaterThan(r3.total * 1.2);
    expect(r1.batteries).toBe(0);
    expect(r3.batteries).toBeGreaterThan(0);
  });

  it('are seeded: the same stream gives the same rolls', () => {
    const a = createRng('same');
    const b = createRng('same');
    for (let i = 0; i < 20; i++) expect(rollYield(def, 4, a)).toEqual(rollYield(def, 4, b));
  });
});
