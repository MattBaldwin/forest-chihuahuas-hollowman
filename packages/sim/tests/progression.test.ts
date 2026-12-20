import { INPUT_BUTTON, levelProgress, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { createComponents } from '../src/components';
import { EventBus } from '../src/events';
import { createProgressionActions, type LightQuery } from '../src/progression/actions';
import {
  campUpgradeXp,
  killMultiplier,
  killXp,
  levelForXp,
  perksForLevel,
  progressionFor,
  recruitmentXp,
  type ProgressionRules,
} from '../src/progression/rules';
import { createSim } from '../src/sim';
import type { SimContext } from '../src/systems/types';
import { xpAwardsSystem } from '../src/systems/xp-awards';
import { createRng } from '@fch/shared';

/** A small curve: levels at 0, 100, 250, 450 XP. */
const RULES: ProgressionRules = {
  levels: [
    { xp: 0, perks: [] },
    { xp: 100, perks: [{ stat: 'STAMINA_MAX', op: 'ADD', value: 5 }] },
    { xp: 250, perks: [{ stat: 'DAMAGE', op: 'ADD', value: 1 }] },
    { xp: 450, perks: [{ stat: 'MOVE_SPEED', op: 'MULTIPLY', value: 1.1 }] },
  ],
  killXpByTier: [10, 40, 90],
  nightOutsideLightMultiplier: 1.5,
  poiDiscoveryXp: 30,
  recruitmentXpByRarity: { NORMAL: 20, UNCOMMON: 35, RARE: 60, EPIC: 100, LEGENDARY: 200 },
  campUpgradeXpByTier: [50, 80],
};

const ofType = <K extends SimEvent['type']>(events: readonly SimEvent[], type: K) =>
  events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);

describe('progression rules', () => {
  it('maps XP to levels at the thresholds, capped at the last level', () => {
    expect([0, 99, 100, 249, 250, 449, 450, 10_000].map((xp) => levelForXp(RULES, xp))).toEqual([
      1, 1, 2, 2, 3, 3, 4, 4,
    ]);
  });

  it('reports the thresholds the bar fills between, and null at the cap', () => {
    expect(progressionFor(RULES, 175)).toEqual({
      xp: 175,
      level: 2,
      levelXp: 100,
      nextLevelXp: 250,
    });
    expect(levelProgress(progressionFor(RULES, 175))).toBe(0.5);
    expect(progressionFor(RULES, 900)).toEqual({
      xp: 900,
      level: 4,
      levelXp: 450,
      nextLevelXp: null,
    });
    expect(levelProgress(progressionFor(RULES, 900))).toBe(1);
  });

  it('stacks every perk up to the level', () => {
    expect(perksForLevel(RULES, 1)).toEqual([]);
    expect(perksForLevel(RULES, 3).map((p) => p.stat)).toEqual(['STAMINA_MAX', 'DAMAGE']);
    expect(perksForLevel(RULES, 99)).toHaveLength(3);
  });

  it('scales kill XP by tier; past the table uses its last entry; no tier gives nothing', () => {
    expect([1, 2, 3, 7].map((t) => killXp(RULES, t))).toEqual([10, 40, 90, 90]);
    expect([undefined, 0, -1, 1.5].map((t) => killXp(RULES, t))).toEqual([0, 0, 0, 0]);
  });

  it('applies the multiplier only at night outside the light', () => {
    expect(killMultiplier(RULES, { night: true, inLight: false })).toBe(1.5);
    expect(killMultiplier(RULES, { night: true, inLight: true })).toBe(1);
    expect(killMultiplier(RULES, { night: false, inLight: false })).toBe(1);
  });

  it('pays recruitment by rarity and camp upgrades from tier 2', () => {
    expect(recruitmentXp(RULES, 'RARE')).toBe(60);
    expect([0, 1, 2, 3, 6].map((t) => campUpgradeXp(RULES, t))).toEqual([0, 0, 50, 80, 80]);
  });
});

/** Progression over bare components: entities 1 and 2 are players, 3 and 4 enemies. */
function bench(isInLight: LightQuery = () => false) {
  const c = createComponents();
  const events = new EventBus();
  const levelled: number[] = [];
  const tick = { now: 7 };
  const progression = createProgressionActions({
    c,
    events,
    tick: () => tick.now,
    rules: RULES,
    isInLight,
    levelChanged: (eid) => levelled.push(eid),
  });
  for (const [eid, id] of [
    [1, 'ann'],
    [2, 'bo'],
  ] as const) {
    c.Player.playerId[eid] = id;
    progression.init(eid);
  }
  c.CombatProfile.xpTier[3] = 2;
  c.CombatProfile.xpTier[4] = undefined;
  return { c, events, progression, levelled, tick };
}

