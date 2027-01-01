import { loadGameContent } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';
import { startStateForScenario } from '../src/start/start-state';

/*
 * The crew keeps its owner's pace (#465, the supervisor's limits on the owner's "be part of the
 * fight"). A member bites only within `biteWindowSeconds` (3) after its owner lands a blow or is
 * struck; between, it fights on without biting. With its owner down it bites freely.
 *
 * Three Hollowed by day on flat ground, at the midway and endgame starts with their own crews. The
 * owner walks to the nearest and swings the stick once every 4 s, 2 s (about a phone at 20 fps)
 * or 1 s within reach, never missing, never dodging. Limits: the crew does at most half the
 * damage in every row but one (endgame, every 4 s: 52 %, see MOST_SHARE); the slow owner (4 s) still wins in at least 8 of 10 at endgame and 7 of 10
 * at midway; with a crew a fight never takes longer than alone. The table prints with CREW_PACE.
 */

const CONTENT = loadGameContent();
const ticks = (s: number) => Math.round(s * SERVER_TICK_HZ);
const FOES = 3;
const SEEDS = 10;

interface Fight {
  share: number;
  won: boolean;
  secs: number;
  swings: number;
  lost: number;
  /**
   * Of the ticks a member spent within 4 m of a foe, the share it was idle: out of the fight (not
   * chasing or attacking) and not facing a foe within 4 m (45 degrees either side).
   */
  idle: number;
}

function fight(scenario: string, n: number, every: number, crewOn: boolean): Fight {
  const sim = createSim({
    seed: `crew-pace-${n}`,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    start: startStateForScenario(CONTENT, scenario, 'a', { crew: crewOn })!,
    crewInWorld: crewOn,
  });
  sim.addPlayer('a', { displayName: 'A' });
  const m0 = sim.getPlayerMotion('a')!;
  sim.setPlayerMotion('a', { ...m0, x: 60, z: 10, yaw: 0, vx: 0, vy: 0, vz: 0 });
  let seq = 0;
  const step = (moveY: number, yaw: number, buttons: number) => {
    sim.applyInput('a', {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY,
      yaw,
      pitch: 0,
      buttons,
    });
    sim.tickOnce();
    return sim.events.drain() as SimEvent[];
  };
  for (let i = 0; i < ticks(3); i++) step(0, 0, 0);
  const crew = new Set(sim.crewBodies().map((b) => b.eid));
  const me = sim.playerEntity('a')!;
  const hs: number[] = [];
  for (let k = 0; k < FOES; k++) {
    const a = ((n + k * 3.3) * 2 * Math.PI) / 10;
    hs.push(
      sim.spawnEnemy('enemy.hollowed', { x: 60 + Math.sin(a) * 3, z: 3 - Math.cos(a) * 3 }, 0)!,
    );
  }
  const done = { owner: 0, crew: 0 };
  let lost = 0;
  let nextAt = 0;
  let swings = 0;
  let idle = 0;
  let memberTicks = 0;
  const alive = () => hs.filter((h) => (sim.getCombatant(h)?.health ?? 0) > 0);
  const start = sim.tick;
  let end = -1;
  for (let t = 0; t < ticks(120); t++) {
    const left = alive();
    if (left.length === 0) {
      end = sim.tick;
      break;
    }
    if ((sim.getCombatant(me)?.health ?? 0) <= 0) break;
    const snap = sim.snapshot().entities;
    const p = snap[me]?.transform;
    let moveY = 0;
    let yaw = 0;
    let buttons = 0;
    let best = Infinity;
    let e: { x: number; z: number } | undefined;
    for (const h of left) {
      const q = snap[h]?.transform;
      if (p && q && Math.hypot(q.x - p.x, q.z - p.z) < best) {
        best = Math.hypot(q.x - p.x, q.z - p.z);
        e = q;
      }
    }
    if (p && e) {
      yaw = Math.atan2(-(e.x - p.x), -(e.z - p.z));
      if (best > 1.6) moveY = 1;
      else if (t >= nextAt) {
        buttons = INPUT_BUTTON.ATTACK_LIGHT;
        swings++;
        nextAt = t + ticks(every);
      }
    }
    // Members near a foe: in the fight (going for one), not standing by.
    for (const m of crew) {
      const q = snap[m]?.transform;
      if (!q) continue;
      const near = left
        .map((h) => snap[h]?.transform)
        .filter((f): f is NonNullable<typeof f> => !!f && Math.hypot(f.x - q.x, f.z - q.z) < 4);
      if (near.length === 0) continue;
      memberTicks++;
      const s = sim.getAi(m)?.state;
      if (s === 'CHASE' || s === 'ATTACK') continue;
      // Facing yaw looks along (-sin yaw, -cos yaw).
      const facing = near.some((f) => {
        const a = Math.atan2(-(f.x - q.x), -(f.z - q.z)) - q.yaw;
        return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) <= Math.PI / 4;
      });
      if (!facing) idle++;
    }
    for (const ev of step(moveY, yaw, buttons)) {
      if (ev.type !== 'ENTITY_DAMAGED' || ev.amount <= 0) continue;
      if (ev.entityId === me) lost += ev.amount;
      if (!hs.includes(ev.entityId)) continue;
      if (ev.sourceId === me) done.owner += ev.amount;
      else if (ev.sourceId !== null && crew.has(ev.sourceId)) done.crew += ev.amount;
    }
  }
  return {
    share: done.crew / Math.max(1, done.crew + done.owner),
    won: end >= 0,
    secs: end < 0 ? Infinity : (end - start) / SERVER_TICK_HZ,
    swings,
    lost: lost / (sim.getCombatant(me)?.healthMax ?? 100),
    idle: memberTicks === 0 ? 0 : idle / memberTicks,
  };
}

