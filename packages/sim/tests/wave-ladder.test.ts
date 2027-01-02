import {
  EnemyTableType,
  EnemyType,
  MarkRulesType,
  loadGameContent,
  type MarkRulesDef,
} from '@fch/content';
import type { Phase } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { createWaves } from '../src/mark/waves';
import { createRng } from '@fch/shared';

/**
 * The night's wave night by night (#482): one on the first night, two from half-way through it,
 * one more each night after, up to three and then four.
 */

const CONTENT = loadGameContent();
const WAVES: MarkRulesDef['waves'] = CONTENT.all(MarkRulesType)[0]!.waves;
const hollowed = CONTENT.require(EnemyType, 'enemy.hollowed');
const TPS = 20;

/** A wave harness: night `night`, `share` of it gone, `left` seconds of it left; `dead` are down. */
function harness(rules: Partial<MarkRulesDef['waves']>) {
  const h = {
    phase: 'DAY' as Phase,
    night: 1,
    share: 0,
    left: 300,
    spawned: [] as number[],
    dead: new Set<number>(),
    /** The tick a player's peace ends (#394), and whether one is down. */
    peace: null as number | null,
    down: false,
  };
  let next = 100;
  const w = createWaves({
    rules: {
      ...WAVES,
      atLeast: 3,
      atLeastByNight: [1, 2, 3],
      halfNightExtra: 1,
      liveCap: 40,
      ...rules,
    },
    rng: createRng('ladder'),
    dt: 1 / TPS,
    phase: () => h.phase,
    night: () => h.night,
    nightShare: () => h.share,
    nightLeft: () => h.left,
    enabled: () => true,
    camp: { x: 0, z: 0 },
    players: () => [{ eid: 1, x: 0, z: 0 }],
    tonight: () => ({ players: [1], total: 0, angered: new Map(), zones: new Map() }),
    home: () => 'zone.whispering-pines',
    tablesFor: () => [CONTENT.require(EnemyTableType, 'enemy-table.whispering-pines')],
    enemy: () => hollowed,
    walkable: () => true,
    watched: () => false,
    sourceLight: () => 0,
    insideFire: () => false,
    spawn: () => {
      h.spawned.push(next);
      return next++;
    },
    despawn: () => {},
    summon: () => {},
    sendTo: () => {},
    alive: (eid) => !h.dead.has(eid),
    exists: () => true,
    position: () => ({ x: 50, z: 0 }),
    peaceEnds: () => (h.peace !== null && h.peace > t ? h.peace : null),
    anyDown: () => h.down,
  });
  let t = 0;
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * TPS); i++) w.spawner(t++);
  };
  const living = () => w.members().filter((e) => !h.dead.has(e)).length;
  return { h, w, run, living, now: () => t };
}

const REPLACE = {
  afterSeconds: [30, 45] as [number, number],
  firstNightSlower: 10,
  notInLastSeconds: 40,
  mostTimes: 4,
};