describe('progression actions', () => {
  it('announces each award privately with the whole progression', () => {
    const { events, progression, levelled } = bench();
    expect(progression.awardKill(1, 3, false)).toBe(40);
    expect(events.drain()).toEqual([
      {
        type: 'XP_CHANGED',
        tick: 7,
        audience: 'ann',
        entityId: 1,
        source: 'KILL',
        gained: 40,
        multiplier: 1,
        levelsGained: 0,
        progression: { xp: 40, level: 1, levelXp: 0, nextLevelXp: 100 },
      },
    ]);
    expect(levelled).toEqual([]);
  });

  it('levels up (several levels at once), announces it publicly and refreshes stats once', () => {
    const { events, progression, levelled } = bench();
    progression.awardRecruitment(1, 'LEGENDARY'); // 200 XP: level 1 → 2
    progression.awardRecruitment(1, 'LEGENDARY'); // 400 XP: level 3
    progression.awardRecruitment(1, 'LEGENDARY'); // 600 XP: level 4 (cap)
    const all = events.drain();
    expect(ofType(all, 'XP_CHANGED').map((e) => e.levelsGained)).toEqual([1, 1, 1]);
    expect(ofType(all, 'PLAYER_LEVELED_UP')).toEqual([
      { type: 'PLAYER_LEVELED_UP', tick: 7, entityId: 1, playerId: 'ann', level: 2 },
      { type: 'PLAYER_LEVELED_UP', tick: 7, entityId: 1, playerId: 'ann', level: 3 },
      { type: 'PLAYER_LEVELED_UP', tick: 7, entityId: 1, playerId: 'ann', level: 4 },
    ]);
    expect(levelled).toEqual([1, 1, 1]);
    expect(progression.perks(1)).toHaveLength(3);

    // One award can cross several thresholds: one event, one stat refresh.
    const fresh = bench();
    fresh.c.CombatProfile.xpTier[3] = 3;
    fresh.progression.awardKill(1, 3, false); // 90: still level 1
    fresh.progression.awardRecruitment(1, 'LEGENDARY'); // 290: level 3, two levels at once
    const crossed = ofType(fresh.events.drain(), 'XP_CHANGED').at(-1);
    expect(crossed).toMatchObject({ levelsGained: 2, progression: { level: 3 } });
    expect(fresh.levelled).toEqual([1]);
  });

  it('gives POI XP only the first time each player finds it', () => {
    const { progression } = bench();
    expect(progression.discoverPoi(1, 'poi:cabin-3')).toBe(30);
    expect(progression.discoverPoi(1, 'poi:cabin-3')).toBe(0);
    expect(progression.discoverPoi(2, 'poi:cabin-3')).toBe(30);
    expect(progression.discoverPoi(1, 'poi:bridge-1')).toBe(30);
    expect(progression.get(1)?.xp).toBe(60);
  });

  it('gives every listed player camp-upgrade XP, in entity order', () => {
    const { events, progression } = bench();
    expect(progression.awardCampUpgrade([2, 1], 3)).toBe(80);
    expect(events.drain().map((e) => e.audience)).toEqual(['ann', 'bo']);
    expect(progression.awardCampUpgrade([1, 2], 1)).toBe(0);
    expect(events.drain()).toEqual([]);
  });

  it('gives nothing for a victim without a tier, or to a killer that does not progress', () => {
    const { events, progression } = bench();
    expect(progression.awardKill(1, 4, true)).toBe(0);
    expect(progression.awardKill(3, 1, true)).toBe(0); // an enemy killing a player
    expect(events.drain()).toEqual([]);
  });

  it('syncs the whole progression without emitting it', () => {
    const { events, progression } = bench();
    progression.discoverPoi(2, 'poi:a');
    events.drain();
    expect(progression.sync(2)).toMatchObject({
      type: 'XP_CHANGED',
      audience: 'bo',
      source: 'SYNC',
      gained: 0,
      progression: { xp: 30, level: 1 },
    });
    expect(progression.sync(3)).toBeUndefined();
    expect(events.peek()).toEqual([]);
  });
});

describe('xp-awards system', () => {
  /** Run the system once on `tick` with the phase given, after `emitted` events. */
  function run(phase: 'DAY' | 'NIGHT', inLight: boolean, emitted: (bus: EventBus) => void) {
    const b = bench(() => inLight);
    b.tick.now = 20;
    emitted(b.events);
    const step = xpAwardsSystem.setup({
      rng: createRng('xp'),
      world: undefined as never,
      physics: undefined as never,
    });
    step({
      tick: 20,
      events: b.events,
      clock: { state: { phase } },
      progression: b.progression,
    } as unknown as SimContext);
    return ofType(b.events.drain(), 'XP_CHANGED');
  }
  const kill = (tick: number, sourceId: number | null) => (bus: EventBus) =>
    bus.emit({ type: 'ENTITY_DEFEATED', tick, entityId: 3, sourceId });

  it('credits the killer, with ×1.5 only at night outside the light', () => {
    expect(run('DAY', false, kill(20, 1))).toEqual([
      expect.objectContaining({ entityId: 1, gained: 40, multiplier: 1 }),
    ]);
    expect(run('NIGHT', false, kill(20, 1))).toEqual([
      expect.objectContaining({ entityId: 1, gained: 60, multiplier: 1.5 }),
    ]);
    expect(run('NIGHT', true, kill(20, 1))).toEqual([
      expect.objectContaining({ gained: 40, multiplier: 1 }),
    ]);
  });

  it('only reads this tick’s defeats, and skips those without a killer', () => {
    expect(run('DAY', false, kill(19, 1))).toEqual([]);
    expect(run('DAY', false, kill(20, null))).toEqual([]);
  });
});

