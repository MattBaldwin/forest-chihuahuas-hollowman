import { SERVER_TICK_HZ } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { PhysicsWorld, GRAVITY } from '../src/physics/physics-world';
import { FLAT_GROUND, axisAngle, type StaticWorldData } from '../src/physics/static-world';
import { createSim } from '../src/sim';

const DT = 1 / SERVER_TICK_HZ;

/** Drive one character with a constant horizontal velocity, applying gravity like the motor system. */
function simulate(
  world: StaticWorldData,
  start: { x: number; y: number; z: number },
  vel: { x: number; z: number },
  ticks: number,
) {
  const physics = new PhysicsWorld(DT);
  physics.addStaticWorld(world);
  physics.step();
  physics.addCharacter(1, start);
  let vy = 0;
  let pos = { ...start, grounded: false };
  const trace: (typeof pos)[] = [];
  for (let i = 0; i < ticks; i++) {
    vy += GRAVITY * DT;
    pos = physics.moveCharacter(1, { x: vel.x * DT, y: vy * DT, z: vel.z * DT });
    if (pos.grounded && vy < 0) vy = 0;
    physics.step();
    trace.push(pos);
  }
  physics.dispose();
  return { final: pos, trace };
}

const box = (
  x: number,
  y: number,
  z: number,
  hx: number,
  hy: number,
  hz: number,
  rotation?: { x: number; y: number; z: number; w: number },
) => ({
  shape: { type: 'BOX' as const, halfExtents: { x: hx, y: hy, z: hz } },
  position: { x, y, z },
  ...(rotation ? { rotation } : {}),
});

describe('kinematic character controller', () => {
  it('falls onto the ground and becomes grounded', () => {
    const { final, trace } = simulate(FLAT_GROUND, { x: 0, y: 5, z: 0 }, { x: 0, z: 0 }, 60);
    expect(trace[0]?.grounded).toBe(false);
    expect(final.grounded).toBe(true);
    expect(final.y).toBeCloseTo(0, 1);
    expect(final.y).toBeGreaterThanOrEqual(-0.01);
  });

  it('walks up a 25° slope', () => {
    const angle = (25 * Math.PI) / 180;
    // Ramp rising towards +x, starting at x = 2.
    const ramp = box(
      2 + 5 * Math.cos(angle),
      5 * Math.sin(angle) - 0.5 * Math.cos(angle),
      0,
      5,
      0.5,
      3,
      axisAngle(0, 0, 1, angle),
    );
    const world: StaticWorldData = { ...FLAT_GROUND, primitives: [ramp] };
    const { final } = simulate(world, { x: 0, y: 0.05, z: 0 }, { x: 3, z: 0 }, 60);
    expect(final.x).toBeGreaterThan(5);
    expect(final.y).toBeGreaterThan(1.2);
    expect(final.y).toBeCloseTo(Math.tan(angle) * (final.x - 2), 0);
    expect(final.grounded).toBe(true);
  });

  it('cannot climb a 60° slope', () => {
    const angle = (60 * Math.PI) / 180;
    const ramp = box(
      2 + 5 * Math.cos(angle),
      5 * Math.sin(angle) - 0.5 * Math.cos(angle),
      0,
      5,
      0.5,
      3,
      axisAngle(0, 0, 1, angle),
    );
    const world: StaticWorldData = { ...FLAT_GROUND, primitives: [ramp] };
    const { final } = simulate(world, { x: 0, y: 0.05, z: 0 }, { x: 3, z: 0 }, 60);
    expect(final.y).toBeLessThan(1);
  });

  it('is blocked by a wall', () => {
    const wall = box(3, 2, 0, 0.25, 2, 5);
    const world: StaticWorldData = { ...FLAT_GROUND, primitives: [wall] };
    const { final } = simulate(world, { x: 0, y: 0.05, z: 0 }, { x: 4, z: 0 }, 60);
    // Wall face at x = 2.75; capsule radius 0.35 keeps the centre at most ~2.4.
    expect(final.x).toBeLessThan(2.45);
    expect(final.x).toBeGreaterThan(2.3);
  });

  it('slides along a wall it hits at an angle', () => {
    const wall = box(3, 2, 0, 0.25, 2, 20);
    const world: StaticWorldData = { ...FLAT_GROUND, primitives: [wall] };
    const { final } = simulate(world, { x: 0, y: 0.05, z: 0 }, { x: 3, z: 3 }, 60);
    expect(final.x).toBeLessThan(2.45);
    expect(final.z).toBeGreaterThan(6);
  });

  it('steps up a low step automatically', () => {
    const step = box(3, 0.1, 0, 1, 0.1, 3); // 0.2 m high
    const world: StaticWorldData = { ...FLAT_GROUND, primitives: [step] };
    const { final } = simulate(world, { x: 0, y: 0.05, z: 0 }, { x: 2, z: 0 }, 35);
    expect(final.x).toBeGreaterThan(2.5);
    expect(final.x).toBeLessThan(4); // still on top of the step (x in [2, 4])
    expect(final.y).toBeCloseTo(0.2, 1);
  });

  it('stands on a heightfield built from worldgen data', () => {
    // 4×4 cells of 2 m, a plateau of height 3 everywhere.
    const heights = new Array(25).fill(3);
    const world: StaticWorldData = {
      heightfields: [{ rows: 4, cols: 4, heights, cellSize: 2, centerX: 0, centerZ: 0 }],
    };
    const { final } = simulate(world, { x: 1, y: 6, z: 1 }, { x: 0, z: 0 }, 60);
    expect(final.grounded).toBe(true);
    expect(final.y).toBeCloseTo(3, 1);
  });

  it('maps heightfield rows to +Z and columns to +X', () => {
    const physics = new PhysicsWorld(DT);
    // 2×2 cells of 1 m centred at origin; only the sample at row 2 (z=+1), col 0 (x=-1) is high.
    const heights = [0, 0, 0, 0, 0, 0, 5, 0, 0];
    physics.addHeightfield({ rows: 2, cols: 2, heights, cellSize: 1, centerX: 0, centerZ: 0 });
    physics.step();
    expect(physics.groundHeightAt(-0.99, 0.99)).toBeGreaterThan(4);
    expect(physics.groundHeightAt(0.99, -0.99)).toBeCloseTo(0, 3);
    expect(() =>
      physics.addHeightfield({
        rows: 2,
        cols: 2,
        heights: [1, 2],
        cellSize: 1,
        centerX: 0,
        centerZ: 0,
      }),
    ).toThrow(RangeError);
    physics.dispose();
  });

  it('supports every primitive shape and reports ground height', () => {
    const physics = new PhysicsWorld(DT);
    physics.addStaticWorld({
      primitives: [
        { shape: { type: 'SPHERE', radius: 1 }, position: { x: 10, y: 0, z: 0 } },
        { shape: { type: 'CAPSULE', halfHeight: 1, radius: 0.5 }, position: { x: 20, y: 0, z: 0 } },
        { shape: { type: 'CYLINDER', halfHeight: 2, radius: 1 }, position: { x: 30, y: 0, z: 0 } },
      ],
    });
    physics.step();
    expect(physics.groundHeightAt(10, 0)).toBeCloseTo(1, 3);
    expect(physics.groundHeightAt(20, 0)).toBeCloseTo(1.5, 3);
    expect(physics.groundHeightAt(30, 0)).toBeCloseTo(2, 3);
    expect(physics.groundHeightAt(50, 0)).toBeNull();
    physics.dispose();
  });

  it('manages character bodies', () => {
    const physics = new PhysicsWorld(DT);
    physics.addCharacter(7, { x: 0, y: 0, z: 0 });
    expect(physics.hasCharacter(7)).toBe(true);
    expect(() => physics.addCharacter(7, { x: 0, y: 0, z: 0 })).toThrow();
    physics.setCharacterPosition(7, { x: 5, y: 1, z: 2 });
    const moved = physics.moveCharacter(7, { x: 0, y: 0, z: 0 });
    expect(moved.x).toBeCloseTo(5);
    expect(moved.y).toBeCloseTo(1);
    physics.removeCharacter(7);
    physics.removeCharacter(7);
    expect(physics.hasCharacter(7)).toBe(false);
    expect(() => physics.moveCharacter(7, { x: 0, y: 0, z: 0 })).toThrow();
    expect(() => physics.setCharacterPosition(7, { x: 0, y: 0, z: 0 })).toThrow();
    physics.dispose();
  });
});

