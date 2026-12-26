import { EnemyType, loadGameContent, MovesetType } from '@fch/content';
import { emptyInput, INPUT_BUTTON, type InputCommand } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { crouchTicks, DEFAULT_MOVEMENT } from '../src/movement';
import { FLAT_GROUND, type StaticWorldData } from '../src/physics/static-world';
import { Predictor } from '../src/prediction';
import { createSim, type PlayerMotionState } from '../src/sim';
import { runPredictionHarness, type InputRecording } from './prediction-harness';

/* #333: crouching makes the player smaller, and a low roof keeps them down until there is room. */
const { CROUCH, JUMP, DODGE, ATTACK_LIGHT } = INPUT_BUTTON;
const TICKS = crouchTicks(DEFAULT_MOVEMENT);
const LOW = DEFAULT_MOVEMENT.crouchHeight;

/** Flat ground with a slab over z -6 to -2, `under` metres above it. */
const roofed = (under: number): StaticWorldData => ({
  ...FLAT_GROUND,
  primitives: [
    {
      shape: { type: 'BOX', halfExtents: { x: 5, y: 0.2, z: 2 } },
      position: { x: 0, y: under + 0.2, z: -4 },
    },
  ],
});

function start(staticWorld: StaticWorldData, at = { x: 0, z: 0 }) {
  const sim = createSim({ seed: 's', mode: 'SINGLE_PLAYER', staticWorld });
  sim.addPlayer('p', { displayName: 'P' });
  const state = () => sim.getPlayerMotion('p') as PlayerMotionState;
  sim.setPlayerMotion('p', { ...state(), ...at, y: 0.05, yaw: 0 });
  let seq = 0;
  const run = (ticks: number, buttons = 0, over: Partial<InputCommand> = {}) => {
    for (let i = 0; i < ticks; i++) {
      sim.applyInput('p', { ...emptyInput(++seq, sim.tick + 1), buttons, ...over });
      sim.tickOnce();
    }
    return state();
  };
  const height = () =>
    Object.values(sim.snapshot().entities).find((e) => e.kind === 'PLAYER')?.combat?.body?.height;
  run(5);
  return { sim, state, run, height };
}

describe('a smaller body (#333)', () => {
  it('goes down and up over the drawn time, never in one tick', () => {
    const p = start(FLAT_GROUND);
    expect(p.height()).toBeUndefined(); // a standing player's size
    const seen: number[] = [];
    for (let i = 0; i < TICKS; i++) {
      p.run(1, CROUCH);
      seen.push(p.height()!);
    }
    expect(seen.at(-1)).toBeCloseTo(LOW, 5);
    const steps = [1.8, ...seen].slice(0, -1).map((h, i) => h - seen[i]!);
    for (const s of steps) expect(s).toBeCloseTo((1.8 - LOW) / TICKS, 5);
    p.run(TICKS - 1);
    expect(p.height()).toBeLessThan(1.8);
    p.run(1);
    expect(p.height()).toBeUndefined();
    expect(p.state().y).toBeLessThan(0.05); // feet never left the ground
    p.sim.dispose();
  });
});