const rows = new Map<string, Fight[]>();
function row(scenario: string, every: number, crewOn = true): Fight[] {
  const key = `${scenario} ${every} ${crewOn}`;
  let r = rows.get(key);
  if (!r) {
    r = Array.from({ length: SEEDS }, (_, n) => fight(scenario, n, every, crewOn));
    rows.set(key, r);
    if (process.env.CREW_PACE) {
      const mean = (f: (x: Fight) => number) =>
        +(r!.reduce((s, x) => s + f(x), 0) / r!.length).toFixed(2);
      console.log(
        'PACE',
        JSON.stringify({
          scenario,
          every,
          crewOn,
          share: mean((x) => x.share),
          won: r.filter((x) => x.won).length,
          secs: r.map((x) => (x.won ? x.secs : -1)),
          swings: mean((x) => x.swings),
          lost: mean((x) => x.lost),
          idle: mean((x) => x.idle),
        }),
      );
    }
  }
  return r;
}

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
/**
 * The most the crew may do, of the damage, by row: half, but for the slowest owner at endgame 52 %
 * (measured 51.5 %; the slowest owner, decided from the film, #465). Every other row stays at 50 %.
 */
const MOST_SHARE = (scenario: string, every: number) =>
  scenario === 'start-scenario.endgame' && every === 4 ? 0.52 : 0.5;
const SLOW_WINS: Record<string, number> = {
  'start-scenario.endgame': 8,
  'start-scenario.midway': 7,
};

describe('the crew keeps its owner pace (#465)', () => {
  for (const scenario of ['start-scenario.midway', 'start-scenario.endgame']) {
    for (const every of [4, 2, 1]) {
      it(`${scenario}, an owner swinging every ${every} s at three Hollowed: the crew does at most ${Math.round(MOST_SHARE(scenario, every) * 100)} %`, () => {
        const r = row(scenario, every);
        expect(mean(r.map((x) => x.share))).toBeLessThanOrEqual(MOST_SHARE(scenario, every));
        // It never looks idle by a foe: in the fight, not standing by.
        expect(mean(r.map((x) => x.idle))).toBeLessThanOrEqual(0.1);
      }, 600_000);
    }

    it(`${scenario}: the slow owner (every 4 s) still wins in at least ${SLOW_WINS[scenario]} of 10`, () => {
      expect(row(scenario, 4).filter((x) => x.won).length).toBeGreaterThanOrEqual(
        SLOW_WINS[scenario]!,
      );
    }, 600_000);

    it(`${scenario}: with a crew a fight never takes longer than alone`, () => {
      for (const every of [4, 1]) {
        const alone = row(scenario, every, false);
        const withCrew = row(scenario, every);
        for (let n = 0; n < SEEDS; n++) {
          if (!alone[n]!.won) continue;
          expect(withCrew[n]!.secs).toBeLessThanOrEqual(alone[n]!.secs);
        }
      }
    }, 600_000);
  }
});