describe('one of the wave killed is replaced (#482)', () => {
  it('30 to 45 s later, never more about than the wave', () => {
    const { h, run, living } = harness({ replace: REPLACE });
    h.night = 2;
    run(1);
    h.phase = 'NIGHT';
    run(30);
    expect(living()).toBe(2);
    h.dead.add(h.spawned[0]!);
    run(29);
    expect(living()).toBe(1);
    run(20);
    expect(living()).toBe(2);
    expect(h.spawned.length).toBe(3);
    // Nothing killed: nothing more comes.
    run(120);
    expect(h.spawned.length).toBe(3);
  });

  it('at most the wave times four in a night, and none in its last 40 s', () => {
    const { h, run } = harness({ replace: REPLACE });
    h.night = 2;
    run(1);
    h.phase = 'NIGHT';
    run(30);
    for (let i = 0; i < 12; i++) {
      for (const e of h.spawned) h.dead.add(e);
      run(50);
    }
    // Two come at nightfall; 2 × 4 replace them.
    expect(h.spawned.length).toBe(2 + 8);
    const { h: h2, run: run2 } = harness({ replace: REPLACE });
    h2.night = 2;
    run2(1);
    h2.phase = 'NIGHT';
    run2(30);
    h2.dead.add(h2.spawned[0]!);
    h2.left = 39;
    run2(60);
    expect(h2.spawned.length).toBe(2);
  });

  it('on the first night each comes a little later than the one before', () => {
    const { h, w, run } = harness({ replace: { ...REPLACE, afterSeconds: [30, 30] } });
    run(1);
    h.phase = 'NIGHT';
    run(30);
    const waits: number[] = [];
    for (let i = 0; i < 3; i++) {
      for (const e of h.spawned) h.dead.add(e);
      const before = h.spawned.length;
      let s = 0;
      // When it sets out (joins the queue), in seconds: spawning itself keeps the spawner's beat.
      while (h.spawned.length === before && w.queued().length === 0 && s < 200 * TPS) {
        run(1 / TPS);
        s++;
      }
      waits.push(s / TPS);
      run(10);
    }
    expect(waits.map((x) => Math.round(x))).toEqual([30, 40, 50]);
  });

  it('one sent away by mercy: from night two on another sets out as the peace ends', () => {
    const { h, w, run, now } = harness({ replace: REPLACE });
    h.night = 2;
    run(1);
    h.phase = 'NIGHT';
    run(30);
    // She is put down; mercy sends the one who did it away; she lies 20 s, then wakes to 45 s of peace.
    h.down = true;
    w.sentAway(h.spawned[0]!, now());
    run(20);
    expect(h.spawned.length).toBe(2);
    h.down = false;
    h.peace = now() + 45 * TPS;
    run(44);
    expect(h.spawned.length).toBe(2);
    run(2 + WAVES.spawnEverySeconds);
    // It is still walking off (alive): the one coming is in its place all the same.
    expect(h.spawned.length).toBe(3);
  });

  it('on night one later and one at a time, within 45 s of the peace ending', () => {
    // Three at nightfall, so that one at a time shows.
    const { h, w, run, now } = harness({ replace: REPLACE, atLeastByNight: [3, 3, 3] });
    h.night = 1;
    h.phase = 'NIGHT';
    run(31);
    h.down = true;
    const sent = h.spawned.slice();
    for (const e of sent) w.sentAway(e, now());
    run(20);
    h.down = false;
    const end = now() + 45 * TPS;
    h.peace = end;
    const at: number[] = [];
    for (let s = 0; s < 200 * TPS; s++) {
      const before = h.spawned.length;
      run(1 / TPS);
      if (h.spawned.length > before) at.push((now() - end) / TPS);
    }
    expect(sent.length).toBe(3);
    expect(at.length).toBe(sent.length);
    expect(at[0]!).toBeGreaterThanOrEqual(REPLACE.firstNightSlower);
    expect(at[0]!).toBeLessThanOrEqual(REPLACE.afterSeconds[0] + WAVES.spawnEverySeconds);
    for (let i = 1; i < at.length; i++)
      expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(REPLACE.afterSeconds[0]);
  });

  it('one sent away and no peace follows (brought up again): replaced as if killed', () => {
    const { h, w, run, now } = harness({ replace: REPLACE });
    h.night = 2;
    run(1);
    h.phase = 'NIGHT';
    run(30);
    w.sentAway(h.spawned[0]!, now());
    run(44);
    expect(h.spawned.length).toBe(2);
    run(REPLACE.afterSeconds[0] + REPLACE.afterSeconds[1] + WAVES.spawnEverySeconds);
    expect(h.spawned.length).toBe(3);
  });

  it('none without the rule', () => {
    const { h, run } = harness({});
    h.night = 2;
    run(1);
    h.phase = 'NIGHT';
    run(30);
    for (const e of h.spawned) h.dead.add(e);
    run(120);
    expect(h.spawned.length).toBe(2);
  });
});

it('the wave grows night by night, and by one half-way through each night', () => {
  let phase: Phase = 'DAY';
  let night = 1;
  let share = 0;
  let next = 100;
  let spawned = 0;
  const w = createWaves({
    rules: { ...WAVES, atLeast: 3, atLeastByNight: [1, 2, 3], halfNightExtra: 1, liveCap: 40 },
    rng: createRng('ladder'),
    dt: 1 / TPS,
    phase: () => phase,
    night: () => night,
    nightShare: () => share,
    enabled: () => true,
    camp: { x: 0, z: 0 },
    players: () => [{ eid: 1, x: 0, z: 0 }],
    // No Mark at all: the ladder alone sizes the wave.
    tonight: () => ({ players: [1], total: 0, angered: new Map(), zones: new Map() }),
    home: () => 'zone.whispering-pines',
    tablesFor: () => [CONTENT.require(EnemyTableType, 'enemy-table.whispering-pines')],
    enemy: () => hollowed,
    walkable: () => true,
    watched: () => false,
    sourceLight: () => 0,
    insideFire: () => false,
    spawn: () => {
      spawned++;
      return next++;
    },
    despawn: () => {},
    summon: () => {},
    sendTo: () => {},
    alive: () => true,
    exists: () => true,
    position: () => ({ x: 50, z: 0 }),
  });
  let t = 0;
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * TPS; i++) w.spawner(t++);
  };
  const counts: string[] = [];
  for (night = 1; night <= 5; night++) {
    phase = 'DAY';
    run(1);
    phase = 'NIGHT';
    share = 0;
    spawned = 0;
    run(60);
    const early = spawned + w.queued().length;
    share = 0.5;
    run(60);
    counts.push(`${early}→${spawned + w.queued().length}`);
  }
  expect(counts).toEqual(['1→2', '2→3', '3→4', '3→4', '3→4']);
});