describe('sim physics integration', () => {
  it('players spawn on the ground and settle grounded', () => {
    const sim = createSim({ seed: 'p', mode: 'SINGLE_PLAYER' });
    const eid = sim.addPlayer('p', { displayName: 'P' });
    for (let i = 0; i < 20; i++) sim.tickOnce();
    const p = sim.snapshot().entities[eid];
    expect(p?.player?.grounded).toBe(true);
    expect(p?.transform?.y).toBeCloseTo(0, 1);
    expect(sim.systemNames).toEqual([
      'phase-clock',
      'input',
      'observation', // #45: who looks at what, before the AI reads it
      'enemy-ai', // #44: before combat control, which acts on its buttons
      'headroom', // #333: before combat control and movement, which ask for room to stand
      'combat-control',
      'player-movement',
      'enemy-movement', // #44: after combat control's movement modifiers
      'soft-bodies', // #331: players and enemies pushed apart, then moved by the motor
      'knockback', // #310: after everything that steers a body, before its motor
      'character-motor',
      'physics-step',
      'combat-hits',
      'downed', // #42: after combat has dealt the tick's blows
      'light',
      'campfire', // #52: after the light system burnt the fire's fuel
      'mark', // #51: after the AI decided who it went for
      'interaction',
      'xp-awards',
      'exhaustion', // #337: last, it reports where the tick ended
    ]);
    sim.removePlayer('p');
    expect(sim.physics.hasCharacter(eid)).toBe(false);
    sim.dispose();
  });

  it('spawns players on top of worldgen terrain', () => {
    const heights = new Array(121).fill(4);
    const sim = createSim({
      seed: 'p',
      mode: 'SINGLE_PLAYER',
      staticWorld: {
        heightfields: [{ rows: 10, cols: 10, heights, cellSize: 4, centerX: 0, centerZ: 0 }],
      },
    });
    const eid = sim.addPlayer('p', { displayName: 'P' });
    for (let i = 0; i < 10; i++) sim.tickOnce();
    expect(sim.snapshot().entities[eid]?.transform?.y).toBeCloseTo(4, 1);
    sim.dispose();
  });
});
