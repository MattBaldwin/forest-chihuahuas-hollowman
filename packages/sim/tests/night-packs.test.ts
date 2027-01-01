import {
  EnemyTableType,
  EnemyType,
  loadGameContent,
  MarkRulesType,
  type MarkRulesDef,
} from '@fch/content';
import type { Phase } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { describe, expect, it } from 'vitest';
import { createWaves } from '../src/mark/waves';

/**
 * A pack between the wave's attacks (#486), on a stub: the rules alone. Which kind, how many and
 * how often are the content's (`mark-rules` `waves.packs`); nothing here names one.
 */

const CONTENT = loadGameContent();
const RULES = CONTENT.all(MarkRulesType)[0]!.waves;
const PACKS = RULES.packs!;
const TPS = 20;

function harness(
  o: { packsOn?: boolean; rules?: Partial<MarkRulesDef['waves']>; seed?: string } = {},
) {
  const h = {
    phase: 'DAY' as Phase,
    night: 2,
    seconds: 0,
    left: 600,
    spawned: [] as { eid: number; kind: string; tick: number; x: number; z: number }[],
    dead: new Set<number>(),
    sent: new Set<number>(),
  };
  let next = 100;
  let t = 0;
  const w = createWaves({
    rules: {
      ...RULES,
      atLeastByNight: [1, 2, 3],
      halfNightExtra: 0,
      liveCap: 40,
      replace: { afterSeconds: [30, 45], firstNightSlower: 10, notInLastSeconds: 40, mostTimes: 4 },
      ...o.rules,
    },
    rng: createRng(o.seed ?? 'packs'),
    dt: 1 / TPS,
    phase: () => h.phase,
    night: () => h.night,
    nightShare: () => 0,
    nightLeft: () => h.left,
    nightSeconds: () => h.seconds,
    packsOn: o.packsOn ?? true,
    enabled: () => true,
    camp: { x: 0, z: 0 },
    players: () => [{ eid: 1, x: 0, z: 0 }],
    tonight: () => ({ players: [1], total: 0, angered: new Map(), zones: new Map() }),
    home: () => 'zone.whispering-pines',
    tablesFor: () => [CONTENT.require(EnemyTableType, 'enemy-table.whispering-pines')],
    enemy: (id) => CONTENT.get(EnemyType, id) ?? CONTENT.require(EnemyType, 'enemy.hollowed'),
    walkable: () => true,
    watched: () => false,
    sourceLight: () => 0,
    insideFire: () => false,
    spawn: (kind, x, z) => {
      h.spawned.push({ eid: next, kind, tick: t, x, z });
      return next++;
    },
    despawn: () => {},
    summon: () => {},
    sendTo: (eid) => h.sent.add(eid),
    alive: (eid) => !h.dead.has(eid),
    exists: () => true,
    position: () => ({ x: 50, z: 0 }),
  });
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * TPS); i++) {
      w.spawner(t++);
      if (h.phase === 'NIGHT') h.seconds += 1 / TPS;
    }
  };
  const kinds = new Set<string>(PACKS.kinds.map((k) => k.enemy));
  const packs = () => h.spawned.filter((s) => kinds.has(s.kind));
  const wave = () => h.spawned.filter((s) => !kinds.has(s.kind));
  /** Night falls, and the night goes on till a pack may come. */
  const nightfall = () => {
    run(1);
    h.phase = 'NIGHT';
    run(PACKS.firstAfterSeconds + 1);
  };
  return { h, w, run, packs, wave, nightfall };
}

/** The sizes packs may be on a night (`early` on the first nights, #486). */
const sizesOn = (night: number) =>
  PACKS.kinds.map((k) => (k.early && night <= k.early.throughNight ? k.early.size : k.size));
const least = (night: number) => Math.min(...sizesOn(night).map((s) => s.min));
const most = (night: number) => Math.max(...sizesOn(night).map((s) => s.max));

