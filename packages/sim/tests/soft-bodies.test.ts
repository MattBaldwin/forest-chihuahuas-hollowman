import { INPUT_BUTTON, type InputCommand } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND, type StaticWorldData } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/* Players and enemies do not walk through each other, and nobody is ever stuck (#331). */

const { SPRINT, DODGE } = INPUT_BUTTON;

function arena(world: StaticWorldData = FLAT_GROUND, players = ['p']) {
  const sim = createSim({ seed: 'bodies', mode: 'MULTIPLAYER', staticWorld: world });
  for (const id of players) {
    sim.addPlayer(id, { displayName: id });
    sim.setPlayerMotion(id, { ...sim.getPlayerMotion(id)!, x: 0, y: 0.02, z: 0, yaw: 0 });
  }
  /** A fighter that stands there, as heavy as asked. */
  const stand = (x: number, z: number, weight = 1, radius = 0.35, healthMax = 5000) =>
    sim.spawnCombatant({
      faction: 'HOLLOW',
      position: { x, y: 0, z },
      healthMax,
      weight,
      hitbox: { radius, height: 1.8 },
    });
  let seq = 0;
  const step = (cmd: Partial<InputCommand> = {}, id = 'p') => {
    sim.applyInput(id, {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons: 0,
      ...cmd,
    });
    sim.tickOnce();
  };
  const at = (id = 'p') => sim.getPlayerMotion(id)!;
  const of = (eid: number) => sim.snapshot().entities[eid]!.transform!;
  const gap = (eid: number) => Math.hypot(at().x - of(eid).x, at().z - of(eid).z);
  return { sim, stand, step, at, of, gap };
}

