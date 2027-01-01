import { SessionPresetType, loadGameContent } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/*
 * A crew member's fight is shown (#481): it fights from the foe's flank on a side the camera
 * sees (the camera stands behind its owner), never on the line from the camera through its
 * owner to the foe; it bites, springs back and circles, never still; it changes sides when its
 * owner does; and the foe now and then turns on it. Real content, flat ground, away from the camp
 * fire, the player facing -Z (yaw 0), so the camera looks down -Z from behind them.
 */

const ticks = (seconds: number) => Math.round(seconds * SERVER_TICK_HZ);

/** One player with Pip, the crew let go at once (no holding back), and a Hollowed in front. */
function fight(seed: string, holdBack = 0) {
  const content = loadGameContent();
  for (const p of content.all(SessionPresetType))
    for (const r of Object.values(p.chihuahuaEncounters.crew.inWorld.roles))
      (r as { holdBackSeconds: number }).holdBackSeconds = holdBack;
  const sim = createSim({
    seed,
    mode: 'MULTIPLAYER',
    content,
    staticWorld: FLAT_GROUND,
    start: { players: { a: { crew: ['chihuahua.standard'] } } },
    crewInWorld: true,
  });
  sim.addPlayer('a', { displayName: 'A' });
  const place = (x: number, z: number) => {
    const m = sim.getPlayerMotion('a')!;
    sim.setPlayerMotion('a', { ...m, x, z, vx: 0, vy: 0, vz: 0 });
  };
  place(60, 10);
  const events: SimEvent[] = [];
  sim.events.drain();
  let seq = 0;
  /**
   * A foe the player is to land one blow on (#465: the crew bites in the openings its owner makes):
   * they swing once it is within reach, still facing -Z, and stop once one lands.
   */
  let landOn: number | null = null;
  let nextSwing = 0;
  const run = (n: number, each?: () => void) => {
    for (let i = 0; i < n; i++) {
      const me = sim.playerEntity('a');
      const [p, q] = [me, landOn].map((e) =>
        e === null || e === undefined ? undefined : sim.snapshot().entities[e]?.transform,
      );
      let buttons = 0;
      let moveY = 0;
      let yaw = 0;
      if (p && q) yaw = Math.atan2(-(q.x - p.x), -(q.z - p.z));
      // They walk up to the foe to strike it.
      if (p && q && Math.hypot(q.x - p.x, q.z - p.z) >= 1.6) moveY = 1;
      else if (p && q && sim.tick >= nextSwing) {
        buttons = INPUT_BUTTON.ATTACK_LIGHT;
        nextSwing = sim.tick + ticks(0.5);
      }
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
      for (const e of sim.events.drain()) {
        events.push(e);
        if (
          e.type === 'ENTITY_DAMAGED' &&
          e.entityId === landOn &&
          e.sourceId === me &&
          e.amount > 0
        )
          landOn = null;
      }
      each?.();
    }
  };
  /** The player lands one blow on `foe` as soon as it is within reach. */
  const land = (foe: number) => {
    landOn = foe;
  };
  /** Whether the player is still to land that blow. */
  const landing = () => landOn !== null;
  run(ticks(2));
  const [m] = sim.crewBodies();
  const dog = m!.eid;
  const me = sim.playerEntity('a')!;
  const at = (e: number) => sim.snapshot().entities[e]?.transform;
  return { sim, run, events, dog, me, at, place, land, landing };
}

