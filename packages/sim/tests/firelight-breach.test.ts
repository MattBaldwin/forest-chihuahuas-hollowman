import { EnemyType, loadGameContent, MarkRulesType } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ, type SimEvent } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { describe, expect, it } from 'vitest';
import { createBreachNights, type BreachRules } from '../src/mark/breach-nights';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';
import { startStateForScenario, type GameStartState } from '../src/start/start-state';

/**
 * The strong kind in the firelight (#482; the owner: "only really strong monsters can rush into
 * the firelight"). No kind in the game carries `entersFirelight` yet (the supervisor, (c): which
 * monster is the owner's choice), so these tests bring their own: a big Hollowed.
 */

const BRUTE = 'enemy.test-brute';
const BASE = loadGameContent();
const HOLLOWED = BASE.require(EnemyType, 'enemy.hollowed');
const CONTENT = loadGameContent().register([
  EnemyType.define({
    id: BRUTE,
    name: 'Test Brute',
    model: HOLLOWED.model,
    healthMax: 160,
    // Its heavy blow (the claws' ×2.2) a third of a player's health.
    stats: { DAMAGE: 15 },
    moveset: HOLLOWED.moveset,
    xpTier: 3,
    goreProfile: HOLLOWED.goreProfile,
    walkSpeed: 1.2,
    runSpeed: 5.2,
    fearsFire: true,
    entersFirelight: {},
    ai: { temperament: 'HUNTER', leashRadius: 60, attackCooldownMs: 900 },
    perception: { sightRange: 25, sightHalfAngleDegrees: 80, awarenessRise: 3 },
    light: { kind: 'NONE' },
  }),
]);
const RULE = CONTENT.require(EnemyType, BRUTE).entersFirelight!;
const SHIPPED = { ...BASE.all(MarkRulesType)[0]!.waves.breaches };
const BREACHES = CONTENT.all(MarkRulesType)[0]!.waves.breaches;
// Every charge the night may have happens, in these tests (the chance is the schedule's own test).
(BREACHES as { chance: number }).chance = 1;
const ticks = (s: number) => Math.round(s * SERVER_TICK_HZ);

type Breach = Extract<SimEvent, { type: 'FIRELIGHT_BREACH' }>;

/** Night `night`, she by the fire with a stick, a brute `out` metres past the light's edge. */
function byTheFire(o: {
  night: number;
  seed?: string;
  fuel?: number;
  brutes?: number;
  bearing?: number;
  crew?: boolean;
  out?: number;
}) {
  const base = startStateForScenario(CONTENT, 'start-scenario.scratch', 'a', {
    crew: o.crew ?? false,
  })!;
  const start: GameStartState = {
    ...base,
    day: o.night,
    phase: 'DAY',
    players: { a: { ...base.players!.a!, equipped: ['item.stick'] } },
  };
  const sim = createSim({
    seed: o.seed ?? 'breach',
    mode: 'SINGLE_PLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    start,
    campfireOn: true,
    nightWavesOn: true,
    downedRulesOn: true,
    crewInWorld: o.crew ?? false,
  });
  sim.addPlayer('a', { displayName: 'A' });
  const me = sim.playerEntity('a')!;
  sim.skipToPhase('NIGHT');
  const fire = sim.campfire!;
  fire.setFuel((o.fuel ?? 1) * fire.state().fuelMax);
  const events: SimEvent[] = [];
  let seq = 0;
  const step = (moveY = 0, yaw = 0, buttons = 0, moveX = 0) => {
    sim.applyInput('a', {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX,
      moveY,
      yaw,
      pitch: 0,
      buttons,
    });
    // Kept fed at its share (the owner feeding it).
    if (o.fuel !== undefined) fire.setFuel(o.fuel * fire.state().fuelMax);
    sim.tickOnce();
    events.push(...sim.events.drain());
  };
  // Let the fire's light settle at its fuel.
  for (let i = 0; i < ticks(3); i++) step();
  const f = fire.state();
  const m = sim.getPlayerMotion('a')!;
  sim.setPlayerMotion('a', { ...m, x: f.x, z: f.z + 2, vx: 0, vy: 0, vz: 0 });
  step();
  const zone = () => sim.campfire!.state();
  const brutes = Array.from({ length: o.brutes ?? 1 }, (_, k) => {
    const a = Math.PI * (0.1 + 0.8 * k) + (o.bearing ?? 0);
    const r = zone().safeRadius + (o.out ?? 4);
    return sim.spawnEnemy(
      BRUTE,
      { x: f.x + Math.sin(a) * r, z: f.z + Math.cos(a) * r },
      a + Math.PI,
    );
  });
  return { sim, me, events, step, zone, brutes, fire: f };
}