describe('soft bodies', () => {
  it('a flier takes no room: players walk through where it hovers, and it is not moved (#47)', () => {
    const { sim, step, at, of } = arena();
    const eid = sim.spawnCombatant({
      faction: 'HOLLOW',
      position: { x: 0, y: 1, z: -2 },
      healthMax: 12,
      hitbox: { radius: 0.2, height: 0.35 },
      passable: true,
    });
    for (let i = 0; i < 40; i++) step({ moveY: 1 });
    expect(at().z).toBeLessThan(-6);
    expect(Math.abs(at().x)).toBeLessThan(0.01);
    expect(of(eid)).toMatchObject({ x: 0, z: -2 });
  });

  it.each([0, SPRINT])(
    'nobody walks or sprints through a standing enemy (buttons %i)',
    (buttons) => {
      for (const weight of [0.5, 1, 4]) {
        for (const dx of [0, 0.02]) {
          const a = arena();
          const foe = a.stand(dx, -2, weight);
          let least = Infinity;
          for (let t = 0; t < 40; t++) {
            a.step({ moveY: 1, buttons });
            least = Math.min(least, a.gap(foe));
            // Slid round it, or still behind it: never through.
            if (Math.abs(a.at().x - a.of(foe).x) < 0.3) {
              expect(a.at().z).toBeGreaterThan(a.of(foe).z);
            }
          }
          expect(least).toBeGreaterThan(0.45);
        }
      }
    },
  );

  it.each([0, SPRINT])(
    'walking into someone leads round them, and leaves them standing (buttons %i, #310)',
    (buttons) => {
      for (const weight of [0.5, 1, 4])
        for (const dx of [0, 0.02, -0.2, 0.5])
          for (const from of [-0.7, -1, -2.5]) {
            const a = arena();
            const foe = a.stand(dx, from, weight);
            const stood = a.of(foe);
            const where = `weight ${weight}, ${dx} aside, ${-from} m`;
            let slowest = Infinity;
            for (let t = 0; t < 40; t++) {
              a.step({ moveY: 1, buttons });
              if (t > 3) slowest = Math.min(slowest, Math.hypot(a.at().vx, a.at().vz));
              // The two easing apart where they touch is all it ever moves.
              const moved = Math.hypot(a.of(foe).x - stood.x, a.of(foe).z - stood.z);
              expect(moved, where).toBeLessThan(0.03);
            }
            expect(a.at().z, where).toBeLessThan(from - 1);
            expect(slowest, `${where}: never brought to a stop (m/s)`).toBeGreaterThan(1.2);
          }
    },
  );

  it('the heavier one gives way less, once whoever walks is pinned', () => {
    // A passage as wide as the player: no way round.
    const passage: StaticWorldData = {
      ...FLAT_GROUND,
      primitives: [-1, 1].map((side) => ({
        shape: { type: 'BOX', halfExtents: { x: 0.1, y: 2, z: 8 } },
        position: { x: side * 0.5, y: 2, z: 0 },
      })),
    };
    const moved = [0.5, 1, 2].map((weight) => {
      const a = arena(passage);
      const foe = a.stand(0, -1, weight);
      for (let t = 0; t < 40; t++) a.step({ moveY: 1 });
      return -1 - a.of(foe).z;
    });
    expect(moved[0]).toBeGreaterThan(moved[1]!);
    expect(moved[1]).toBeGreaterThan(moved[2]!);
    expect(moved[0]).toBeGreaterThan(0.6);
  });

  it('walking off, and past a shoulder, is never slowed', () => {
    const free = arena();
    for (let t = 0; t < 10; t++) free.step({ moveY: 1 });
    const off = arena();
    off.stand(0, 0.4);
    for (let t = 0; t < 10; t++) off.step({ moveY: 1 });
    expect(off.at().z).toBeLessThanOrEqual(free.at().z + 1e-6);
    const past = arena();
    past.stand(0.75, -1);
    for (let t = 0; t < 10; t++) past.step({ moveY: 1 });
    expect(past.at().z).toBeCloseTo(free.at().z, 6);
  });

  it('two on one spot come apart gently, and stop', () => {
    const a = arena();
    const foe = a.stand(0, 0);
    let last = a.at();
    let fastest = 0;
    for (let t = 0; t < 40; t++) {
      a.step();
      const now = a.at();
      fastest = Math.max(fastest, Math.hypot(now.x - last.x, now.z - last.z) * 20);
      last = now;
    }
    expect(a.gap(foe)).toBeGreaterThan(0.55);
    expect(fastest).toBeLessThan(1.3);
    a.step();
    expect(Math.hypot(a.at().vx, a.at().vz)).toBeLessThan(0.05);
  });

  it('whoever is ringed, or pressed into a corner, gets out: any side, any weight', () => {
    const rng = createRng('ringed');
    const corner: StaticWorldData = {
      ...FLAT_GROUND,
      primitives: [
        {
          shape: { type: 'BOX', halfExtents: { x: 5, y: 2, z: 0.1 } },
          position: { x: 0, y: 2, z: 0.5 },
        },
        {
          shape: { type: 'BOX', halfExtents: { x: 0.1, y: 2, z: 5 } },
          position: { x: 0.5, y: 2, z: 0 },
        },
      ],
    };
    for (let run = 0; run < 24; run++) {
      const cornered = run % 2 === 1;
      const a = arena(cornered ? corner : FLAT_GROUND);
      const n = cornered ? 4 : 6 + Math.floor(rng.next() * 3);
      const turn = rng.next();
      for (let i = 0; i < n; i++) {
        // The corner's walls stand at +x and +z.
        const angle = cornered
          ? Math.PI + (i / (n - 1)) * (Math.PI / 2)
          : ((i + turn) / n) * 2 * Math.PI;
        a.stand(Math.cos(angle) * 0.65, Math.sin(angle) * 0.65, [0.5, 1, 4, 20][run % 4]);
      }
      // Off towards the open.
      const yaw = cornered ? Math.PI / 4 : rng.next() * 6.28;
      for (let t = 0; t < 160; t++) a.step({ moveY: 1, yaw });
      expect(Math.hypot(a.at().x, a.at().z), `run ${run}`).toBeGreaterThan(1.5);
    }
  });

  it('the fallen, a dodge and other players are in nobody’s way', () => {
    const free = arena();
    for (let t = 0; t < 20; t++) free.step({ moveY: 1 });
    const dead = arena();
    const foe = dead.stand(0, -1, 1, 0.35, 1);
    for (let t = 0; t < 40; t++) dead.step({ buttons: t % 20 < 2 ? INPUT_BUTTON.ATTACK_LIGHT : 0 });
    expect(dead.sim.getCombatant(foe)?.action).toBe('DEFEATED');
    const from = dead.at().z;
    for (let t = 0; t < 20; t++) dead.step({ moveY: 1 });
    expect(dead.at().z - from).toBeLessThanOrEqual(free.at().z + 0.01);
    const pair = arena(FLAT_GROUND, ['p', 'q']);
    pair.sim.setPlayerMotion('q', { ...pair.at('q'), z: -1 });
    for (let t = 0; t < 20; t++) pair.step({ moveY: 1 });
    expect(pair.at().z).toBeCloseTo(free.at().z, 6);
    const dodge = arena();
    dodge.stand(0, -1);
    dodge.step({ moveY: 1, buttons: DODGE });
    for (let t = 0; t < 7; t++) dodge.step({ moveY: 1 });
    expect(dodge.at().z).toBeLessThan(-2);
  });

  it('an attacker running in stops at striking distance', () => {
    for (const from of [2, 2.6, 3.2]) {
      const a = arena();
      a.sim.giveItem('p', 'item.stick', 1);
      const stack = a.sim.getInventory('p')!.slots.find((s) => s?.itemId === 'item.stick')!;
      a.sim.handleIntent('p', {
        type: 'EQUIP',
        itemInstanceId: stack.instanceId,
        slot: 'MAIN_HAND',
      });
      const foe = a.stand(0, -from - 2, 4);
      for (let t = 0; t < 8; t++) a.step({ moveY: 1, buttons: SPRINT });
      let least = Infinity;
      for (let t = 0; t < 40; t++) {
        a.step({ moveY: 1, buttons: SPRINT | (t % 4 === 0 ? INPUT_BUTTON.ATTACK_LIGHT : 0) });
        least = Math.min(least, a.gap(foe));
      }
      expect(least, `from ${from} m`).toBeGreaterThan(1);
    }
  });

  it('it does not matter who is first in the list', () => {
    const run = (flip: boolean) => {
      const a = arena();
      const spots = [
        [0.3, -1],
        [-0.3, -1.1],
      ] as const;
      const [one, two] = (flip ? [...spots].reverse() : spots).map(([x, z]) => a.stand(x, z));
      for (let t = 0; t < 30; t++) a.step({ moveY: 1 });
      const ends = [a.of(one!), a.of(two!)];
      return [a.at().x, a.at().z, ...(flip ? ends.reverse() : ends).flatMap((e) => [e.x, e.z])];
    };
    expect(run(true)).toEqual(run(false));
  });
});
