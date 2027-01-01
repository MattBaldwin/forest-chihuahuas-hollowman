import { loadGameContent } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';
import { startStateForScenario } from '../src/start/start-state';

/*
 * The owner is never left standing alone while his crew fights (#465, "frenetic and scary"; the
 * foes go for the player first). Three Hollowed placed 14 m ahead of an owner who stands where he is
 * and swings every 4 s: without the rule the foes fought his dogs and left him alone for seconds at
 * a time. A lull is a moment of the fight with no foe within 4 m of him and none coming at him
 * (after him, and nearer than a tick before). No lull may last longer than 1.5 s.
 */

const CONTENT = loadGameContent();
const ticks = (s: number) => Math.round(s * SERVER_TICK_HZ);
const LONGEST_LULL = 1.5;

function longestLull(scenario: string, n: number): { longest: number; won: boolean } {
  const sim = createSim({
    seed: `crew-never-alone-${n}`,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    start: startStateForScenario(CONTENT, scenario, 'a', { crew: true })!,
    crewInWorld: true,
  });
  sim.addPlayer('a', { displayName: 'A' });
  const m0 = sim.getPlayerMotion('a')!;
  sim.setPlayerMotion('a', { ...m0, x: 60, z: 10, yaw: 0, vx: 0, vy: 0, vz: 0 });
  let seq = 0;
  const step = (yaw: number, buttons: number) => {
    sim.applyInput('a', {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw,
      pitch: 0,
      buttons,
    });
    sim.tickOnce();
    sim.events.drain();
  };
  for (let i = 0; i < ticks(3); i++) step(0, 0);
  const me = sim.playerEntity('a')!;
  // 14 m ahead, and 14.5 m ahead 2.4 m to either side (yaw 0 looks along -z).
  const hs = [
    { x: 60, z: -4 },
    { x: 62.4, z: -4.5 },
    { x: 57.6, z: -4.5 },
  ].map((at) => sim.spawnEnemy('enemy.hollowed', at, 0)!);
  const alive = () => hs.filter((h) => (sim.getCombatant(h)?.health ?? 0) > 0);
  const was = new Map<number, number>();
  let on = false;
  let run = 0;
  let longest = 0;
  let nextAt = 0;
  for (let t = 0; t < ticks(60); t++) {
    const left = alive();
    if (left.length === 0) return { longest: longest / SERVER_TICK_HZ, won: true };
    if ((sim.getCombatant(me)?.health ?? 0) <= 0) break;
    const snap = sim.snapshot().entities;
    const p = snap[me]!.transform!;
    const gaps = left.map((h) => {
      const q = snap[h]!.transform!;
      return { h, d: Math.hypot(q.x - p.x, q.z - p.z), q };
    });
    const nearest = gaps.reduce((a, b) => (b.d < a.d ? b : a));
    const yaw = Math.atan2(-(nearest.q.x - p.x), -(nearest.q.z - p.z));
    let buttons = 0;
    if (t >= nextAt) {
      buttons = INPUT_BUTTON.ATTACK_LIGHT;
      nextAt = t + ticks(4);
    }
    const ais = left.map((h) => sim.getAi(h));
    if (!on) on = ais.some((a) => a?.state === 'CHASE' || a?.state === 'ATTACK');
    if (on) {
      const onHim = gaps.some(({ h, d }, i) => {
        const a = ais[i];
        const coming =
          a?.target === me &&
          (a.state === 'CHASE' || a.state === 'ATTACK') &&
          d < (was.get(h) ?? Infinity) - 1e-4;
        return d <= 4 || coming;
      });
      run = onHim ? 0 : run + 1;
      longest = Math.max(longest, run);
    }
    for (const { h, d } of gaps) was.set(h, d);
    step(yaw, buttons);
  }
  return { longest: longest / SERVER_TICK_HZ, won: false };
}

describe('the owner is never left alone in his crew’s fight (#465)', () => {
  for (const scenario of ['start-scenario.endgame', 'start-scenario.midway']) {
    // One fight per case, so a slow machine runs each in time.
    it.each([0, 1, 2, 3, 4])(
      `${scenario}, an owner who stands and swings every 4 s: no lull longer than ${LONGEST_LULL} s (fight %i)`,
      (n) => {
        const f = longestLull(scenario, n);
        expect(f.won).toBe(true);
        expect(f.longest).toBeLessThanOrEqual(LONGEST_LULL);
      },
    );
  }
});
