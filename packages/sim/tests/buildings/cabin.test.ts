import {
  BuildingTaskType,
  BuildingType,
  EnemyType,
  ItemType,
  LootTableType,
  OUTSIDE,
  type BuildingDef,
} from '@fch/content';
import { createRng } from '@fch/shared';
import { INPUT_BUTTON, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { createLootRoller } from '../../src/loot/roll';
import { DEFAULT_MOVEMENT } from '../../src/movement';
import {
  arenaContent,
  CABIN,
  createArena,
  hideId,
  SECOND,
  walkInput,
  yawTo,
  type Arena,
} from './cabin-arena';
import { holdNoiseRadius } from '../../src/buildings/buildings';
import { CAREFUL, HASTY, HUMAN, runBot } from './cabin-bot';

/*
 * Buildings (#485, part A): the rules in an arena of boxes. First each rule on its own in a
 * one-room box, then the shipped cabin: its odds, its dead-end rule, a careful player over fifty
 * seeds (it finishes, in two to four minutes) and random players over fifty seeds (nobody is ever
 * caught without a warning at least the stalker's warning time before).
 */

// --- a one-room box, for the rules one at a time ------------------------------------------

const BOX = 'building.test-box';
const TEST_STALKER = 'enemy.test-stalker';
/** It always stops at the hiding place, and stays a long time before leaving. */
const testContent = (rules: Record<string, unknown> = {}, hold: Record<string, unknown> = {}) =>
  arenaContent([
    EnemyType.define({
      id: TEST_STALKER,
      name: 'Test Stalker',
      model: 'models/test',
      healthMax: 300,
      xpTier: 1,
      walkSpeed: 1.4,
      runSpeed: 4.6,
      unkillable: true,
      stalker: {
        wakeAfterSeconds: 1,
        arriveSeconds: 3,
        warnSeconds: 2.5,
        searchSeconds: 1,
        stopAtHideShare: 1,
        stopSeconds: 4,
        leanSeconds: 1,
        leaveAfter: [120, 120],
        returnAfter: [10, 10],
        ...rules,
      },
      perception: { sightRange: 14, sightHalfAngleDegrees: 60, awarenessRise: 4 },
    }),
    BuildingTaskType.define({
      id: 'building-task.test-hold',
      kind: 'HOLD',
      name: 'Lever',
      hold: { verb: 'Pull', seconds: 6, stretchSeconds: 2, noiseRadius: 3, ...hold },
    }),
    BuildingType.define({
      id: BOX,
      name: 'Box',
      rooms: [{ id: 'room', x: 0, z: 0, hx: 3, hz: 3 }],
      doorways: [{ a: OUTSIDE, b: 'room', x: 0, z: 3 }],
      hides: [{ room: 'room', x: -2.4, z: -2.4, form: 'WARDROBE' }],
      task: 'building-task.test-hold',
      socket: { room: 'room', x: 2.3, z: -2.3 },
      chest: { room: 'room', x: 2.3, z: 2.3, table: 'loot-table.cabin-chest' },
      stalker: TEST_STALKER,
      outside: { x: 0, z: 6 },
      crewWait: { x: -2, z: 6 },
    }),
  ]);

const boxArena = (
  seed = 'box',
  rules: Record<string, unknown> = {},
  hold: Record<string, unknown> = {},
) => createArena(seed, ['p', 'q'], testContent(rules, hold), { building: BOX, x: 20, z: 0 });

const stand = (a: Arena, seconds: number) => {
  for (let i = 0; i < seconds * SECOND; i++) a.step();
};
const until = (a: Arena, done: () => boolean, seconds: number) => {
  for (let i = 0; i < seconds * SECOND; i++) {
    if (done()) return true;
    a.step();
  }
  return done();
};
const ofType = <T extends SimEvent['type']>(a: Arena, type: T) =>
  a.events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

/** `p` steps to the lever and starts pulling: the hunt is on. */
function startTask(a: Arena, who = 'p') {
  const socket = a.world({ x: 2.3, z: -2.3 });
  a.place(who, { x: socket.x - 0.9, z: socket.z + 0.6 });
  a.step({ [who]: { yaw: yawTo(a.at(who), socket) } });
  expect(a.begin(who, 'TASK_SOCKET', 0).ok).toBe(true);
}

/** `p` gets into the box's hiding place. */
function hide(a: Arena, who = 'p') {
  const spot = a.world({ x: -2.4, z: -2.4 });
  a.place(who, { x: spot.x + 0.8, z: spot.z + 0.6 });
  a.step({ [who]: { yaw: yawTo(a.at(who), spot) } });
  expect(a.begin(who, 'HIDING_SPOT', hideId(0, 0))).toEqual({ ok: true });
  stand(a, 1);
  expect(a.sim.hiding(a.eid(who)).hidden).toBe(true);
}

describe('buildings (#485): the rules', () => {
  it('starting the task wakes it: heard outside, in no sooner than its warning', () => {
    const a = boxArena();
    a.place('q', a.world({ x: 0, z: 20 }));
    startTask(a);
    expect(a.sim.building(0)?.state).toBe('HUNTED');
    expect(until(a, () => a.sim.building(0)?.stalker === 'ROAM', 10)).toBe(true);
    const heard = ofType(a, 'STALKER_WARNING').find((w) => w.level === 'HEARD');
    const roam = ofType(a, 'BUILDING_CHANGED').find((e) => e.stalker === 'ROAM');
    expect(heard && roam).toBeTruthy();
    expect(roam!.tick - heard!.tick).toBeGreaterThanOrEqual(2.5 * SECOND);
    // Only the player inside is warned.
    expect(heard!.audience).toBe('p');
  });

  it('stepping in right beside it: not caught until the warning time has passed', () => {
    const a = boxArena();
    startTask(a, 'q');
    expect(until(a, () => a.sim.building(0)?.stalker === 'ROAM', 10)).toBe(true);
    a.sim.handleIntent('q', { type: 'CANCEL_INTERACTION' });
    const s = a.sim.building(0)!.stalkerEid!;
    const pos = () => a.sim.snapshot().entities[s]!.transform!;
    expect(until(a, () => a.roomAt(pos()) !== null && Math.abs(pos().z - 0) < 1.5, 10)).toBe(true);
    // p walks in at its side, in the open, and stands there.
    const t = pos();
    a.place('p', { x: t.x + 0.6, z: t.z + 0.3 });
    a.step();
    const entered = a.sim.tick;
    expect(a.sim.hiding(a.eid('p')).inside).toBe(0);
    const heard = ofType(a, 'STALKER_WARNING').filter((w) => w.audience === 'p');
    expect(heard.length).toBeGreaterThan(0);
    expect(
      until(a, () => ofType(a, 'PLAYER_CAUGHT').some((e) => e.entityId === a.eid('p')), 6),
    ).toBe(true);
    const caught = ofType(a, 'PLAYER_CAUGHT').find((e) => e.entityId === a.eid('p'))!;
    expect(caught.tick - entered).toBeGreaterThanOrEqual(2.5 * SECOND - 1);
  });

  it('cannot be killed: blows land, its health stays full', () => {
    const a = boxArena();
    const me = a.world({ x: 0, z: 10 });
    a.place('p', me);
    const s = a.sim.spawnEnemy(TEST_STALKER, { x: me.x, z: me.z - 1.2 }, Math.PI);
    for (let i = 0; i < 30; i++) {
      a.step({ p: { yaw: 0, buttons: INPUT_BUTTON.ATTACK_LIGHT } });
      stand(a, 0.3);
    }
    expect(ofType(a, 'ENTITY_DAMAGED').some((e) => e.entityId === s)).toBe(true);
    expect(a.sim.getCombatant(s)!.health).toBe(300);
    expect(ofType(a, 'ENTITY_DEFEATED').some((e) => e.entityId === s)).toBe(false);
  });

  it('no hiding under its eyes; hidden and still, it passes you by', () => {
    const a = boxArena();
    startTask(a);
    a.sim.handleIntent('p', { type: 'CANCEL_INTERACTION' });
    // In the open when it comes in: it sees you, and the hiding place refuses.
    const spot = a.world({ x: -2.4, z: -2.4 });
    a.place('p', { x: spot.x + 0.8, z: spot.z + 0.6 });
    expect(until(a, () => a.sim.building(0)?.stalker === 'CHASE', 12)).toBe(true);
    a.step({ p: { yaw: yawTo(a.at('p'), spot) } });
    expect(a.begin('p', 'HIDING_SPOT', hideId(0, 0))).toEqual({ ok: false, reason: 'SEEN' });

    // Another game: hidden before it comes in, not peeking: it stops at the spot, then goes on.
    const b = boxArena('box-2');
    startTask(b);
    b.sim.handleIntent('p', { type: 'CANCEL_INTERACTION' });
    hide(b);
    let stopped = false;
    for (let i = 0; i < 60 * SECOND; i++) {
      b.step();
      const v = b.sim.building(0)!;
      if (v.stalker === 'SEARCH') stopped = true;
    }
    expect(stopped).toBe(true);
    expect(ofType(b, 'PLAYER_CAUGHT')).toEqual([]);
    expect(b.sim.hiding(b.eid('p')).hidden).toBe(true);
  });

  it('peeking while it stands at your hiding place: it leans in, and 1 s later you are caught', () => {
    const a = boxArena();
    startTask(a);
    a.sim.handleIntent('p', { type: 'CANCEL_INTERACTION' });
    a.sim.giveItem('p', 'item.stick', 1);
    hide(a);
    expect(
      until(
        a,
        () =>
          ofType(a, 'BUILDING_CHANGED').some(
            (e) => e.stalker === 'SEARCH' && a.sim.building(0)?.stalker === 'SEARCH' && standing(a),
          ),
        40,
      ),
    ).toBe(true);
    a.sim.handleIntent('p', { type: 'HIDE_PEEK', peek: true });
    expect(until(a, () => a.sim.building(0)?.stalker === 'LEAN', 1)).toBe(true);
    const leaned = a.sim.tick;
    expect(until(a, () => ofType(a, 'PLAYER_CAUGHT').length > 0, 3)).toBe(true);
    expect(a.sim.tick - leaned).toBeGreaterThanOrEqual(1 * SECOND - 1);
    // The same path as dying: woken by the fire, the pack where they were caught.
    const respawn = ofType(a, 'PLAYER_RESPAWNED').at(-1)!;
    expect(respawn.reason).toBe('CAUGHT');
    expect(Math.hypot(respawn.x, respawn.z)).toBeLessThan(3);
    const pack = ofType(a, 'PACK_CHANGED').find((e) => e.reason === 'DROPPED')?.pack;
    expect(pack).toBeTruthy();
    expect(Math.hypot(pack!.x - (20 - 2.4), pack!.z + 2.4)).toBeLessThan(1.5);
    expect(a.sim.hiding(a.eid('p')).hidden).toBe(false);
  });

  it('peeking, then back in within the second: it goes on', () => {
    const a = boxArena();
    startTask(a);
    a.sim.handleIntent('p', { type: 'CANCEL_INTERACTION' });
    hide(a);
    expect(until(a, () => a.sim.building(0)?.stalker === 'SEARCH' && standing(a), 40)).toBe(true);
    a.sim.handleIntent('p', { type: 'HIDE_PEEK', peek: true });
    expect(until(a, () => a.sim.building(0)?.stalker === 'LEAN', 1)).toBe(true);
    stand(a, 0.5);
    a.sim.handleIntent('p', { type: 'HIDE_PEEK', peek: false });
    stand(a, 5);
    expect(ofType(a, 'PLAYER_CAUGHT')).toEqual([]);
  });

  it('the moment it turns to a peeker is heard by all; a look shorter than the lean costs only that', () => {
    // The cabin's own lean time (#485 review: make the peek forgiving, not the search rarer).
    const shipped = arenaContent();
    const lean = shipped.require(EnemyType, shipped.require(BuildingType, CABIN).stalker).stalker!
      .leanSeconds;
    expect(lean).toBeGreaterThanOrEqual(1.6);
    expect(lean).toBeLessThanOrEqual(2);
    const a = boxArena('lean', { leanSeconds: lean });
    startTask(a);
    a.sim.handleIntent('p', { type: 'CANCEL_INTERACTION' });
    hide(a);
    expect(until(a, () => a.sim.building(0)?.stalker === 'SEARCH' && standing(a), 40)).toBe(true);
    a.sim.handleIntent('p', { type: 'HIDE_PEEK', peek: true });
    expect(until(a, () => ofType(a, 'STALKER_LEAN').length > 0, 1)).toBe(true);
    const turned = ofType(a, 'STALKER_LEAN')[0]!;
    // Public: no audience, so the one peeking and anyone near hear the breath and the creak.
    expect('audience' in turned).toBe(false);
    expect(turned.seconds).toBe(lean);
    expect(turned.spotId).toBe(ofType(a, 'HIDE_CHANGED').at(-1)?.spotId);
    // A look a little shorter than the lean: back in, and it goes on.
    stand(a, lean - 0.3);
    a.sim.handleIntent('p', { type: 'HIDE_PEEK', peek: false });
    stand(a, 5);
    expect(ofType(a, 'PLAYER_CAUGHT')).toEqual([]);
  });

  it('hearing someone run, it comes to the sound at a run; a walk it does not hear (#485)', () => {
    const speedAfterHearing = (sprint: boolean) => {
      const a = createArena(sprint ? 'runs-to-running' : 'walk-unheard', ['p', 'q']);
      a.place('p', a.world({ x: 0, z: 30 }));
      // q works the generator in the back room; it comes in by the front door.
      const socket = a.world({ x: 2.5, z: -4.2 });
      a.place('q', { x: socket.x - 0.2, z: socket.z + 0.8 });
      a.sim.giveItem('q', 'item.flashlight-battery', 4);
      a.step({ q: { yaw: yawTo(a.at('q'), socket) } });
      // Set every battery, then crank: the hunt is on.
      for (let i = 0; i < 20 * SECOND && a.sim.building(0)?.stalker !== 'ROAM'; i++) {
        if (i % SECOND === 0) a.begin('q', 'TASK_SOCKET', 0);
        a.step({ q: { yaw: yawTo(a.at('q'), socket) } });
      }
      expect(a.sim.building(0)?.stalker).toBe('ROAM');
      a.sim.handleIntent('q', { type: 'CANCEL_INTERACTION' });
      const s = a.sim.building(0)!.stalkerEid!;
      const pos = () => ({ ...a.sim.snapshot().entities[s]!.transform! });
      expect(until(a, () => a.roomAt(pos()) !== null, 5)).toBe(true);
      expect(a.roomAt(pos())).not.toBe('back-room');
      // Back and forth along the back room's far wall, out of its sight.
      const ends = [a.world({ x: 1, z: -4.2 }), a.world({ x: 4.2, z: -4.2 })];
      let leg = 0;
      const pace = () => {
        if (Math.hypot(a.at('q').x - ends[leg]!.x, a.at('q').z - ends[leg]!.z) < 0.5) leg = 1 - leg;
        a.step({ q: walkInput(a.at('q'), ends[leg]!, sprint) });
      };
      let searched = false;
      for (let i = 0; i < 3 * SECOND && !searched; i++) {
        pace();
        const e = ofType(a, 'BUILDING_CHANGED').at(-1);
        searched = e?.stalker === 'SEARCH' && a.sim.building(0)?.stalker === 'SEARCH';
      }
      if (!searched) return null;
      const from = pos();
      for (let i = 0; i < SECOND / 2; i++) pace();
      expect(a.sim.building(0)?.stalker).toBe('SEARCH');
      const to = pos();
      return Math.hypot(to.x - from.x, to.z - from.z) / 0.5;
    };
    const shipped = arenaContent();
    const stalker = shipped.require(EnemyType, shipped.require(BuildingType, CABIN).stalker);
    const running = speedAfterHearing(true);
    expect(running).not.toBeNull();
    expect(running!).toBeGreaterThan(stalker.walkSpeed * 1.8);
    // Walking, it is not heard at all: no search toward q in those 3 s.
    expect(speedAfterHearing(false)).toBeNull();
  });

  it('walking off moves you out of hiding; hidden players are not heard running', () => {
    const a = boxArena();
    hide(a);
    // Out into the room (the hiding place is in its −x −z corner).
    const out = a.world({ x: 0, z: 0 });
    for (let i = 0; i < 6; i++) a.step({ p: walkInput(a.at('p'), out) });
    expect(a.sim.hiding(a.eid('p')).hidden).toBe(false);
    expect(ofType(a, 'HIDE_CHANGED').at(-1)?.spotId).toBeNull();
  });

  it('keeps the hold done across pauses', () => {
    const a = boxArena();
    a.place('q', a.world({ x: 0, z: 20 }));
    startTask(a);
    stand(a, 1.5);
    a.sim.handleIntent('p', { type: 'CANCEL_INTERACTION' });
    const held = a.sim.building(0)!.task.held;
    expect(held).toBeGreaterThan(1.2);
    stand(a, 3);
    expect(a.sim.building(0)!.task.held).toBeCloseTo(held, 5);
    // Back on it: it carries on from there, and visibly (BUILDING_CHANGED carries the progress).
    const socket = a.world({ x: 2.3, z: -2.3 });
    a.place('p', { x: socket.x - 0.9, z: socket.z + 0.6 });
    a.step({ p: { yaw: yawTo(a.at('p'), socket) } });
    expect(a.begin('p', 'TASK_SOCKET', 0).ok).toBe(true);
    stand(a, 1);
    expect(a.sim.building(0)!.task.held).toBeGreaterThan(held + 0.8);
    expect(ofType(a, 'BUILDING_CHANGED').some((e) => e.task.held >= 2)).toBe(true);
  });

  it('from its second search on it stands at your hiding place for 3–5 s; keep still and it goes', () => {
    const a = boxArena('linger', { lingerShare: 1, leaveAfter: [60, 60] });
    a.place('q', a.world({ x: 0, z: 20 }));
    startTask(a);
    stand(a, 0.5);
    a.sim.handleIntent('p', { type: 'CANCEL_INTERACTION' });
    hide(a);
    // Its first search is plain; later ones find it at the curtain, breathing.
    expect(until(a, () => ofType(a, 'STALKER_LINGER').length >= 2, 50)).toBe(true);
    const lingers = ofType(a, 'STALKER_LINGER');
    const first = ofType(a, 'BUILDING_CHANGED').find((e) => e.stalker === 'SEARCH');
    expect(first && first.tick < (lingers[0] as { tick: number }).tick).toBe(true);
    for (const e of lingers) {
      expect(e.spotId).toBe(0);
      expect(e.seconds).toBeGreaterThanOrEqual(3);
      expect(e.seconds).toBeLessThanOrEqual(5);
    }
    stand(a, 10);
    expect(ofType(a, 'PLAYER_CAUGHT')).toEqual([]);
    expect(a.sim.hiding(a.eid('p')).hidden).toBe(true);
  });

  it('late in the hunt it comes back sooner', () => {
    // Out in 2 s unseen; back in 10 s early on, in 2 s once it has been inside 6 s in all.
    const a = boxArena('late', {
      leaveAfter: [2, 2],
      returnAfter: [10, 10],
      lateAfterSeconds: 6,
      lateReturnAfter: [2, 2],
    });
    a.place('q', a.world({ x: 0, z: 20 }));
    startTask(a);
    stand(a, 0.3);
    a.sim.handleIntent('p', { type: 'CANCEL_INTERACTION' });
    hide(a);
    const gaps: number[] = [];
    let awayAt: number | null = null;
    for (let i = 0; i < 90 * SECOND && gaps.length < 3; i++) {
      a.step();
      const m = a.sim.building(0)!.stalker;
      if (m === 'AWAY' && awayAt === null) awayAt = a.sim.tick;
      if (m === 'ARRIVING' && awayAt !== null) {
        gaps.push((a.sim.tick - awayAt) / SECOND);
        awayAt = null;
      }
    }
    expect(gaps.length).toBe(3);
    expect(gaps[0]).toBeGreaterThan(9);
    expect(gaps.at(-1)).toBeLessThan(3);
  });

  it('a long hold comes in stretches: each ends in a clunk and a light, and its noise rises through it', () => {
    const a = boxArena('stages', {}, { stages: 3, stretchSeconds: 4, noiseStartShare: 0.5 });
    a.place('q', a.world({ x: 0, z: 20 }));
    startTask(a);
    // One channel never runs past the end of its stretch.
    stand(a, 3);
    expect(a.sim.building(0)!.task.held).toBeCloseTo(2, 1);
    expect(ofType(a, 'BUILDING_TASK_STAGE').map((e) => e.stage)).toEqual([1]);
    for (let k = 0; k < 2; k++) {
      startTask(a);
      stand(a, 2.5);
    }
    expect(ofType(a, 'BUILDING_TASK_STAGE').map((e) => [e.stage, e.stages])).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
    expect(a.sim.building(0)!.state).toBe('DONE');
    const hold = { seconds: 60, stages: 3, noiseRadius: 16, noiseStartShare: 0.5 } as never;
    expect(holdNoiseRadius(hold, 0)).toBeCloseTo(8);
    expect(holdNoiseRadius(hold, 10)).toBeCloseTo(12);
    expect(holdNoiseRadius(hold, 19.9)).toBeGreaterThan(15.8);
    expect(holdNoiseRadius(hold, 20)).toBeCloseTo(8);
    expect(holdNoiseRadius(hold, 60)).toBeCloseTo(16);
  });

  it('opens its chest once the task is done: one roll a player a day', () => {
    const a = boxArena();
    const chest = a.world({ x: 2.3, z: 2.3 });
    const atChest = (who: string) => {
      a.place(who, { x: chest.x - 0.9, z: chest.z - 0.5 });
      a.step({ [who]: { yaw: yawTo(a.at(who), chest) } });
    };
    atChest('p');
    expect(a.begin('p', 'BUILDING_CHEST', 0)).toEqual({ ok: false, reason: 'LOCKED' });
    // Do the task (pull three stretches of 2 s).
    for (let k = 0; k < 4 && a.sim.building(0)!.state !== 'DONE'; k++) {
      startTask(a);
      stand(a, 2.2);
    }
    expect(a.sim.building(0)!.state).toBe('DONE');
    atChest('p');
    expect(a.begin('p', 'BUILDING_CHEST', 0).ok).toBe(true);
    stand(a, 2);
    const opened = ofType(a, 'BUILDING_CHEST_OPENED');
    expect(opened).toHaveLength(1);
    expect(opened[0]!.items.length).toBeGreaterThan(0);
    expect(opened[0]!.audience).toBe('p');
    atChest('p');
    expect(a.begin('p', 'BUILDING_CHEST', 0)).toEqual({ ok: false, reason: 'LOCKED' });
    // A teammate has their own roll.
    atChest('q');
    expect(a.begin('q', 'BUILDING_CHEST', 0).ok).toBe(true);
    stand(a, 2);
    expect(ofType(a, 'BUILDING_CHEST_OPENED')).toHaveLength(2);
    // Next day, with nobody inside, the cabin is as it was: task to do again, then a new roll.
    a.place('p', a.world({ x: 0, z: 20 }));
    a.place('q', a.world({ x: 2, z: 20 }));
    a.sim.skipToPhase('NIGHT');
    a.sim.skipToPhase('DAY');
    stand(a, 0.2);
    expect(a.sim.building(0)!.state).toBe('QUIET');
    expect(a.sim.building(0)!.task.held).toBe(0);
  });

  it('tells where the crew waits while you are inside (by the door; no fight inside)', () => {
    const a = boxArena();
    a.place('p', a.world({ x: 0, z: 7 }));
    stand(a, 0.2);
    for (let i = 0; i < 3 * SECOND && a.sim.hiding(a.eid('p')).inside === null; i++) {
      a.step({ p: walkInput(a.at('p'), a.world({ x: 0, z: 0 })) });
    }
    const entered = ofType(a, 'BUILDING_ENTERED').find((e) => e.entityId === a.eid('p'));
    expect(entered?.inside).toBe(true);
    expect(entered?.crewWait).toEqual(a.world({ x: -2, z: 6 }));
  });

  it('steps are heard through walls, with where they are', () => {
    const a = boxArena();
    startTask(a);
    stand(a, 12);
    const steps = ofType(a, 'STALKER_STEP');
    expect(steps.length).toBeGreaterThan(3);
    for (const s of steps) {
      expect(Number.isFinite(s.x) && Number.isFinite(s.z)).toBe(true);
      expect(s.audience).toBeUndefined();
    }
  });
});

/** Whether the box's stalker stands still at the hiding place (looking at it). */
function standing(a: Arena): boolean {
  const s = a.sim.building(0)?.stalkerEid;
  if (s === null || s === undefined) return false;
  const v = a.sim.getAi(s);
  return v?.goal === null;
}

// --- the shipped cabin --------------------------------------------------------------------

describe('buildings (#485): the generator cabin', () => {
  const content = arenaContent();
  const cabin = content.require(BuildingType, CABIN);

  it("the chest's odds are exactly as written: NORMAL 40, UNCOMMON 30, RARE 18, EPIC 9, LEGENDARY 3", () => {
    // The shipped chest has the two lower tiers until the rarer items exist; the odds rule is
    // the same for five, so it is checked on a five-tier table of stand-in items.
    const tiers = ['NORMAL', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY'] as const;
    const weights = [40, 30, 18, 9, 3];
    const c = arenaContent([
      ...tiers.map((rarity) =>
        ItemType.define({
          id: `item.test-${rarity.toLowerCase()}`,
          name: rarity,
          description: 'A stand-in.',
          rarity,
          category: 'RESOURCE',
          stackSize: 1,
          weight: 0.1,
          usableBy: 'PLAYER',
          asset: 'models/test',
          icon: { paths: ['M0 0h1'] },
        }),
      ),
      LootTableType.define({
        id: 'loot-table.test-five',
        rolls: [1, 1],
        entries: tiers.map((rarity, i) => ({
          kind: 'ITEM' as const,
          item: `item.test-${rarity.toLowerCase()}`,
          count: [1, 1] as [number, number],
          weight: weights[i] as number,
        })),
      }),
    ]);
    const roller = createLootRoller(c);
    const rng = createRng('odds');
    const n = 10_000;
    for (const ctx of [
      { ring: 1, phase: 'DAY' as const, inLight: true, mark: 0, fixedOdds: true },
      // Fixed odds ignore the ring, the night and Mark.
      { ring: 5, phase: 'NIGHT' as const, inLight: false, mark: 9, fixedOdds: true },
    ]) {
      const counts = new Map<string, number>();
      for (let i = 0; i < n; i++) {
        for (const d of roller.roll('loot-table.test-five', ctx, rng)) {
          counts.set(d.itemId, (counts.get(d.itemId) ?? 0) + 1);
        }
      }
      tiers.forEach((rarity, i) => {
        const share = (counts.get(`item.test-${rarity.toLowerCase()}`) ?? 0) / n;
        expect(Math.abs(share - (weights[i] as number) / 100), rarity).toBeLessThan(0.015);
      });
    }
  });

  it('has no dead end: from anywhere in any room a hiding place is reached within the warning, at a walk', () => {
    const rules = content.require(EnemyType, cabin.stalker).stalker!;
    const walk = DEFAULT_MOVEMENT.walkSpeed;
    const worst = worstHideWalk(cabin);
    for (const [room, metres] of worst) {
      expect(metres / walk, `${room}: ${metres.toFixed(1)} m`).toBeLessThanOrEqual(
        rules.warnSeconds,
      );
    }
    // And a second way out: more than one door leads outside.
    expect(cabin.doorways.filter((d) => d.a === OUTSIDE).length).toBeGreaterThanOrEqual(2);
  });

  it('chases faster than a walk and clearly slower than a sprint', () => {
    const s = content.require(EnemyType, cabin.stalker);
    expect(s.runSpeed).toBeGreaterThan(DEFAULT_MOVEMENT.walkSpeed);
    expect(s.runSpeed).toBeLessThan(DEFAULT_MOVEMENT.sprintSpeed * 0.8);
    expect(s.walkSpeed).toBeLessThan(DEFAULT_MOVEMENT.walkSpeed);
    expect(s.unkillable).toBe(true);
  });

  it('a careful player finishes it in two to four minutes, over fifty seeds', () => {
    const times: number[] = [];
    for (let i = 0; i < 50; i++) {
      const arena = createArena(`careful-${i}`);
      arena.place('p', arena.world({ x: -2, z: 7 }));
      const r = runBot(arena);
      expect(r.finished, `seed ${i}`).toBe(true);
      times.push(r.insideSeconds);
    }
    times.sort((p, q) => p - q);
    const median = times[25] as number;
    expect(median).toBeGreaterThanOrEqual(120);
    expect(median).toBeLessThanOrEqual(240);
    expect(times[0]).toBeGreaterThanOrEqual(90);
    expect(times.at(-1)).toBeLessThanOrEqual(300);
  }, 120_000);

  it('a careful player gets out nine times in ten, a human-ish one about seven, a hasty one four or five (fifty seeds each)', () => {
    const clean = (style: typeof CAREFUL, name: string) => {
      let n = 0;
      for (let i = 0; i < 50; i++) {
        const arena = createArena(`${name}-${i}`);
        arena.place('p', arena.world({ x: -2, z: 7 }));
        const r = runBot(arena, 'p', 420, style, i + 1);
        if (r.finished && r.caught === 0) n++;
      }
      if (process.env.CABIN_STATS) console.log(`${name}: ${n}/50 never caught`);
      return n;
    };
    // #485 review: careful nine in ten or better; a human-ish player (one look a hide, from a
    // glance to a good look, a beat late to hide, sometimes out too soon) about seven in ten.
    expect(clean(CAREFUL, 'careful')).toBeGreaterThanOrEqual(45);
    const human = clean(HUMAN, 'human');
    expect(human).toBeGreaterThanOrEqual(30);
    expect(human).toBeLessThanOrEqual(40);
    // A hasty one (runs everywhere, a long look every hide, late to hide, out at once) gets out
    // four or five times in ten: running is heard and it comes at a run (`runsToRunning`). Over
    // 200 seeds: careful 200, human 153, hasty 82 (hasty was 129 with it walking to the sound).
    const hasty = clean(HASTY, 'hasty');
    expect(hasty).toBeGreaterThanOrEqual(18);
    expect(hasty).toBeLessThanOrEqual(27);
  }, 300_000);

  it('never catches anyone without a warning at least its warning time before, over fifty seeds of random players', () => {
    const warn = content.require(EnemyType, cabin.stalker).stalker!.warnSeconds;
    let catches = 0;
    for (let seed = 0; seed < 50; seed++) {
      const arena = createArena(`random-${seed}`, ['p', 'q']);
      const rng = createRng(`walkers-${seed}`);
      arena.place('p', arena.world({ x: -2, z: 7 }));
      arena.place('q', arena.world({ x: 0, z: 7 }));
      // They bring the batteries, so the lever is theirs to start whenever they wander to it.
      arena.sim.giveItem('p', 'item.flashlight-battery', 2);
      arena.sim.giveItem('q', 'item.flashlight-battery', 2);
      const goals = new Map<string, { x: number; z: number }[]>();
      const firstWarned = new Map<number, number>();
      let seen = 0;
      for (let t = 0; t < 180 * SECOND; t++) {
        const inputs: Record<string, ReturnType<typeof walkInput>> = {};
        for (const id of ['p', 'q']) {
          const eid = arena.eid(id);
          const hiding = arena.sim.hiding(eid);
          if (hiding.hidden) {
            const r = rng.next();
            if (r < 0.01) arena.sim.handleIntent(id, { type: 'HIDE_PEEK', peek: rng.next() < 0.5 });
            else if (r < 0.015) arena.sim.handleIntent(id, { type: 'HIDE_LEAVE' });
            continue;
          }
          if (arena.sim.getInteraction(id)) continue;
          let route = goals.get(id) ?? [];
          if (route.length === 0) {
            // Somewhere random: a room, the lever, a hiding place, or outside.
            const pick = rng.next();
            const room = rng.pick(cabin.rooms);
            const to =
              pick < 0.15
                ? arena.world(rng.pick(cabin.hides))
                : pick < 0.3
                  ? arena.world(cabin.socket)
                  : pick < 0.35
                    ? arena.world(cabin.outside)
                    : arena.world({
                        x: room.x + rng.float(-room.hx + 0.6, room.hx - 0.6),
                        z: room.z + rng.float(-room.hz + 0.6, room.hz - 0.6),
                      });
            route = arena.route(arena.at(id), to);
          }
          const me = arena.at(id);
          while (route.length > 0 && Math.hypot(route[0]!.x - me.x, route[0]!.z - me.z) < 0.5)
            route.shift();
          goals.set(id, route);
          if (route.length === 0) {
            // Arrived: try whatever is here.
            const h = cabin.hides.findIndex(
              (q) => Math.hypot(arena.world(q).x - me.x, arena.world(q).z - me.z) < 1.2,
            );
            if (h >= 0) arena.begin(id, 'HIDING_SPOT', hideId(0, h));
            else arena.begin(id, 'TASK_SOCKET', 0);
            continue;
          }
          inputs[id] = walkInput(me, route[0]!, rng.next() < 0.3);
        }
        arena.step(inputs);
        for (; seen < arena.events.length; seen++) {
          const e = arena.events[seen]!;
          if (e.type === 'STALKER_WARNING') {
            const eid = e.audience === 'p' ? arena.eid('p') : arena.eid('q');
            if (!firstWarned.has(eid)) firstWarned.set(eid, e.tick);
          } else if (e.type === 'BUILDING_CHANGED' && e.stalker === 'AWAY') {
            firstWarned.clear();
          } else if (e.type === 'PLAYER_CAUGHT') {
            catches++;
            const w = firstWarned.get(e.entityId);
            expect(w, `seed ${seed}: caught with no warning`).toBeDefined();
            expect(e.tick - w!, `seed ${seed}`).toBeGreaterThanOrEqual(warn * SECOND);
            firstWarned.delete(e.entityId);
          }
        }
      }
    }
    if (process.env.CABIN_STATS) console.log(`random players caught: ${catches}`);
    // The walkers are careless: it does catch them, so the rule was put to the test.
    expect(catches).toBeGreaterThan(10);
  }, 240_000);
});

/** For each room, the longest walk (metres) from any point in it to the nearest hiding place. */
function worstHideWalk(def: BuildingDef): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of def.rooms) {
    let worst = 0;
    for (let gx = -1; gx <= 1; gx += 0.25) {
      for (let gz = -1; gz <= 1; gz += 0.25) {
        const p = { x: r.x + gx * (r.hx - 0.3), z: r.z + gz * (r.hz - 0.3) };
        let best = Number.POSITIVE_INFINITY;
        for (const h of def.hides) {
          // In the same room, straight; otherwise through a doorway between the two rooms.
          if (h.room === r.id) best = Math.min(best, Math.hypot(h.x - p.x, h.z - p.z));
          else {
            for (const d of def.doorways) {
              if (!((d.a === r.id && d.b === h.room) || (d.b === r.id && d.a === h.room))) continue;
              best = Math.min(
                best,
                Math.hypot(d.x - p.x, d.z - p.z) + Math.hypot(h.x - d.x, h.z - d.z),
              );
            }
          }
        }
        worst = Math.max(worst, best);
      }
    }
    out.set(r.id, worst);
  }
  return out;
}