describe('the crew fight is shown (#481)', () => {
  it('fights from the flank, off the line from the camera through its owner, and bites, springs back and circles; never still', () => {
    const f = fight('crew-fight-shown');
    const h = f.sim.spawnEnemy('enemy.hollowed', { x: 60, z: 7.5 }, 0);
    // Its owner steps up and lands one blow, which opens the crew's bites (#465), and is put back
    // at their place facing -Z: the camera's line below runs through it.
    f.land(h);
    for (let t = 0; t < ticks(4) && f.landing(); t++) f.run(1);
    f.place(60, 10);
    let fighting = 0;
    let offLine = 0;
    let still = 0;
    let last: { x: number; z: number } | null = null;
    const apart: number[] = [];
    f.run(ticks(8), () => {
      const ai = f.sim.getAi(f.dog);
      const d = f.at(f.dog);
      const foe = f.at(h);
      if (!d || !foe || !ai || (ai.state !== 'CHASE' && ai.state !== 'ATTACK') || ai.target !== h) {
        last = null;
        return;
      }
      fighting++;
      // The line from the camera through its owner to the foe runs along z at x = 60.
      if (Math.abs(d.x - 60) >= 0.6) offLine++;
      // Never in front of the camera, between it and its owner.
      expect(d.z).toBeLessThan(10 + 1);
      if (last && Math.hypot(d.x - last.x, d.z - last.z) * SERVER_TICK_HZ < 0.2) still++;
      last = { x: d.x, z: d.z };
      apart.push(Math.hypot(d.x - foe.x, d.z - foe.z));
    });
    expect(fighting).toBeGreaterThan(ticks(4));
    expect(offLine / fighting).toBeGreaterThanOrEqual(0.8);
    // Still only while it hangs on in a bite, never between bites.
    const bites = f.events.filter((e) => e.type === 'ATTACK_STARTED' && e.entityId === f.dog);
    expect(bites.length).toBeGreaterThanOrEqual(2);
    expect(still / fighting).toBeLessThanOrEqual(0.35);
    // In to the foe and out again: it springs back from its bites.
    expect(Math.min(...apart)).toBeLessThan(1.1);
    expect(apart.filter((a) => a >= 1.4).length).toBeGreaterThan(ticks(1));
    // The foe hurt, through the combat rules.
    expect(f.sim.getCombatant(h)!.health).toBeLessThan(f.sim.getCombatant(h)!.healthMax);
  });

  it('changes sides when its owner does: always the flank away from them', () => {
    const f = fight('crew-fight-sides');
    const h = f.sim.spawnEnemy('enemy.hollowed', { x: 60, z: 7.5 }, 0);
    const side = () => {
      let sum = 0;
      let n = 0;
      f.run(ticks(1.5));
      // Once it has gone round: the next 2 s.
      f.run(ticks(2), () => {
        const d = f.at(f.dog);
        const foe = f.at(h);
        if (d && foe && f.sim.getAi(f.dog)?.target === h) {
          sum += Math.sign(d.x - foe.x);
          n++;
        }
      });
      return n > 0 ? sum / n : 0;
    };
    f.place(58.8, 10);
    // Its owner lands one blow: that opens the crew's bites (#465).
    f.land(h);
    f.run(ticks(1));
    expect(side()).toBeGreaterThan(0.5);
    const foe = f.at(h)!;
    f.place(foe.x + 1.2, foe.z + 2.5);
    f.run(ticks(1));
    expect(side()).toBeLessThan(-0.5);
  });

  it('the foe turns on it now and then, and it gets out from under most of those blows', () => {
    let atDog = 0;
    let landed = 0;
    for (const seed of ['swipe-a', 'swipe-b', 'swipe-c', 'swipe-d']) {
      const f = fight(seed);
      const h = f.sim.spawnEnemy('enemy.hollowed', { x: 60, z: 7.5 }, 0);
      f.run(ticks(10), () => {
        for (const e of f.events.splice(0)) {
          if (e.type === 'ENTITY_DAMAGED' && e.entityId === f.dog && e.sourceId === h) landed++;
          if (e.type !== 'ATTACK_STARTED' || e.entityId !== h || e.yaw === undefined) continue;
          const [p, d] = [f.at(h), f.at(f.dog)];
          if (!p || !d) continue;
          // Aimed at it: its facing (0 faces -Z) points at the dog.
          const yaw = Math.atan2(-(d.x - p.x), -(d.z - p.z));
          const off = Math.atan2(Math.sin(yaw - e.yaw), Math.cos(yaw - e.yaw));
          if (Math.abs(off) < 0.6) atDog++;
        }
      });
    }
    expect(atDog).toBeGreaterThanOrEqual(2);
    expect(landed).toBeLessThanOrEqual(atDog / 2);
  });

  it('by day a Hollowed still reaches its owner: Pip does not kill it, nor turn it, before it strikes them', () => {
    for (const seed of ['day-a', 'day-b', 'day-c']) {
      const f = fight(seed, 3);
      // Facing them, 12 m off: it notices them and runs at them.
      const h = f.sim.spawnEnemy('enemy.hollowed', { x: 60, z: -2 }, Math.PI);
      let struck = false;
      f.run(ticks(12), () => {
        if (struck) return;
        for (const e of f.events.splice(0)) {
          if (e.type === 'ATTACK_STARTED' && e.entityId === h && f.sim.getAi(h)?.target === f.me)
            struck = true;
        }
      });
      expect(struck).toBe(true);
    }
  });
});