const breaches = (events: readonly SimEvent[]) =>
  events.filter((e): e is Breach => e.type === 'FIRELIGHT_BREACH');

describe('the strong kind in the firelight (#482)', () => {
  it('no kind in the game carries it yet, the Hollowman least of all', () => {
    const shipped = BASE.all(EnemyType).filter((d) => d.entersFirelight !== undefined);
    expect(shipped.map((d) => d.id)).toEqual([]);
  });

  it('announced at the edge, it comes in, strikes once, hard, and goes out again, burning', () => {
    const w = byTheFire({ night: 2 });
    const brute = w.brutes[0]!;
    let announced: Breach | undefined;
    for (let i = 0; i < ticks(240) && !breaches(w.events).some((e) => e.stage === 'LEFT'); i++) {
      w.step();
      announced ??= breaches(w.events).find((e) => e.stage === 'ANNOUNCED');
    }
    const seen = breaches(w.events);
    expect(seen.map((e) => e.stage)).toEqual(['ANNOUNCED', 'ENTERED', 'LEFT']);
    const [a, e, l] = seen as [Breach, Breach, Breach];
    expect(a).toMatchObject({
      entityId: brute,
      enemyId: BRUTE,
      targetId: w.me,
      inMs: RULE.announceMs,
    });
    // Its place goes with it, for a cue with its back to the player's view.
    expect(Number.isFinite(a.position.x) && Number.isFinite(a.position.z)).toBe(true);
    expect(e.tick - a.tick).toBeGreaterThanOrEqual(ticks(RULE.announceMs / 1000));
    // Not in the night's first seconds.
    expect(a.tick / SERVER_TICK_HZ).toBeGreaterThan(BREACHES.notFirstSeconds);
    const inside = w.events.filter((x) => x.tick >= e.tick && x.tick <= l.tick);
    const blows = inside.filter((x) => x.type === 'ATTACK_STARTED' && x.entityId === brute);
    expect(blows.length).toBe(1);
    expect(blows[0]).toMatchObject({ attack: 'HEAVY' });
    const burnt = w.events.filter(
      (x) => x.type === 'ENTITY_DAMAGED' && x.entityId === brute && x.damageType === 'FIRE',
    );
    expect(burnt.length).toBeGreaterThan(0);
    // Out: past the light's keep-out.
    const p = w.sim.snapshot().entities[brute]!.transform!;
    expect(Math.hypot(p.x - w.fire.x, p.z - w.fire.z)).toBeGreaterThan(w.zone().safeRadius);
  }, 60_000);

  it('never on night one', () => {
    const w = byTheFire({ night: 1 });
    for (let i = 0; i < ticks(200); i++) w.step();
    expect(breaches(w.events)).toEqual([]);
  }, 60_000);

  it('one at a time, and no more a night than the night allows: one on nights 2–4, two after', () => {
    for (const [night, most] of [
      [3, BREACHES.earlyMost],
      [5, BREACHES.laterMost],
    ] as const) {
      const w = byTheFire({ night, brutes: 2 });
      let n = 0;
      for (; n < ticks(1800) && w.sim.phase === 'NIGHT'; n++) w.step();
      const seen = breaches(w.events);
      const announced = seen.filter((e) => e.stage === 'ANNOUNCED');
      expect(announced.length, `night ${night}`).toBe(most);
      // Each over before the next is announced, and the gap kept.
      for (let i = 1; i < announced.length; i++) {
        const left = seen.filter((e) => e.stage === 'LEFT' && e.tick <= announced[i]!.tick);
        expect(left.length, `night ${night}`).toBe(i);
        expect(announced[i]!.tick - announced[i - 1]!.tick).toBeGreaterThanOrEqual(
          ticks(BREACHES.gapSeconds),
        );
      }
      // Never in its last seconds.
      for (const a of announced) expect((n - a.tick) / SERVER_TICK_HZ).toBeGreaterThan(0);
    }
  }, 300_000);

  it('a low fire burns it less, as the light is less', () => {
    const burnt = (fuel: number) => {
      const w = byTheFire({ night: 2, fuel });
      for (let i = 0; i < ticks(240) && !breaches(w.events).some((e) => e.stage === 'LEFT'); i++)
        w.step();
      const e = breaches(w.events).find((x) => x.stage === 'ENTERED')!;
      const l = breaches(w.events).find((x) => x.stage === 'LEFT')!;
      const fire = w.events.filter(
        (x) => x.type === 'ENTITY_DAMAGED' && x.entityId === w.brutes[0] && x.damageType === 'FIRE',
      );
      const total = fire.reduce((t, x) => t + (x.type === 'ENTITY_DAMAGED' ? x.amount : 0), 0);
      return total / Math.max(1, (l.tick - e.tick) / SERVER_TICK_HZ);
    };
    const full = burnt(1);
    const low = burnt(0.15);
    expect(full).toBeGreaterThan(0);
    expect(low).toBeLessThan(full);
  }, 120_000);
});

