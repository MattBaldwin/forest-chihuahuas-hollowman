import { EnemyType, loadGameContent } from '@fch/content';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/**
 * Out of the light, they come (#482; owner, 2027-01-01: "when the player steps out of the
 * firelight then the monsters should rush at the player and it should feel frenetic and scary").
 * Round a burning fire the night's wave waits on his side of it, out past the edge, darting in
 * now and then; inside the light nobody is struck unless he strikes one of them first; the moment
 * he steps out, every one of them near runs at him at once.
 */

const CONTENT = loadGameContent();
const TPS = 20;
const HOLLOWED = CONTENT.require(EnemyType, 'enemy.hollowed');
const BODY = HOLLOWED.body.radius;
/** They have all come to the fire by now, seconds. */
const GATHERED = 40;

function night(fuelShare: number, seed = 'rush') {
  const sim = createSim({
    seed,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    campfireOn: true,
    nightWavesOn: true,
    enemySpawns: true,
    config: {
      light: { ambient: { DAY: 0, DUSK: 0, NIGHT: 0, DAWN: 0 } },
      combat: { playerHealthMax: 1e5 },
    },
  });
  sim.addPlayer('ann', { displayName: 'Ann' });
  const ann = sim.playerEntity('ann')!;
  for (let i = 0; i < 4; i++) sim.mark!.add(ann, 'LEFT_ALIVE', { enemyId: HOLLOWED.id });
  sim.skipToPhase('NIGHT');
  const fire = sim.campfire!;
  const camp = { x: fire.state().x, z: fire.state().z };
  let seq = 0;
  let struck = 0;
  /** Where the player stands: a bearing from the fire, and metres past the edge of its light. */
  const stand = { bearing: Math.PI / 2, out: -6 };
  const edge = () => fire.zone()!.radius;
  const spot = () => {
    const r = edge() + stand.out;
    return { x: camp.x + Math.cos(stand.bearing) * r, z: camp.z + Math.sin(stand.bearing) * r };
  };
  const tick = () => {
    fire.setFuel(fuelShare * fire.state().fuelMax);
    const to = spot();
    const m = sim.getPlayerMotion('ann')!;
    sim.setPlayerMotion('ann', { ...m, x: to.x, z: to.z, vx: 0, vz: 0 });
    seq++;
    sim.applyInput('ann', {
      seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons: 0,
    });
    sim.tickOnce();
    for (const e of sim.events.drain())
      if (e.type === 'ENTITY_DAMAGED' && e.entityId === ann) struck++;
  };
  const members = () =>
    [...sim.waves!.members()].filter(
      (eid) => sim.getAi(eid)?.enemyId === HOLLOWED.id && sim.snapshot().entities[eid]?.transform,
    );
  const pos = (eid: number) => sim.snapshot().entities[eid]!.transform!;
  /** How far past the edge of the light `eid` stands, metres (its body counted). */
  const out = (eid: number) => {
    const p = pos(eid);
    return Math.hypot(p.x - camp.x, p.z - camp.z) - edge() - BODY;
  };
  return {
    sim,
    ann,
    camp,
    stand,
    spot,
    tick,
    members,
    pos,
    out,
    edge,
    run: (seconds: number, each?: () => void) => {
      for (let t = 0; t < seconds * TPS; t++) {
        tick();
        each?.();
      }
    },
    get struck() {
      return struck;
    },
  };
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

describe('the step out of the light (#482)', () => {
  it.each([1, 0.15])(
    'fuel %f: they wait at least 2 m past the edge, dart in to it now and then, and strike nobody inside',
    (share) => {
      const n = night(share);
      n.run(GATHERED);
      const before = n.struck;
      const gaps: number[] = [];
      n.run(30, () => {
        if (n.sim.tick % 4 !== 0) return;
        for (const eid of n.members()) if (n.out(eid) < 6) gaps.push(n.out(eid));
      });
      expect(gaps.length).toBeGreaterThan(50);
      expect(median(gaps)).toBeGreaterThan(1.5);
      expect(Math.min(...gaps)).toBeLessThan(0.8);
      expect(n.struck - before).toBe(0);
    },
  );

  it('the wave keeps to his side of the fire, from both sides of him, and goes round with him', () => {
    const n = night(1);
    n.stand.out = -3;
    for (const bearing of [Math.PI / 2, -Math.PI / 2]) {
      n.stand.bearing = bearing;
      n.run(GATHERED);
      const near: boolean[] = [];
      const sides = new Set<number>();
      n.run(20, () => {
        if (n.sim.tick % 4 !== 0) return;
        const me = n.spot();
        for (const eid of n.members()) {
          const p = n.pos(eid);
          near.push(Math.hypot(p.x - me.x, p.z - me.z) <= 15);
          const a = Math.atan2(p.z - n.camp.z, p.x - n.camp.x) - bearing;
          const off = Math.atan2(Math.sin(a), Math.cos(a));
          if (Math.abs(off) > 0.15) sides.add(Math.sign(off));
        }
      });
      expect(near.filter(Boolean).length / near.length, `bearing ${bearing}`).toBeGreaterThan(0.75);
      expect(sides.size, `bearing ${bearing}`).toBe(2);
    }
  });

  it.each([1, 0.15])(
    'fuel %f: out of the light, every one of them near runs at him at once, and reaches him',
    (share) => {
      const n = night(share);
      n.stand.out = -1;
      n.run(GATHERED);
      n.stand.out = 3;
      const before = n.struck;
      const near = n.members().filter((eid) => {
        const p = n.pos(eid);
        const me = n.spot();
        return Math.hypot(p.x - me.x, p.z - me.z) <= HOLLOWED.ai.rushOutOfLight;
      });
      expect(near.length).toBeGreaterThan(1);
      let allAfter: number | null = null;
      let firstHit: number | null = null;
      for (let t = 1; t <= 6 * TPS; t++) {
        n.tick();
        const after = near.every((eid) => {
          const ai = n.sim.getAi(eid)!;
          return (ai.state === 'CHASE' || ai.state === 'ATTACK') && ai.target === n.ann;
        });
        if (after && allAfter === null) allAfter = t / TPS;
        if (n.struck > before && firstHit === null) firstHit = t / TPS;
      }
      expect(allAfter).not.toBeNull();
      expect(allAfter!).toBeLessThan(0.5);
      expect(firstHit).not.toBeNull();
      expect(firstHit!).toBeLessThanOrEqual(4);
    },
  );

  it.each([1, 0.15])(
    'fuel %f: whoever strikes one from inside the light is struck back for a moment; who does not, is not',
    (share) => {
      for (const strikes of [false, true]) {
        const n = night(share, `back-${strikes}`);
        n.stand.out = -0.3;
        n.run(GATHERED);
        // Beside the nearest of them, just inside the light.
        const eid = n.members().sort((a, b) => n.out(a) - n.out(b))[0]!;
        const p = n.pos(eid);
        n.stand.bearing = Math.atan2(p.z - n.camp.z, p.x - n.camp.x);
        n.run(2);
        const before = n.struck;
        if (strikes) {
          n.sim.events.emit({
            type: 'ENTITY_DAMAGED',
            tick: n.sim.tick,
            entityId: eid,
            sourceId: n.ann,
            amount: 1,
          } as never);
        }
        let hitAt: number | null = null;
        for (let t = 1; t <= 10 * TPS; t++) {
          n.tick();
          if (hitAt === null && n.struck > before) hitAt = t / TPS;
        }
        if (strikes) {
          expect(hitAt, `struck back`).not.toBeNull();
          expect(hitAt!).toBeLessThanOrEqual(3);
          // And only for that moment: after it, nobody in the light is struck.
          const after = n.struck;
          n.run(10);
          expect(n.struck - after).toBe(0);
        } else expect(n.struck - before).toBe(0);
      }
    },
  );
});