describe('under a low roof (#333)', () => {
  const forward = { moveY: 1 };

  it('stops one who stands, and lets one who crouches through', () => {
    const p = start(roofed(1.5));
    expect(p.run(40, 0, forward).z).toBeGreaterThan(-1.7);
    p.run(TICKS, CROUCH);
    expect(p.run(100, CROUCH, forward).z).toBeLessThan(-6.5);
    p.sim.dispose();
  });

  it('keeps them down when the button is let go, and up by themselves at every edge', () => {
    // In at the front; out forwards, backwards and sideways.
    for (const way of [
      { moveX: 0, moveY: 1 },
      { moveX: 0, moveY: -1 },
      { moveX: 1, moveY: 0 },
      { moveX: -1, moveY: 0 },
    ]) {
      const p = start(roofed(1.5));
      p.run(TICKS, CROUCH);
      while (p.state().z > -4) p.run(1, CROUCH, forward);
      const inside = p.run(20);
      expect(inside.mode).toBe('CROUCH');
      expect(p.height()).toBeCloseTo(LOW, 5);
      let last = inside;
      let up = 0;
      for (let i = 0; i < 160; i++) {
        const now = p.run(1, 0, way);
        const h = p.height() ?? 1.8;
        const covered = Math.abs(now.x) < 5 && now.z < -2 && now.z > -6;
        // Its middle under the slab: never taller than the gap.
        if (covered) expect(h, JSON.stringify(now)).toBeLessThan(1.5);
        expect(now.y).toBeGreaterThan(-0.01);
        expect(now.y).toBeLessThan(0.06);
        expect(Math.hypot(now.x - last.x, now.z - last.z)).toBeLessThan(0.2);
        if (h === 1.8) up++;
        last = now;
      }
      expect(up, JSON.stringify(way)).toBeGreaterThan(10);
      p.sim.dispose();
    }
  });

  it('allows no jump, dodge or swing there, and saves none up for later', () => {
    const p = start(roofed(1.5));
    p.run(TICKS, CROUCH);
    while (p.state().z > -4) p.run(1, CROUCH, forward);
    p.run(5);
    for (const button of [JUMP, DODGE, ATTACK_LIGHT]) {
      const s = p.run(3, button);
      expect(s.grounded).toBe(true);
      expect(s.combat.action).toBe('NONE');
      expect(s.combat.buffered).toBeNull();
      p.run(2);
    }
    p.sim.dispose();
  });

  it('is no roof when there is room, nor is a wall beside them', () => {
    const p = start(roofed(1.9), { x: 0, z: -4 });
    p.run(10, CROUCH);
    p.run(TICKS);
    expect(p.height()).toBeUndefined();
    p.sim.dispose();
    const wall: StaticWorldData = {
      ...FLAT_GROUND,
      primitives: [
        {
          shape: { type: 'BOX', halfExtents: { x: 5, y: 2, z: 0.2 } },
          position: { x: 0, y: 2, z: -1.5 },
        },
      ],
    };
    const q = start(wall);
    q.run(60, CROUCH, forward);
    q.run(TICKS, 0, forward);
    expect(q.height()).toBeUndefined();
    q.sim.dispose();
  });

  it('is found by a player put there without a word of how low they were (a rejoin)', () => {
    const staticWorld = roofed(1.5);
    const p = start(staticWorld);
    p.run(TICKS, CROUCH);
    while (p.state().z > -4) p.run(1, CROUCH, forward);
    const { low: _, ...rest } = p.run(5);
    const predictor = new Predictor({ staticWorld }, rest);
    const cmd = { ...emptyInput(1, 1), moveY: 1 };
    const s = predictor.predict(cmd);
    expect(s.mode).toBe('CROUCH');
    expect(s.low).toBe(TICKS);
    expect(Math.hypot(s.x - rest.x, s.z - rest.z)).toBeLessThan(0.15);
    predictor.dispose();
    p.sim.dispose();
  });
});

describe('prediction (#333)', () => {
  // Down, under the slab, let go inside, out the other side, up, and back again.
  const recording: InputRecording = Array.from({ length: 300 }, (_, t) => ({
    moveX: t % 50 < 10 ? 0.4 : 0,
    moveY: t < 150 ? 1 : -1,
    yaw: 0,
    pitch: 0,
    buttons: t % 60 < 25 ? CROUCH : 0,
  }));

  it.each([0, 2])('never corrects a crouch or a low roof, %i ticks away each way', (ticks) => {
    const result = runPredictionHarness(recording, {
      upTicks: ticks,
      downTicks: ticks,
      staticWorld: roofed(1.5),
      start: { x: 0, z: 0, yaw: 0 },
    });
    expect(Math.max(...result.corrections)).toBeLessThan(1e-3);
  });
});

describe('swings (#333)', () => {
  const move = {
    windupMs: 100,
    activeMs: 100,
    recoveryMs: 200,
    damageMultiplier: 1,
    staminaCost: 0,
    arcDegrees: 60,
  };
  const content = loadGameContent().register([
    MovesetType.define({
      id: 'moveset.test-swings',
      hitRadius: 0.25,
      light: { ...move, flat: true },
      heavy: move,
    }),
  ]);

  function struck(height: number, buttons: number, held: number): boolean {
    const sim = createSim({ seed: 's', mode: 'SINGLE_PLAYER', staticWorld: FLAT_GROUND, content });
    const player = sim.addPlayer('p', { displayName: 'P' });
    let seq = 0;
    const tick = () => {
      sim.applyInput('p', { ...emptyInput(++seq, sim.tick + 1), buttons: held });
      sim.tickOnce();
      return sim.events.drain().some((e) => e.type === 'ENTITY_DAMAGED' && e.entityId === player);
    };
    for (let i = 0; i < 10; i++) tick();
    const p = sim.getPlayerMotion('p')!;
    const foe = sim.spawnCombatant({
      faction: 'hollow',
      position: { x: p.x, y: 0, z: p.z - 1.3 },
      yaw: Math.PI,
      healthMax: 100,
      moveset: 'moveset.test-swings',
      stats: { DAMAGE: 5, REACH: 1.2 },
      hitbox: { radius: 0.4, height },
    });
    sim.setCombatantControl(foe, { buttons, yaw: Math.PI });
    let hit = false;
    for (let i = 0; i < 12; i++) hit = tick() || hit;
    sim.dispose();
    return hit;
  }

  it('a high, flat one from someone their size passes over a crouched player', () => {
    expect(struck(1.8, ATTACK_LIGHT, 0)).toBe(true);
    expect(struck(1.8, ATTACK_LIGHT, CROUCH)).toBe(false);
  });

  it('a tall enemy strikes down at both, and every other swing follows the target down', () => {
    for (const held of [0, CROUCH]) {
      expect(struck(2.6, ATTACK_LIGHT, held)).toBe(true);
      expect(struck(1.8, INPUT_BUTTON.ATTACK_HEAVY, held)).toBe(true);
    }
  });
});

