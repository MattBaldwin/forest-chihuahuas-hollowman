import { EnemyType, loadGameContent } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { runUpSpeed } from '../src/ai/run-up';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/*
 * Thrown back by a blow, an enemy starts again at a walk and runs up (#310). It was on the player at
 * its full sprint in its first tick, 1 m in 0.2 s, and looked as if a spring had pulled it back.
 */
const EAST = -Math.PI / 2;
const def = { walkSpeed: 1, runSpeed: 5, runUpMs: 400 };

/** Its speed (m/s) tick by tick from its first spawn: it runs in, is struck and comes again. */
function struck(runUpMs: number, content = loadGameContent()) {
  const hollowed = content.all(EnemyType).find((e) => e.runUpMs > 0)!;
  (hollowed as { runUpMs: number }).runUpMs = runUpMs;
  const sim = createSim({
    ...{ seed: 'run-up', mode: 'MULTIPLAYER', content, staticWorld: FLAT_GROUND },
    config: { combat: { playerHealthMax: 1e5 } },
  });
  sim.addPlayer('p', { displayName: 'P' });
  for (let i = 0; i < 5; i++) sim.tickOnce();
  // (A stick throws it back a step; fists hardly move it.)
  sim.giveItem('p', 'item.stick', 1);
  const itemInstanceId = sim.getInventory('p')!.slots.find((s) => s)!.instanceId;
  sim.handleIntent('p', { type: 'EQUIP', itemInstanceId, slot: 'MAIN_HAND' });
  sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x: 0, y: 0, z: 0 });
  const foe = sim.spawnEnemy(hollowed.id, { x: -9, z: 0 }, EAST)!;
  const speeds: { v: number; held: boolean }[] = [];
  let was = -9;
  for (let t = 1; t <= 6 * SERVER_TICK_HZ; t++) {
    // Three blows at it once it is there, then nothing.
    const near = was > -1.9;
    const buttons = near && t % 7 === 0 ? INPUT_BUTTON.ATTACK_LIGHT : 0;
    const base = { moveX: 0, moveY: 0, yaw: -EAST, pitch: 0, buttons };
    sim.applyInput('p', { seq: t, tick: sim.tick + 1, ...base });
    sim.tickOnce();
    const at = sim.snapshot().entities[foe]?.transform;
    const fighter = sim.getCombatant(foe);
    if (!at || !fighter || fighter.action === 'DEFEATED') break;
    speeds.push({ v: (at.x - was) * SERVER_TICK_HZ, held: fighter.action === 'STAGGER' });
    was = at.x;
  }
  sim.dispose();
  return { speeds, run: hollowed.runSpeed, walk: hollowed.walkSpeed };
}

/** Its speeds from where it first comes on again after a stagger. */
function comesAgain({ speeds }: ReturnType<typeof struck>): number[] {
  const freed = speeds.findIndex((s, i) => i > 0 && !s.held && speeds[i - 1]!.held);
  const on = speeds.slice(freed);
  const first = on.findIndex((s) => s.v > 0.5);
  if (freed < 0 || first < 0) throw new Error('It was not thrown back, or never came again.');
  return on.slice(first).map((s) => s.v);
}

describe('running up again after a blow (#310)', () => {
  it('goes from a walk to the full run over its time, and stays there', () => {
    expect(runUpSpeed(def, 0)).toBe(1);
    expect(runUpSpeed(def, 0.2)).toBeCloseTo(3);
    expect(runUpSpeed(def, 0.4)).toBe(5);
    expect(runUpSpeed(def, Infinity)).toBe(5);
  });

  it('without a time of its own an enemy runs at once, as before', () => {
    expect(runUpSpeed({ ...def, runUpMs: 0 }, 0)).toBe(5);
    expect(EnemyType.schema.shape.runUpMs.parse(undefined)).toBe(0);
  });

  it('one that was never struck comes in at its full run', () => {
    const { speeds, run } = struck(400);
    expect(Math.max(...speeds.slice(0, 40).map((s) => s.v))).toBeCloseTo(run, 1);
  });

  it('one thrown back does not start at its full run, and gets faster tick by tick', () => {
    const before = comesAgain(struck(0));
    const after = comesAgain(struck(400));
    expect(after[0]!).toBeLessThan(before[0]! / 2);
    expect(after[1]!).toBeGreaterThan(after[0]!);
  });
});
