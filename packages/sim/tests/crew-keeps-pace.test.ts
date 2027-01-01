import { loadGameContent } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';
import { startStateForScenario } from '../src/start/start-state';

/*
 * A crew never slows its owner down (#465): an owner who plays like a person (a pause of 0.6 s
 * before the first swing once within 1.6 m, 0.4 s after each attack is over, every fourth swing
 * 90 degrees wide, no dodging) kills one Hollowed by day, or three at night, no slower on average
 * with the midway or endgame start's own crew than alone, over 10 seeds; and the crew does 25 to
 * 50 % of the damage. A guardian that held a foe by backing away from it once dragged the fight up
 * the trail, its owner walking after it: 9.6 s with the crew against 6.8 s alone.
 */

const CONTENT = loadGameContent();
const ticks = (seconds: number) => Math.round(seconds * SERVER_TICK_HZ);

function fight(scenario: string, crewOn: boolean, n: number, night: boolean) {
  const sim = createSim({
    seed: `crew-keeps-pace-${n}`,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    start: {
      ...startStateForScenario(CONTENT, scenario, 'a', { crew: crewOn })!,
      ...(night ? { phase: 'NIGHT' as const } : {}),
    },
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
  // The crew comes out and takes its places.
  for (let i = 0; i < ticks(3); i++) step(0, 0, 0);
  const crew = new Set(sim.crewBodies().map((b) => b.eid));
  const me = sim.playerEntity('a')!;
  const a = (n * 2 * Math.PI) / 10;
  const foes = Array.from({ length: night ? 3 : 1 }, (_, k) =>
    sim.spawnEnemy(
      'enemy.hollowed',
      { x: 60 + Math.sin(a + k * 2.1) * (2 + k * 2), z: 3 - Math.cos(a + k * 2.1) * 2 },
      0,
    ),
  );
  const alive = () => foes.filter((x) => (sim.getCombatant(x)?.health ?? 0) > 0);
  const done = { owner: 0, crew: 0 };
  let reachSince = -1;
  let nextAt = -1;
  let swings = 0;
  let t = 0;
  for (; t < ticks(60) && alive().length > 0; t++) {
    const h = alive()[0]!;
    const snap = sim.snapshot().entities;
    const p = snap[me]?.transform;
    const e = snap[h]?.transform;
    let moveY = 0;
    let yaw = 0;
    let buttons = 0;
    if (p && e) {
      yaw = Math.atan2(-(e.x - p.x), -(e.z - p.z));
      if (Math.hypot(e.x - p.x, e.z - p.z) > 1.6) {
        moveY = 1;
        reachSince = -1;
      } else {
        if (reachSince < 0) reachSince = t;
        if (t - reachSince >= ticks(0.6) && t >= nextAt) {
          buttons = INPUT_BUTTON.ATTACK_LIGHT;
          if (++swings % 4 === 0) yaw += Math.PI / 2;
          // Until its attack starts; then until 0.4 s after it is over.
          nextAt = t + ticks(1);
        }
      }
    }
    for (const ev of step(moveY, yaw, buttons)) {
      if (ev.type === 'ATTACK_STARTED' && ev.entityId === me)
        nextAt = t + ticks((ev.windupMs + ev.activeMs + ev.recoveryMs) / 1000 + 0.4);
      if (ev.type !== 'ENTITY_DAMAGED' || !foes.includes(ev.entityId) || ev.amount <= 0) continue;
      if (ev.sourceId === me) done.owner += ev.amount;
      else if (ev.sourceId !== null && crew.has(ev.sourceId)) done.crew += ev.amount;
    }
  }
  expect(alive()).toEqual([]);
  return { seconds: t / SERVER_TICK_HZ, share: done.crew / (done.crew + done.owner) };
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

describe('a crew never slows its owner down (#465)', () => {
  for (const scenario of ['start-scenario.midway', 'start-scenario.endgame']) {
    for (const night of [false, true]) {
      it(`${scenario}, ${night ? 'night, three Hollowed' : 'day, one Hollowed'}: no slower with the crew than alone; it does 25 to 50 % of the damage`, () => {
        const withCrew = Array.from({ length: 10 }, (_, n) => fight(scenario, true, n, night));
        const alone = Array.from({ length: 10 }, (_, n) => fight(scenario, false, n, night));
        expect(mean(withCrew.map((f) => f.seconds))).toBeLessThanOrEqual(
          mean(alone.map((f) => f.seconds)),
        );
        const share = mean(withCrew.map((f) => f.share));
        // 25 %, was 30 %: a deliberate change of rule (#465, crew pace), not a slip. Each dog waits
        // its turn, and the player's blow opens it. Measured at midway, night, three Hollowed:
        // 32.0 % before, 26.7 % after.
        expect(share).toBeGreaterThanOrEqual(0.25);
        expect(share).toBeLessThanOrEqual(0.5);
      });
    }
  }
});
