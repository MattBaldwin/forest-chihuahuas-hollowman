import { loadGameContent } from '@fch/content';
import { INPUT_BUTTON, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim, type Sim } from '../src/sim';

/*
Rattlers in the fight (#486 D): the stick's wide swing (its roundhouse, 100°) sends several flying,
a light body thrown further than a grown one (the body's weight, not its kind, up to 2 m; a blow
inside a chain keeps its push, held in reach); and at most two of a pack are at a player at once,
their bites one at a time (#372).
*/
const CONTENT = loadGameContent();

function stickFighter(sim: Sim, yaw = 0): number {
  return sim.spawnCombatant({
    faction: 'PLAYERS',
    position: { x: 0, y: 0, z: 0 },
    yaw,
    healthMax: 10_000,
    stats: { DAMAGE: 1 },
    moveset: 'moveset.club',
  });
}

const damaged = (events: readonly SimEvent[]) =>
  events.filter(
    (e): e is Extract<SimEvent, { type: 'ENTITY_DAMAGED' }> => e.type === 'ENTITY_DAMAGED',
  );

/** One roundhouse at what stands in front (yaw 0 faces -Z): who it hit, and how far each was
 * thrown (the farthest from the fighter it got after the blow, less where it stood). */
function roundhouse(enemyId: string): { hit: number; flew: number[] } {
  const sim = createSim({
    seed: 'rattlers-fight',
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
  });
  const me = stickFighter(sim);
  // Three in front within the stick's reach, 40° apart: all inside its 100° sweep.
  const them = [-40, 0, 40].map((deg) => {
    const a = (deg * Math.PI) / 180;
    return sim.spawnEnemy(enemyId, { x: -Math.sin(a) * 1.1, z: -Math.cos(a) * 1.1 }, 0)!;
  });
  const at = (eid: number) => sim.snapshot().entities[eid]!.transform!;
  const from = them.map((e) => ({ x: at(e).x, z: at(e).z }));
  const hit = new Set<number>();
  const farthest = them.map(() => 0);
  let swung = false;
  for (let t = 0; t < 30; t++) {
    sim.setCombatantControl(me, {
      buttons: swung ? 0 : INPUT_BUTTON.ATTACK_HEAVY,
      yaw: 0,
    } as never);
    swung = true;
    sim.tickOnce();
    for (const d of damaged(sim.events.drain())) if (them.includes(d.entityId)) hit.add(d.entityId);
    them.forEach((e, i) => {
      if (hit.has(e)) farthest[i] = Math.max(farthest[i]!, Math.hypot(at(e).x, at(e).z));
    });
  }
  const flew = them.map((_, i) => farthest[i]! - Math.hypot(from[i]!.x, from[i]!.z));
  sim.dispose();
  return { hit: hit.size, flew };
}

describe('Rattlers in the fight (#486 D)', () => {
  it('the stick’s roundhouse sends several flying: all three in front, each a metre or more', () => {
    const r = roundhouse('enemy.rattler');
    expect(r.hit).toBe(3);
    for (const d of r.flew) expect(d).toBeGreaterThanOrEqual(1);
  });

  it('a grown body in the same place gives at most half that ground (its weight, not its kind)', () => {
    const light = roundhouse('enemy.rattler');
    const grown = roundhouse('enemy.hollowed');
    expect(grown.hit).toBe(3);
    expect(Math.max(...grown.flew)).toBeLessThanOrEqual(Math.min(...light.flew) / 2);
  });

  it('a pack of five: at most two at the player at once, and their bites one at a time (#372)', () => {
    let most = 0;
    let two = 0;
    let blows = 0;
    for (let n = 0; n < 5; n++) {
      const sim = createSim({
        seed: `rattlers-two-${n}`,
        mode: 'MULTIPLAYER',
        content: CONTENT,
        staticWorld: FLAT_GROUND,
      });
      const me = stickFighter(sim);
      const pack = [0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        return sim.spawnEnemy('enemy.rattler', { x: Math.sin(a) * 6, z: Math.cos(a) * 6 })!;
      });
      for (let t = 0; t < 400; t++) {
        const s = sim.snapshot().entities;
        const at = pack.filter((r) => sim.getAi(r)?.state === 'ATTACK').length;
        most = Math.max(most, at);
        if (at === 2) two++;
        blows = Math.max(
          blows,
          pack.filter((r) => ['WINDUP', 'ACTIVE'].includes(s[r]?.combat?.phase ?? '')).length,
        );
        // It only stands and takes it here: nothing is thrown off the pack.
        sim.setCombatantControl(me, { buttons: 0, yaw: 0 } as never);
        sim.tickOnce();
        sim.events.drain();
      }
      sim.dispose();
    }
    expect(most).toBeLessThanOrEqual(2);
    expect(two).toBeGreaterThan(0);
    expect(blows).toBe(1);
  }, 120_000);
});