describe('progression in the sim', () => {
  const { ATTACK_LIGHT } = INPUT_BUTTON;

  function arena(rules: ProgressionRules = RULES) {
    const sim = createSim({ seed: 'xp', mode: 'MULTIPLAYER', progression: rules });
    const eid = sim.addPlayer('p', { displayName: 'P' });
    let seq = 0;
    const step = (buttons = 0) => {
      sim.applyInput('p', {
        seq: ++seq,
        tick: sim.tick + 1,
        moveX: 0,
        moveY: 0,
        yaw: 0,
        pitch: 0,
        buttons,
      });
      sim.tickOnce();
    };
    for (let i = 0; i < 10; i++) step();
    const at = sim.getPlayerMotion('p')!;
    const enemy = (xpTier?: number) =>
      sim.spawnCombatant({
        faction: 'HOLLOW',
        position: { x: at.x, y: 0, z: at.z - 1.2 },
        yaw: Math.PI,
        healthMax: 2, // one unarmed punch
        ...(xpTier === undefined ? {} : { xpTier }),
      });
    const punch = () => {
      step(ATTACK_LIGHT);
      for (let t = 0; t < 10; t++) step();
    };
    sim.events.drain();
    return { sim, eid, enemy, punch };
  }

  it('starts players at level 1 and sends the progression on sync', () => {
    const { sim } = arena();
    expect(sim.getProgression('p')).toEqual({ xp: 0, level: 1, levelXp: 0, nextLevelXp: 100 });
    expect(sim.progressionSync('p')).toMatchObject({ type: 'XP_CHANGED', source: 'SYNC' });
    expect(sim.progressionSync('nobody')).toBeUndefined();
  });

  it('awards kill XP by tier when a player defeats an enemy (daytime: no bonus)', () => {
    const { sim, eid, enemy, punch } = arena();
    enemy(2);
    punch();
    const xp = ofType(sim.events.drain(), 'XP_CHANGED');
    expect(xp).toEqual([
      expect.objectContaining({ entityId: eid, audience: 'p', source: 'KILL', gained: 40 }),
    ]);
    expect(sim.getProgression('p')?.xp).toBe(40);
  });

  it('gives nothing for a training target without a tier', () => {
    const { sim, enemy, punch } = arena();
    enemy();
    punch();
    expect(ofType(sim.events.drain(), 'ENTITY_DEFEATED')).toHaveLength(1);
    expect(sim.getProgression('p')?.xp).toBe(0);
  });

  it('applies level perks to the player’s stats and announces them', () => {
    const { sim } = arena();
    const before = sim.getStats('p')!;
    sim.awardRecruitment('p', 'LEGENDARY'); // 200 XP → level 2: +5 stamina
    const events = sim.events.drain();
    expect(ofType(events, 'PLAYER_LEVELED_UP')).toEqual([
      expect.objectContaining({ playerId: 'p', level: 2 }),
    ]);
    expect(ofType(events, 'EQUIPMENT_CHANGED')).toEqual([
      expect.objectContaining({ reason: 'STATS', audience: 'p' }),
    ]);
    expect(sim.getStats('p')!.STAMINA_MAX).toBe(before.STAMINA_MAX + 5);
  });

  it('exposes hooks for POI discovery and camp upgrades', () => {
    const { sim } = arena();
    sim.addPlayer('q', { displayName: 'Q' });
    expect(sim.discoverPoi('p', 'poi:7')).toBe(30);
    expect(sim.discoverPoi('p', 'poi:7')).toBe(0);
    expect(sim.awardCampUpgrade(2)).toBe(50);
    expect(sim.getProgression('p')?.xp).toBe(80);
    expect(sim.getProgression('q')?.xp).toBe(50);
    expect(sim.discoverPoi('nobody', 'poi:7')).toBe(0);
  });

  it('runs on the content’s progression by default', () => {
    const sim = createSim({ seed: 'xp', mode: 'SINGLE_PLAYER' });
    sim.addPlayer('p', { displayName: 'P' });
    expect(sim.getProgression('p')?.level).toBe(1);
    const names = sim.systemNames;
    expect(names.indexOf('xp-awards')).toBeGreaterThan(names.indexOf('combat-hits'));
  });
});
