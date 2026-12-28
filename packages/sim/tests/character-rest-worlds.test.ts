import { createRng } from '@fch/shared';
import { addComponent, addEntity, createWorld } from 'bitecs';
import { describe, expect, it } from 'vitest';
import { createComponents } from '../src/components';
import { PhysicsWorld } from '../src/physics/physics-world';
import type { StaticPrimitive } from '../src/physics/static-world';
import { characterMotorSystem } from '../src/systems/character-motor';
import type { SimContext, SimWorld } from '../src/systems/types';

/*
 * Bodies at rest (#381, #401) skip the character controller. The skip must change no bit of the
 * state, so random bodies are played twice in random worlds, with the skip and with the full
 * controller: standing, walking into trunks, beside players, and with posts put up and taken away.
 */

const DT = 1 / 20;
const HALF = 14;
const BODIES = 24;
const PLAYERS = 3;

const trunk = (x: number, z: number, radius: number): StaticPrimitive => ({
  shape: { type: 'CYLINDER', halfHeight: 4, radius },
  position: { x, y: 2, z },
});

/** The motor alone over random ground, trunks and bodies; `skipped` counts what it skipped. */
function motor(seed: string, rest: boolean) {
  const rng = createRng(seed);
  const physics = new PhysicsWorld(DT);
  physics.restBodies = rest;
  const cells = 24;
  const steep = rng.float(0, 1.2);
  physics.addHeightfield({
    rows: cells,
    cols: cells,
    cellSize: 2,
    centerX: 0,
    centerZ: 0,
    heights: Float32Array.from({ length: (cells + 1) ** 2 }, () => rng.float(0, steep)),
  });
  const trunks: StaticPrimitive[] = [];
  for (let i = 0; i < 45; i++) {
    trunks.push(trunk(rng.float(-HALF, HALF), rng.float(-HALF, HALF), rng.float(0.15, 0.6)));
  }
  physics.addPrimitives(trunks);
  const c = createComponents();
  const world = createWorld({ c }) as SimWorld;
  const all: number[] = [];
  for (let i = 0; i < BODIES + PLAYERS; i++) {
    const eid = addEntity(world);
    for (const part of [c.Transform, c.Velocity, c.CharacterBody]) addComponent(world, eid, part);
    if (i >= BODIES) addComponent(world, eid, c.PlayerInput);
    const feet = { x: rng.float(-HALF, HALF), y: 1.6, z: rng.float(-HALF, HALF) };
    const radius = i % 3 === 0 ? 0.25 : 0.35;
    physics.addCharacter(eid, feet, { radius, halfHeight: 0.5 }, { enemy: i < BODIES });
    c.Transform.x[eid] = feet.x;
    c.Transform.y[eid] = feet.y;
    c.Transform.z[eid] = feet.z;
    c.Velocity.x[eid] = c.Velocity.y[eid] = c.Velocity.z[eid] = 0;
    c.CharacterBody.grounded[eid] = false;
    all.push(eid);
  }
  physics.step();
  let moves = 0;
  const real = physics.moveCharacter.bind(physics);
  physics.moveCharacter = (eid, delta, grounded) => {
    moves++;
    return real(eid, delta, grounded);
  };
  const run = characterMotorSystem.setup({ rng, world, physics });
  const until = new Map<number, number>();
  let skipped = 0;
  let gone: ReturnType<PhysicsWorld['addPrimitive']> | null = null;
  const step = (tick: number) => {
    for (const eid of all) {
      if ((until.get(eid) ?? 0) > tick) continue;
      until.set(eid, tick + rng.int(5, 90));
      // At a trunk's middle, as an enemy after somebody behind it; half the time it stands.
      const t = trunks[rng.int(0, trunks.length - 1)]!.position;
      const dx = t.x - c.Transform.x[eid]!;
      const dz = t.z - c.Transform.z[eid]!;
      const speed = rng.next() < 0.5 ? 0 : rng.float(0.5, 6) / Math.max(0.01, Math.hypot(dx, dz));
      c.Velocity.x[eid] = dx * speed;
      c.Velocity.z[eid] = dz * speed;
    }
    // The static world changes now and then: a post put up into a body that stands still, which
    // has to give way at once, and taken away again.
    if (tick % 70 === 40) {
      const still = all.find((e) => c.Velocity.x[e] === 0 && c.Velocity.z[e] === 0) ?? all[0]!;
      until.set(still, tick + 10);
      gone = physics.addPrimitive(trunk(c.Transform.x[still]! + 0.4, c.Transform.z[still]!, 0.3));
    } else if (tick % 70 === 69 && gone) physics.removeStatic(gone);
    moves = 0;
    run({ world, c, physics, tick, dt: DT } as unknown as SimContext);
    skipped += all.length - moves;
    physics.step();
    return all.flatMap((eid) => [
      c.Transform.x[eid]!,
      c.Transform.y[eid]!,
      c.Transform.z[eid]!,
      c.Velocity.y[eid]!,
      Number(c.CharacterBody.grounded[eid]!),
    ]);
  };
  return { step, skipped: () => skipped, dispose: () => physics.dispose() };
}

describe('bodies at rest in random worlds', () => {
  it.each([0, 1, 2])('end every tick exactly as with the full controller, in world %i', (w) => {
    const a = motor(`rest-${w}`, true);
    const b = motor(`rest-${w}`, false);
    // Long enough for a post to go up, come down and go up again.
    for (let tick = 1; tick <= 120; tick++) {
      const [p, q] = [a.step(tick), b.step(tick)];
      const wrong = p.findIndex((v, i) => !Object.is(v, q[i]));
      if (wrong >= 0) {
        expect.fail(`tick ${tick}, body ${Math.floor(wrong / 5)}: ${p[wrong]} is not ${q[wrong]}`);
      }
    }
    expect(b.skipped()).toBe(0);
    expect(a.skipped()).toBeGreaterThan(50);
    a.dispose();
    b.dispose();
  });
});
