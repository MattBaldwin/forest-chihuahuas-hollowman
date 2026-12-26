import { EnemyType, loadGameContent, MovesetType } from '@fch/content';
import { INPUT_BUTTON, type SimEvent, TICK_MS } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/*
 * A blow a creature deals is seen coming (#310): from the moment it starts, a player who reacts in a
 * quarter of a second and dodges, whichever way, is not hit. Reviewed films had damage two frames
 * after the arms began to move, for want of a moveset of their own.
 */

const CONTENT = loadGameContent();
/** How long a player takes to see it and press (ms), and the tick the press waits for. */
const REACTION_MS = 250;
/** Those that attack from the ground with claws; a crow's dive is its own warning. */
const CLAWED = CONTENT.all(EnemyType).filter((e) => e.moveset?.endsWith('claws'));
const WAYS = {
  left: [-1, 0],
  right: [1, 0],
  back: [0, -1],
  'back and left': [-0.7, -0.7],
} as const;

/** One enemy against one player who dodges its first blow of `kind`, or stands there. */
function duel(id: string, kind: 'LIGHT' | 'HEAVY', way: readonly [number, number] | null) {
  const def = CONTENT.require(EnemyType, id);
  const only = {
    ...def,
    ai: { ...def.ai, heavyAttackShare: kind === 'HEAVY' ? 1 : 0 },
  };
  const content = Object.create(CONTENT, {
    get: {
      value: (type: { id: string }, key: string) =>
        key === id ? only : CONTENT.get(type as never, key),
    },
    require: {
      value: (type: { id: string }, key: string) =>
        key === id ? only : CONTENT.require(type as never, key),
    },
  }) as typeof CONTENT;
  const sim = createSim({
    seed: `${id} ${kind}`,
    mode: 'SINGLE_PLAYER',
    content,
    staticWorld: FLAT_GROUND,
  });
  sim.addPlayer('p', { displayName: 'P' });
  const me = sim.playerEntity('p')!;
  sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x: 0, y: 0, z: 0 });
  let seq = 0;
  let started = -1;
  let dealt: { attack: string; after: number } | null = null;
  let hurt = 0;
  for (let i = 0; i < 300; i++) {
    // A creature that stands still while seen strikes who is within its reach already.
    if (i === 5) sim.spawnEnemy(id, { x: 0, z: def.ai.movesOnlyWhenUnseen ? -1.5 : -3 }, Math.PI);
    const at = started < 0 ? -1 : (sim.tick - started) * TICK_MS;
    const press = way !== null && at >= REACTION_MS && at < REACTION_MS + TICK_MS;
    sim.applyInput('p', {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: press ? way[0] : 0,
      moveY: press ? way[1] : 0,
      yaw: 0,
      pitch: 0,
      buttons: press ? INPUT_BUTTON.DODGE : 0,
    });
    sim.tickOnce();
    for (const e of sim.events.drain() as SimEvent[]) {
      if (e.type === 'ATTACK_STARTED' && e.entityId !== me) {
        // The blow after it is another fight.
        if (dealt) return { ...dealt, hurt };
        started = e.tick;
        dealt = { attack: e.attack, after: e.windupMs };
      } else if (e.type === 'ENTITY_DAMAGED' && e.entityId === me) hurt += e.amount;
    }
  }
  return { attack: dealt?.attack, after: dealt?.after ?? 0, hurt };
}

describe('the blows of creatures', () => {
  it('have wind-ups of their own', () => {
    expect(CLAWED.map((e) => e.id)).toEqual(
      expect.arrayContaining(['enemy.hollowed', 'enemy.rattler', 'enemy.bark-skin']),
    );
    for (const e of CLAWED) {
      const { light, heavy } = CONTENT.require(MovesetType, e.moveset!);
      expect(light.windupMs, e.id).toBeGreaterThanOrEqual(300);
      expect(heavy.windupMs, e.id).toBeGreaterThan(light.windupMs);
    }
    const { light } = CONTENT.require(MovesetType, 'moveset.claws');
    expect(light.windupMs).toBeGreaterThanOrEqual(450);
    expect(light.windupMs).toBeLessThanOrEqual(550);
  });

  describe.each(CLAWED.map((e) => e.id))('%s', (id) => {
    it.each(['LIGHT', 'HEAVY'] as const)('%s: dodged on sight, any way', (kind) => {
      const still = duel(id, kind, null);
      expect(still.attack).toBe(kind);
      expect(still.hurt, 'who stands there is hit').toBeGreaterThan(0);
      for (const [name, way] of Object.entries(WAYS))
        expect(duel(id, kind, way).hurt, `dodging ${name}`).toBe(0);
    });
  });
});