describe('sight (#333)', () => {
  const content = loadGameContent().register([
    EnemyType.define({
      id: 'enemy.test-watcher',
      name: 'Watcher',
      model: 'models/test',
      healthMax: 60,
      xpTier: 1,
      perception: { sightRange: 20, darkSightFactor: 1, nearSenseRadius: 1, hearing: 0 },
    } as Parameters<typeof EnemyType.define>[0]),
  ]);

  /** Whether an enemy 8 m off notices them, a wall 1.2 m high standing `wall` metres in front. */
  function seen(held: number, wall: number | null): boolean {
    const staticWorld: StaticWorldData = {
      ...FLAT_GROUND,
      primitives:
        wall !== null
          ? [
              {
                shape: { type: 'BOX', halfExtents: { x: 6, y: 0.6, z: 0.1 } },
                position: { x: 0, y: 0.6, z: -wall },
              },
            ]
          : [],
    };
    const sim = createSim({ seed: 's', mode: 'MULTIPLAYER', staticWorld, content });
    const player = sim.addPlayer('p', { displayName: 'P' });
    sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x: 0, y: 0.05, z: 0 });
    let seq = 0;
    const run = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        sim.applyInput('p', { ...emptyInput(++seq, sim.tick + 1), buttons: held });
        sim.tickOnce();
      }
    };
    run(10);
    const eid = sim.spawnEnemy('enemy.test-watcher', { x: 0, z: -8 }, Math.PI);
    run(8);
    const noticed = sim.getAi(eid)!.awareness[player] !== undefined;
    sim.dispose();
    return noticed;
  }

  it('hides a crouched player behind a 1.2 m wall and no standing one, right behind it or 2 m off', () => {
    for (const wall of [0.5, 1, 2]) {
      expect(seen(0, wall), `standing, ${wall} m`).toBe(true);
      expect(seen(CROUCH, wall), `crouched, ${wall} m`).toBe(false);
    }
    expect(seen(CROUCH, null)).toBe(true);
  });
});

describe('enemies round a crouched player (#333)', () => {
  /** The nearest any of them comes, centre to centre, over ten seconds (m). */
  function nearest(kind: string, enemies: number, push: Partial<InputCommand>) {
    const sim = createSim({
      seed: 'near',
      mode: 'MULTIPLAYER',
      content: loadGameContent(),
      staticWorld: FLAT_GROUND,
      config: { combat: { playerHealthMax: 1e5 } },
    });
    sim.addPlayer('p', { displayName: 'P' });
    sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x: 0, y: 0.05, z: 0 });
    // From in front, where the player sees them coming.
    const ids = Array.from({ length: enemies }, (_, k) =>
      sim.spawnEnemy(kind, { x: (k - (enemies - 1) / 2) * 1.2, z: -4 }, Math.PI),
    );
    let near = Infinity;
    for (let i = 1; i <= 200; i++) {
      sim.applyInput('p', { ...emptyInput(i, sim.tick + 1), ...push });
      sim.tickOnce();
      const me = sim.getPlayerMotion('p')!;
      const { entities } = sim.snapshot();
      for (const id of ids) {
        const at = entities[id]!.transform!;
        near = Math.min(near, Math.hypot(at.x - me.x, at.z - me.z));
      }
    }
    sim.dispose();
    return near;
  }

  it.each([
    ['enemy.hollowed', 1],
    ['enemy.hollowed', 3],
    ['enemy.rattler', 1],
    ['enemy.rattler', 3],
  ] as const)('%s, %i at once: come no nearer than to one who stands', (kind, enemies) => {
    const stands = nearest(kind, enemies, {});
    // They did come.
    expect(stands).toBeLessThan(2);
    expect(nearest(kind, enemies, { buttons: CROUCH })).toBeGreaterThan(stands - 0.02);
  });
});
