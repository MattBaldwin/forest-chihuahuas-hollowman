import { EnemyType, loadGameContent } from '@fch/content';
import { SERVER_TICK_HZ as TPS } from '@fch/protocol';
import { createSim, FLAT_GROUND, initSim } from '@fch/sim';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { foeAtHandYaw, yawToward } from '../src/input/touch/aim-assist';
import { PlayerInput } from '../src/input/player-input';
import { gameStore } from '../src/state/game-store';

/**
 * A tap on Attack strikes at whoever is at hand, on any side (#310). With the straggler behind, six
 * taps punched the air in front, and the player went down: no thumb turns the view while the other
 * taps.
 */

const CONTENT = loadGameContent();
const KIND = CONTENT.require(EnemyType, 'enemy.hollowed');
const EIGHT = [0, 45, 90, 135, 180, 225, 270, 315];

/** Bare hands, the stick at rest, a tap every two seconds; the foe `aside` degrees off the view. */
function fight(aside: number, taps: number) {
  const sim = createSim({
    seed: 'behind',
    mode: 'SINGLE_PLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    enemySpawns: false,
    config: { combat: { playerHealthMax: 1e4 } },
  });
  const me = sim.addPlayer('ann', { displayName: 'Ann' });
  const at = sim.getPlayerMotion('ann')!;
  const away = (aside * Math.PI) / 180;
  const foe = sim.spawnEnemy(KIND.id, {
    x: at.x - Math.sin(away) * 1.4,
    z: at.z - Math.cos(away) * 1.4,
  });
  const el = Object.assign(new EventTarget(), {
    ownerDocument: new EventTarget(),
    requestPointerLock: () => Promise.resolve(),
  }) as unknown as HTMLElement;
  const input = new PlayerInput(el, () => ({ mouseSensitivity: 1, invertY: false }), vi.fn(), {
    swingAhead: () => {
      const c = sim.snapshot().entities[me]!.combat!;
      return c.action === 'LIGHT_ATTACK' && c.phase === 'WINDUP';
    },
  });
  let landed = 0;
  let taken = 0;
  for (let t = 0; t < (taps * 2 + 1) * TPS; t++) {
    const entities = sim.snapshot().entities;
    gameStore.setState({ localEntityId: me, entities });
    if (t % (2 * TPS) === TPS && t < taps * 2 * TPS) {
      input.touchAction('attackLight', true);
      input.touchAction('attackLight', false);
    }
    sim.applyInput('ann', input.sample(sim.tick + 1));
    sim.tickOnce();
    for (const e of sim.events.drain()) {
      if (e.type !== 'ENTITY_DAMAGED') continue;
      if (e.entityId === foe) landed++;
      if (e.entityId === me) taken++;
    }
  }
  input.dispose();
  return { landed, taken };
}

describe('a tap strikes whoever is at hand, on any side (#310)', () => {
  beforeAll(() => initSim());
  beforeEach(() => gameStore.setState({ localEntityId: null, entities: {}, stats: null }));

  it('from eight sides, a tap every two seconds: each lands, for about the same blows taken', () => {
    const all = EIGHT.map((aside) => fight(aside, 6));
    expect(all.map((f) => f.landed)).toEqual(EIGHT.map(() => 6));
    const taken = all.map((f) => f.taken);
    // They do strike back meanwhile, from behind as well.
    expect(Math.min(...taken)).toBeGreaterThan(2);
    expect(Math.max(...taken) - Math.min(...taken)).toBeLessThanOrEqual(1);
  });

  const enemy = (x: number, z: number, action: 'NONE' | 'DEFEATED' = 'NONE') => ({
    kind: 'ENEMY' as const,
    transform: { x, y: 0, z, yaw: 0 },
    combat: { health: 1, healthMax: 1, action, phase: 'NONE' as const },
  });
  const RIGHT = -Math.PI / 2;

  it('the nearest; of two about as near, the one in view; the one the stick points at first', () => {
    const at = (stick: number, foes: Record<number, ReturnType<typeof enemy>>) =>
      foeAtHandYaw(0, 0, 0, stick, foes, 1);
    const behind = yawToward(0, 0, 0, 1);
    const ahead = 0;
    expect(at(NaN, { 2: enemy(0, 1), 3: enemy(0, -2.5) })).toBeCloseTo(behind);
    expect(Math.abs(at(NaN, { 2: enemy(0, 1.2), 3: enemy(0, -1.5) }))).toBeCloseTo(ahead);
    // The stick, a little off, at the further one; at nobody, it is still the nearest.
    const three = { 2: enemy(0, 1), 3: enemy(0, -2.5), 4: enemy(2.8, 0) };
    expect(at(RIGHT + 0.4, three)).toBeCloseTo(RIGHT);
    expect(at(-RIGHT, three)).toBeCloseTo(behind);
    expect(at(NaN, { 2: enemy(0, 3.2), 3: enemy(0, 1, 'DEFEATED') })).toBeNaN();
  });

  it('in a chain, one on the side of the blow before rather than one a little nearer behind it (#372)', () => {
    const at = (blow: number, stick: number, foes: Record<number, ReturnType<typeof enemy>>) =>
      foeAtHandYaw(0, 0, 0, stick, foes, 1, blow);
    // As filmed: the one before them stepped back by a hand's breadth, and they span round to the left.
    const two = { 2: enemy(0, -1.8), 3: enemy(-1.6, -0.35) };
    expect(at(0, NaN, two)).toBeCloseTo(0);
    expect(at(yawToward(0, 0, -1.6, -0.35), NaN, two)).toBeCloseTo(yawToward(0, 0, -1.6, -0.35));
    // One right behind them, with nobody else near, is struck all the same; so is whom the stick points at.
    expect(Math.abs(at(0, NaN, { 2: enemy(0, 1), 3: enemy(0, -2.9) }))).toBeCloseTo(Math.PI);
    expect(at(0, -RIGHT, { 2: enemy(0, -1.4), 3: enemy(-1.4, 0) })).toBeCloseTo(-RIGHT);
  });

  it('the view is not jolted round to someone behind: the fight’s framing brings it', () => {
    gameStore.setState({
      localEntityId: 1,
      entities: {
        1: { kind: 'PLAYER', transform: { x: 0, y: 0, z: 0, yaw: 0 } },
        2: enemy(1, 1),
      },
    });
    const el = Object.assign(new EventTarget(), {
      ownerDocument: new EventTarget(),
    }) as unknown as HTMLElement;
    const input = new PlayerInput(el, () => ({ mouseSensitivity: 1, invertY: false }), vi.fn());
    input.touchAction('attackLight', true);
    expect(input.sample(1).yaw).toBeCloseTo(yawToward(0, 0, 1, 1));
    expect(input.state.look.yaw).toBe(0);
    input.dispose();
  });
});
