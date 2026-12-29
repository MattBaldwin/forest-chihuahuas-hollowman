import { DeathRulesType, loadGameContent } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/*
 * Enemies and the downed (#42 with #44): a creature drops a player who goes down and picks a
 * teammate who is still up; once the player is up again (revived, or respawned) it can go after
 * them again. One rule decides it (`isTargetable`: a DEFEATED fighter is no target).
 */

const RULES = loadGameContent().require(DeathRulesType, 'death-rules.player');
const ENEMY = 'enemy.practice-hollowed';
const FAR = 200;
const BLEED_OUT = 8;

function world() {
  const sim = createSim({
    seed: 'downed-ai',
    mode: 'MULTIPLAYER',
    staticWorld: FLAT_GROUND,
    // A short bleed-out (still longer than a revive), so the respawn case does not wait 40 s.
    // No peace after waking (#394; mercy.test.ts): here it is about who may be gone for at all.
    deathRules: { ...RULES, bleedOutSeconds: BLEED_OUT, peaceSeconds: 0 },
    downedRulesOn: true,
  });
  const ids = ['a', 'b', 'c'];
  const eid: Record<string, number> = {};
  for (const id of ids) eid[id] = sim.addPlayer(id, { displayName: id.toUpperCase() });
  const seq: Record<string, number> = {};
  const events: SimEvent[] = [];
  const step = (buttons: Record<string, number> = {}) => {
    for (const id of ids) {
      seq[id] = (seq[id] ?? 0) + 1;
      sim.applyInput(id, {
        seq: seq[id],
        tick: sim.tick + 1,
        moveX: 0,
        moveY: 0,
        yaw: 0,
        pitch: 0,
        buttons: buttons[id] ?? 0,
      });
    }
    sim.tickOnce();
    events.push(...sim.events.drain());
  };
  const place = (id: string, x: number, z: number) =>
    sim.setPlayerMotion(id, { ...sim.getPlayerMotion(id)!, x, y: 0, z, vx: 0, vy: 0, vz: 0 });
  /** Steps until `done`, at most `seconds`; true if it happened. */
  const until = (done: () => boolean, seconds: number) => {
    for (let i = 0; i < seconds * SERVER_TICK_HZ; i++) {
      if (done()) return true;
      step();
    }
    return done();
  };
  const knockDown = (id: string) => {
    const at = sim.getPlayerMotion(id)!;
    const brute = sim.spawnCombatant({
      faction: 'HOLLOW',
      position: { x: at.x, y: 0, z: at.z - 1.2 },
      yaw: Math.PI,
      healthMax: 1000,
      stats: { DAMAGE: 1000 },
    });
    sim.setCombatantControl(brute, { buttons: INPUT_BUTTON.ATTACK_HEAVY, yaw: Math.PI });
    step();
    sim.setCombatantControl(brute, { buttons: 0, yaw: Math.PI });
    const downed = () => events.some((e) => e.type === 'PLAYER_DOWNED' && e.entityId === eid[id]);
    expect(until(downed, 2)).toBe(true);
    sim.despawnCombatant(brute);
  };
  for (let i = 0; i < 10; i++) step();
  return { sim, eid, events, step, place, until, knockDown };
}

describe('enemies and the downed (#42, #44)', () => {
  it('drops a player who goes down, takes a teammate, and comes back for them once revived', () => {
    const w = world();
    const target = (enemy: number) => w.sim.getAi(enemy)?.target ?? null;
    // A stands 6 m in front of the enemy and B 8 m; C is far off.
    w.place('a', 0, 0);
    w.place('b', 3, 1.5);
    w.place('c', FAR, FAR);
    const enemy = w.sim.spawnEnemy(ENEMY, { x: 0, z: -6 }, Math.PI);
    expect(w.until(() => target(enemy) === w.eid.a, 5)).toBe(true);

    w.knockDown('a');
    // From the next tick (the AI runs before the downed rules within a tick) it lets A lie and
    // goes for B, who is still up, and never back to A while A is down.
    w.step();
    let backToA = false;
    const tookB = w.until(() => {
      backToA ||= target(enemy) === w.eid.a;
      return target(enemy) === w.eid.b;
    }, 5);
    expect(tookB).toBe(true);
    expect(backToA).toBe(false);

    // B gets clear; C comes and revives A, then leaves A alone in front of the enemy.
    w.place('b', FAR, -FAR);
    const at = w.sim.getPlayerMotion('a')!;
    w.place('c', at.x, at.z + 1.2);
    w.step();
    expect(
      w.sim.handleIntent('c', {
        type: 'BEGIN_INTERACTION',
        target: { kind: 'DOWNED_PLAYER', id: w.eid.a! },
      }),
    ).toEqual({ ok: true });
    const revived = () => w.events.some((e) => e.type === 'PLAYER_REVIVED');
    expect(w.until(revived, RULES.reviveSeconds + 2)).toBe(true);
    w.place('c', -FAR, FAR);
    expect(w.until(() => target(enemy) === w.eid.a, 8)).toBe(true);
    w.sim.dispose();
  });

  it('can go after a player again once they have bled out and respawned', () => {
    const w = world();
    const target = (enemy: number) => w.sim.getAi(enemy)?.target ?? null;
    w.place('a', 0, 0);
    w.place('b', FAR, FAR);
    w.place('c', -FAR, FAR);
    const enemy = w.sim.spawnEnemy(ENEMY, { x: 0, z: -6 }, Math.PI);
    expect(w.until(() => target(enemy) === w.eid.a, 5)).toBe(true);

    w.knockDown('a');
    expect(w.until(() => target(enemy) !== w.eid.a, 3)).toBe(true);
    const respawned = () => w.events.some((e) => e.type === 'PLAYER_RESPAWNED');
    expect(w.until(respawned, BLEED_OUT + 2)).toBe(true);
    expect(target(enemy)).not.toBe(w.eid.a);

    // Back up and walking where the enemy can see them: a target again.
    const pos = w.sim.snapshot().entities[enemy]!.transform!;
    w.place('a', pos.x, pos.z + 5);
    expect(w.until(() => target(enemy) === w.eid.a, 8)).toBe(true);
    w.sim.dispose();
  });
});
