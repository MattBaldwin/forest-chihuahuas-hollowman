import { EnemyType, loadGameContent } from '@fch/content';
import { SERVER_TICK_HZ } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';
import { startStateForScenario, type GameStartState } from '../src/start/start-state';

/*
 * #486: a Rattler keeps out of firelight, but a flashlight's beam is no safe ground. In the beam it
 * flinches aside for a moment (at most once in a while), and comes on from outside it; a pack
 * splits round the beam to both sides. All from its content (`light.beams`).
 */

const CONTENT = loadGameContent();
const RATTLER = 'enemy.rattler';
const BEAMS = (() => {
  const l = CONTENT.require(EnemyType, RATTLER).light;
  if (l.kind !== 'AVOID' || !l.beams) throw new Error('the Rattler flinches from beams');
  return l.beams;
})();
const ticks = (s: number) => Math.round(s * SERVER_TICK_HZ);

function setup(seed: string) {
  const base = startStateForScenario(CONTENT, 'start-scenario.scratch', 'a')!;
  const start: GameStartState = { ...base, day: 2, phase: 'NIGHT' };
  const sim = createSim({
    seed,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    start,
  });
  sim.addPlayer('a', { displayName: 'A' });
  const m0 = sim.getPlayerMotion('a')!;
  // Facing -z (yaw 0), well away from the fire.
  sim.setPlayerMotion('a', { ...m0, x: 60, z: 10, yaw: 0, vx: 0, vy: 0, vz: 0 });
  let seq = 0;
  const hold = () => {
    sim.applyInput('a', {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons: 0,
    });
    sim.tickOnce();
    sim.events.drain();
  };
  for (let i = 0; i < ticks(1); i++) hold();
  return { sim, hold };
}

describe('a Rattler and the beam (#486)', () => {
  it('flinches aside in the beam, briefly, then comes on; not again for a while', () => {
    const { sim, hold } = setup('beam-1');
    expect(sim.handleIntent('a', { type: 'TOGGLE_FLASHLIGHT', on: true })).toEqual({ ok: true });
    // Square in the beam, 7 m ahead of her.
    const r = sim.spawnEnemy(RATTLER, { x: 60, z: 3 }, Math.PI);
    const states: string[] = [];
    for (let i = 0; i < ticks(6); i++) {
      hold();
      states.push(sim.getAi(r)!.state);
    }
    const first = states.indexOf('FLINCH');
    expect(first).toBeGreaterThanOrEqual(0);
    let len = 0;
    while (states[first + len] === 'FLINCH') len++;
    expect(len).toBeLessThanOrEqual(ticks(BEAMS.flinchMs / 1000) + 1);
    // Not in flinch again before `againMs` has passed since the last one ended.
    const again = states.indexOf('FLINCH', first + len);
    if (again >= 0)
      expect(again - (first + len)).toBeGreaterThanOrEqual(ticks(BEAMS.againMs / 1000) - 1);
    // It does not flee the beam: it is after her, and reaches her.
    expect(states).not.toContain('FLEE');
  });

  it('is never held off by the beam: it reaches her inside a few seconds', () => {
    for (const seed of ['b1', 'b2', 'b3']) {
      const { sim, hold } = setup(seed);
      sim.handleIntent('a', { type: 'TOGGLE_FLASHLIGHT', on: true });
      const r = sim.spawnEnemy(RATTLER, { x: 60, z: 2 }, Math.PI);
      const me = sim.playerEntity('a')!;
      let reached = -1;
      for (let i = 0; i < ticks(8) && reached < 0; i++) {
        hold();
        const s = sim.snapshot().entities;
        const a = s[me]!.transform!;
        const b = s[r]!.transform!;
        if (Math.hypot(a.x - b.x, a.z - b.z) < 2) reached = i;
      }
      expect(reached).toBeGreaterThanOrEqual(0);
    }
  });

  it('a pack in the beam splits round it to both sides', () => {
    const { sim, hold } = setup('beam-3');
    sim.handleIntent('a', { type: 'TOGGLE_FLASHLIGHT', on: true });
    // Four abreast across the beam's middle, 8 m ahead.
    const pack = [-0.9, -0.3, 0.3, 0.9].map((dx) =>
      sim.spawnEnemy(RATTLER, { x: 60 + dx, z: 2 }, Math.PI),
    );
    const sides = new Set<number>();
    for (let i = 0; i < ticks(1.5); i++) {
      hold();
      const s = sim.snapshot().entities;
      for (const r of pack) {
        if (sim.getAi(r)!.state !== 'FLINCH') continue;
        const x = s[r]!.transform!.x;
        if (Math.abs(x - 60) > 0.3) sides.add(Math.sign(x - 60));
      }
    }
    expect([...sides].sort()).toEqual([-1, 1]);
  });

  it('still keeps out of the firelight: caught in it, it runs out of it', () => {
    const base = startStateForScenario(CONTENT, 'start-scenario.scratch', 'a')!;
    const sim = createSim({
      seed: 'beam-4',
      mode: 'MULTIPLAYER',
      content: CONTENT,
      staticWorld: FLAT_GROUND,
      start: { ...base, day: 2, phase: 'NIGHT' },
      campfireOn: true,
    });
    const fire = sim.campfire!.state();
    const r = sim.spawnEnemy(RATTLER, { x: fire.x + 3, z: fire.z }, 0);
    const seen = new Set<string>();
    for (let i = 0; i < ticks(1); i++) {
      sim.tickOnce();
      seen.add(sim.getAi(r)!.state);
    }
    expect(seen).toContain('FLEE');
    expect(seen).not.toContain('FLINCH');
  });
});
