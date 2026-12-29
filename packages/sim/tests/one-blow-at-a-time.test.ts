import { loadGameContent } from '@fch/content';
import { SERVER_TICK_HZ, type InputCommand, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/*
 * Of those with a place at one target, one winds up and strikes at a time, and bodies keep apart
 * (#372, a review of the films: arms and heads of three in one another).
 */

const CONTENT = loadGameContent();
const TOUGH = { combat: { playerHealthMax: 1e5 } };

function fight(
  kind: string,
  spots: readonly { x: number; z: number }[],
  seconds: number,
  seed: string,
) {
  const sim = createSim({
    seed,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    config: TOUGH,
  });
  sim.addPlayer('p', { displayName: 'p' });
  for (let i = 0; i < 5; i++) sim.tickOnce();
  sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x: 0, y: 0, z: 0 });
  const ids = spots.map((at) => sim.spawnEnemy(kind, at, Math.atan2(at.x, at.z))!);
  sim.events.drain();
  const me = sim.playerEntity('p')!;
  const until = new Map<number, number>();
  const out = { most: 0, starts: 0, hits: 0, close: 0 };
  const ticks = seconds * SERVER_TICK_HZ;
  for (let t = 1; t <= ticks; t++) {
    const cmd = { seq: t, tick: sim.tick + 1, moveX: 0, moveY: 0, yaw: 0, pitch: 0, buttons: 0 };
    sim.applyInput('p', cmd as InputCommand);
    sim.tickOnce();
    for (const e of sim.events.drain() as SimEvent[]) {
      if (e.type === 'ATTACK_STARTED' && ids.includes(e.entityId)) {
        out.starts++;
        until.set(e.entityId, t + ((e.windupMs + e.activeMs) / 1000) * SERVER_TICK_HZ);
      }
      if (e.type === 'ENTITY_DAMAGED' && e.entityId === me) out.hits++;
    }
    out.most = Math.max(out.most, [...until.values()].filter((u) => u > t).length);
    const { entities } = sim.snapshot();
    const at = ids.map((id) => entities[id]!.transform!);
    const close = at.some((a, i) =>
      at.slice(i + 1).some((b) => Math.hypot(a.x - b.x, a.z - b.z) < 1),
    );
    if (close) out.close += 1 / ticks;
  }
  sim.dispose();
  return out;
}

const RING = [0, 0.5, -0.5].map((a) => ({ x: Math.sin(a) * 3, z: -Math.cos(a) * 3 }));

describe('one blow at a time (#372)', () => {
  it.each(['enemy.hollowed', 'enemy.rattler'])('three of %s: one, then the next', (kind) => {
    for (const seed of ['a', 'b', 'c']) {
      const all = fight(kind, RING, 20, seed);
      expect(all.most).toBe(1);
      // Still clearly more than one alone lands: a group stays a threat. As a share of what one
      // lands, not a count, which follows the pace between blows (more than 20 where one landed
      // 14 at 200 ms; the playable build's 900 ms gives one 8 or 9, #393).
      const one = fight(kind, RING.slice(0, 1), 20, seed);
      expect(all.hits).toBeGreaterThan((one.hits * 20) / 14);
    }
  });

  it('three Hollowed keep a metre between them, but for moments', () => {
    for (const seed of ['a', 'b', 'c'])
      expect(fight('enemy.hollowed', RING, 20, seed).close).toBeLessThan(0.2);
  });

  it('one held where it stands strikes only what it reaches', () => {
    // A Bark Skin in plain sight cannot step up to anybody.
    for (const d of [1.6, 1.9, 2.2, 2.35, 2.5]) {
      const { starts, hits } = fight('enemy.bark-skin', [{ x: 0, z: -d }], 10, 'a');
      expect(hits, `${d} m`).toBe(starts);
      if (d < 2) expect(starts).toBeGreaterThan(2);
    }
  });
});