describe('the night decides when (#482, `waves.breaches`)', () => {
  /** A night of `seconds`, nobody down, one always ready to charge; what the schedule sends in. */
  function night(o: {
    n: number;
    seed: string;
    rules?: Partial<BreachRules>;
    seconds?: number;
    mercyAt?: number;
  }) {
    const rules: BreachRules = { ...SHIPPED, ...o.rules };
    const seconds = o.seconds ?? 300;
    let tick = 0;
    let on: number | null = null;
    let onUntil = 0;
    const started: number[] = [];
    const s = createBreachNights({
      rules,
      rng: createRng(o.seed),
      dt: 1 / SERVER_TICK_HZ,
      phase: () => (tick < ticks(seconds) ? 'NIGHT' : 'DAY'),
      night: () => o.n,
      nightSeconds: () => ({ since: tick / SERVER_TICK_HZ, left: seconds - tick / SERVER_TICK_HZ }),
      mercy: () => o.mercyAt !== undefined && Math.abs(tick / SERVER_TICK_HZ - o.mercyAt) < 0.5,
      breachers: () => [{ eid: 7, target: 1 }],
      startBreach: () => {
        started.push(tick / SERVER_TICK_HZ);
        on = 7;
        onUntil = tick + ticks(8);
      },
      breaching: () => (on !== null && tick < onUntil ? on : null),
    });
    for (; tick < ticks(seconds) + 5; tick++) s.tick(tick);
    return started;
  }

  it('rare: some nights none, never more than the night allows', () => {
    const counts = (n: number) =>
      Array.from({ length: 40 }, (_, k) => night({ n, seed: `chance-${n}-${k}` }).length);
    const early = counts(3);
    const later = counts(6);
    expect(Math.max(...early)).toBeLessThanOrEqual(BREACHES.earlyMost);
    expect(Math.max(...later)).toBeLessThanOrEqual(BREACHES.laterMost);
    expect(early.filter((c) => c === 0).length).toBeGreaterThan(0);
    expect(early.filter((c) => c > 0).length).toBeGreaterThan(0);
  });

  it('never in the first or last seconds of the night, nor soon after a mercy', () => {
    const sure = { chance: 1 };
    for (let k = 0; k < 30; k++) {
      for (const at of night({ n: 6, seed: `window-${k}`, rules: sure })) {
        expect(at).toBeGreaterThanOrEqual(BREACHES.notFirstSeconds);
        expect(at).toBeLessThanOrEqual(300 - BREACHES.notLastSeconds);
      }
      const mercyAt = 100;
      for (const at of night({ n: 6, seed: `mercy-${k}`, rules: sure, mercyAt }))
        expect(at < mercyAt || at >= mercyAt + BREACHES.afterMercySeconds).toBe(true);
    }
  });
});

type Answer = 'stands' | 'blocks' | 'dodges';
/**
 * One charge at her by the fire, awake with a stick at full health: she `stands` (does nothing
 * but face it), `blocks` (holds block from the warning on, facing it) or `dodges` (to the side as
 * its blow winds up). What she loses, and what the fire does to it.
 */