describe('a pack between the wave’s attacks (#486)', () => {
  it('none sooner than `firstAfterSeconds` into the night, even with the wave short', () => {
    const { h, run, packs, wave } = harness();
    run(1);
    h.phase = 'NIGHT';
    run(RULES.spawnEverySeconds + 1);
    h.dead.add(wave()[0]!.eid);
    run(PACKS.firstAfterSeconds - RULES.spawnEverySeconds - 3);
    expect(packs()).toEqual([]);
  });

  it('never while the wave is at its full count', () => {
    const { run, packs, wave, nightfall } = harness();
    nightfall();
    expect(wave().length).toBe(2);
    run(400);
    expect(packs()).toEqual([]);
  });

  it('one of the wave down: a pack comes, all at once at one place, of the content’s size', () => {
    const { h, run, packs, wave, nightfall } = harness();
    nightfall();
    h.dead.add(wave()[0]!.eid);
    run(1);
    const p = packs();
    expect(p.length).toBeGreaterThanOrEqual(least(h.night));
    expect(p.length).toBeLessThanOrEqual(most(h.night));
    expect(new Set(p.map((s) => s.tick)).size).toBe(1);
    for (const s of p) expect(Math.hypot(s.x - p[0]!.x, s.z - p[0]!.z)).toBeLessThanOrEqual(1.6);
    // At once: it comes in the wave's gap, before the one down is replaced.
    expect(p[0]!.tick / TPS).toBeGreaterThanOrEqual(PACKS.firstAfterSeconds);
  });

  it('the first nights’ packs are smaller: on nights 2 and 3 three, from night 4 three to five', () => {
    expect(sizesOn(2)).toEqual([{ min: 3, max: 3 }]);
    expect(sizesOn(3)).toEqual([{ min: 3, max: 3 }]);
    expect(sizesOn(4)).toEqual([{ min: 3, max: 5 }]);
    const seen = new Map<number, Set<number>>();
    for (const night of [2, 3, 4, 6]) {
      for (const seed of ['s1', 's2', 's3', 's4', 's5', 's6']) {
        const { h, run, nightfall } = harness({ seed });
        h.night = night;
        nightfall();
        // (The wave may itself hold Rattlers, from the zone's table: the pack is what comes at
        // once when one of it is down.)
        const before = h.spawned.length;
        h.dead.add(h.spawned[0]!.eid);
        run(1);
        const n = h.spawned.length - before;
        if (!seen.has(night)) seen.set(night, new Set());
        seen.get(night)!.add(n);
      }
    }
    expect([...seen.get(2)!]).toEqual([3]);
    expect([...seen.get(3)!]).toEqual([3]);
    const later = [...seen.get(4)!, ...seen.get(6)!];
    expect(Math.min(...later)).toBeGreaterThanOrEqual(3);
    expect(Math.max(...later)).toBeGreaterThan(3);
  });

  it('while it is about, the wave’s replacement waits; once it is down, the wave comes again', () => {
    const { h, run, packs, wave, nightfall } = harness();
    nightfall();
    h.dead.add(wave()[0]!.eid);
    run(1);
    expect(packs().length).toBeGreaterThan(0);
    // The replacement was due 30–45 s after the death: it waits for the pack.
    run(40);
    expect(wave().length).toBe(2);
    for (const s of packs()) h.dead.add(s.eid);
    run(RULES.spawnEverySeconds + 1);
    expect(wave().length).toBe(3);
  });

  it('the next pack no sooner than `gapSeconds` after the last is gone', () => {
    const { h, run, packs, wave, nightfall } = harness();
    nightfall();
    h.dead.add(wave()[0]!.eid);
    run(1);
    const first = packs().length;
    for (const s of packs()) h.dead.add(s.eid);
    const goneAt = h.seconds;
    // The wave's replacement comes; keep it short of its count so a pack may come.
    for (let i = 0; i < 400 * TPS && packs().length === first; i++) {
      for (const s of wave()) if (s.tick / TPS > goneAt) h.dead.add(s.eid);
      run(1 / TPS);
    }
    expect(packs().length).toBeGreaterThan(first);
    const second = packs()[first]!.tick / TPS;
    expect(second - goneAt).toBeGreaterThanOrEqual(PACKS.gapSeconds[0] - 0.1);
    expect(second - goneAt).toBeLessThanOrEqual(PACKS.gapSeconds[1] + RULES.spawnEverySeconds + 1);
  });

  it('those still about after `staySeconds` turn and go, and the wave comes again', () => {
    const { h, run, packs, wave, nightfall } = harness();
    nightfall();
    h.dead.add(wave()[0]!.eid);
    run(1);
    const p = packs();
    run(PACKS.staySeconds - 3);
    expect(p.some((s) => h.sent.has(s.eid))).toBe(false);
    run(4);
    for (const s of p) expect(h.sent.has(s.eid)).toBe(true);
    run(RULES.spawnEverySeconds + 1);
    expect(wave().length).toBe(3);
  });

  it(`none before night ${PACKS.fromNight}, none where the game does not ask, none near dawn`, () => {
    const early = harness();
    early.h.night = PACKS.fromNight - 1;
    early.nightfall();
    for (const s of early.wave()) early.h.dead.add(s.eid);
    early.run(300);
    expect(early.packs()).toEqual([]);
    const off = harness({ packsOn: false });
    off.nightfall();
    for (const s of off.wave()) off.h.dead.add(s.eid);
    off.run(300);
    expect(off.packs()).toEqual([]);
    const late = harness();
    late.h.left = 30;
    late.nightfall();
    for (const s of late.wave()) late.h.dead.add(s.eid);
    late.run(300);
    expect(late.packs()).toEqual([]);
  });

  it('a pack killed is not replaced, and mercy’s sending one away is not the wave’s', () => {
    const { h, w, run, packs, wave, nightfall } = harness();
    nightfall();
    h.dead.add(wave()[0]!.eid);
    run(1);
    const p = packs();
    w.sentAway(p[0]!.eid, 0);
    for (const s of p) h.dead.add(s.eid);
    // Only the one Hollowed down is replaced.
    run(PACKS.gapSeconds[0] - 5);
    expect(wave().length).toBe(3);
  });
});