function charge(answer: Answer, n: number, fuel = 1, crew = false) {
  const w = byTheFire({
    night: 2,
    seed: `fair-${n}`,
    fuel,
    bearing: (n * 2 * Math.PI) / 10,
    crew,
  });
  const brute = w.brutes[0]!;
  const full = w.sim.getCombatant(w.me)!.health;
  let dodged = false;
  let on = false;
  for (let i = 0; i < ticks(300) && !breaches(w.events).some((e) => e.stage === 'LEFT'); i++) {
    on ||= breaches(w.events).some((e) => e.stage === 'ANNOUNCED');
    const snap = w.sim.snapshot().entities;
    const p = snap[w.me]?.transform;
    const b = snap[brute]?.transform;
    let yaw = 0;
    let buttons = 0;
    let moveX = 0;
    if (on && p && b) {
      yaw = Math.atan2(-(b.x - p.x), -(b.z - p.z));
      const gap = Math.hypot(b.x - p.x, b.z - p.z);
      if (answer === 'blocks') buttons = INPUT_BUTTON.BLOCK;
      const winding = w.sim.getCombatant(brute)?.phase === 'WINDUP';
      if (answer === 'dodges' && !dodged && winding && gap < 4) {
        buttons = INPUT_BUTTON.DODGE;
        moveX = 1;
        dodged = true;
      }
    }
    w.step(0, yaw, buttons, moveX);
  }
  const left = breaches(w.events).some((e) => e.stage === 'LEFT');
  const burnt = w.events
    .filter((x) => x.type === 'ENTITY_DAMAGED' && x.entityId === brute && x.damageType === 'FIRE')
    .reduce((t, x) => t + (x.type === 'ENTITY_DAMAGED' ? x.amount : 0), 0);
  const crewIds = new Set(w.sim.crewBodies().map((b) => b.eid));
  const struck = w.events.filter(
    (x) => x.type === 'ENTITY_DAMAGED' && x.sourceId === brute && x.damageType !== 'FIRE',
  );
  return {
    /** Whom its blow struck: her, or one of her crew. */
    onHer: struck.some((x) => x.type === 'ENTITY_DAMAGED' && x.entityId === w.me),
    onCrew: struck.some((x) => x.type === 'ENTITY_DAMAGED' && crewIds.has(x.entityId)),
    crew: crewIds.size,
    left,
    lost: 1 - w.sim.getCombatant(w.me)!.health / full,
    burnt,
    died: (w.sim.getCombatant(brute)?.health ?? 0) <= 0,
  };
}

describe('fair (#482): one charge at a player awake by the fire', () => {
  const SEEDS = 10;
  const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const rows = new Map<string, ReturnType<typeof charge>[]>();
  const row = (name: string, f: (n: number) => ReturnType<typeof charge>) => {
    const r = rows.get(name) ?? Array.from({ length: SEEDS }, (_, n) => f(n));
    rows.set(name, r);
    if (process.env.BREACH_TABLE)
      console.log(
        'BREACH',
        name,
        JSON.stringify({
          lost: r.map((x) => +x.lost.toFixed(2)),
          burnt: +mean(r.map((x) => x.burnt)).toFixed(1),
          died: r.filter((x) => x.died).length,
          onHer: r.filter((x) => x.onHer).length,
          onCrew: r.filter((x) => x.onCrew).length,
        }),
      );
    return r;
  };

  it('standing there she loses at most about a third', () => {
    const r = row('stands', (n) => charge('stands', n));
    for (const x of r) expect(x.left || x.died).toBe(true);
    expect(Math.max(...r.map((x) => x.lost))).toBeLessThanOrEqual(0.36);
  }, 300_000);

  it('a block or a dodge after the warning saves most of it', () => {
    const stands = mean(row('stands', (n) => charge('stands', n)).map((x) => x.lost));
    for (const answer of ['blocks', 'dodges'] as const) {
      const r = row(answer, (n) => charge(answer, n));
      expect(mean(r.map((x) => x.lost)), answer).toBeLessThanOrEqual(stands / 2);
    }
  }, 600_000);

  it('a low fire (15 %) burns it less, as the light is less', () => {
    const full = mean(row('stands', (n) => charge('stands', n)).map((x) => x.burnt));
    const low = mean(
      row('stands, fire at 15 %', (n) => charge('stands', n, 0.15)).map((x) => x.burnt),
    );
    expect(low).toBeLessThan(full);
  }, 300_000);

  it('with her crew beside her it is still she it strikes, and they do not stand in its way for free', () => {
    const r = row('stands, crew beside her', (n) => charge('stands', n, 1, true));
    for (const x of r) expect(x.crew).toBeGreaterThan(0);
    expect(r.filter((x) => x.onHer).length).toBeGreaterThanOrEqual(8);
  }, 300_000);
});
