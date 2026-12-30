import { DeathRulesType, loadGameContent } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ as TPS, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/**
 * Sent off stays sent off (#400): one sent away (`sendAway`: by the fire's hold by day, or by
 * mercy) heeds nobody for the rest of its time in the world, however near they come, unless it is
 * struck. Here mercy sends the night's wave away from a beaten player, who then stands beside one.
 */

const CONTENT = loadGameContent();
const RULES = CONTENT.require(DeathRulesType, 'death-rules.player');

describe('sent off stays sent off (#400)', () => {
  it('beside him for a minute he never goes for them; struck, he does', () => {
    const sim = createSim({
      seed: 'send-away',
      mode: 'SINGLE_PLAYER',
      content: CONTENT,
      staticWorld: FLAT_GROUND,
      campfireOn: true,
      nightWavesOn: true,
      enemySpawns: true,
      downedRulesOn: true,
      deathRules: RULES,
      config: { light: { ambient: { DAY: 0, DUSK: 0, NIGHT: 0, DAWN: 0 } } },
    });
    const me = sim.addPlayer('ann', { displayName: 'ann' });
    for (let i = 0; i < 4; i++) sim.mark!.add(me, 'LEFT_ALIVE', { enemyId: 'enemy.hollowed' });
    sim.skipToPhase('NIGHT');
    sim.campfire!.setLit(false);
    const events: SimEvent[] = [];
    let seq = 0;
    let spot: { x: number; z: number } | null = null;
    const step = (buttons = 0) => {
      if (spot) {
        const m = sim.getPlayerMotion('ann')!;
        sim.setPlayerMotion('ann', { ...m, x: spot.x, z: spot.z, vx: 0, vz: 0 });
      }
      sim.applyInput('ann', {
        seq: ++seq,
        tick: sim.tick + 1,
        moveX: 0,
        moveY: 0,
        yaw: 0,
        pitch: 0,
        buttons,
      });
      sim.tickOnce();
      events.push(...sim.events.drain());
    };
    const downed = () => events.some((e) => e.type === 'PLAYER_DOWNED');
    while (!downed() && sim.tick < 200 * TPS) step();
    expect(downed()).toBe(true);
    // Up again (single player wakes at camp), then the one sent off that is nearest.
    while (!events.some((e) => e.type === 'PLAYER_RESPAWNED') && sim.tick < 400 * TPS) step();
    const leavers = sim.waves!.members().filter((eid) => sim.getAi(eid)?.leaving);
    expect(leavers.length, 'mercy sent them off').toBeGreaterThan(0);
    const him = leavers[0]!;
    const beside = () => {
      const p = sim.snapshot().entities[him]!.transform!;
      // Just south of him, facing north (yaw 0): in reach, in plain sight.
      spot = { x: p.x, z: p.z + 1.1 };
    };
    const hurtBy = (eid: number) =>
      events.filter((e) => e.type === 'ENTITY_DAMAGED' && e.entityId === me && e.sourceId === eid)
        .length;
    const before = hurtBy(him);
    for (let t = 0; t < 60 * TPS; t++) {
      beside();
      step();
      const view = sim.getAi(him)!;
      expect(view.leaving, `still sent off at ${t / TPS} s`).toBe(true);
      expect(['CHASE', 'ATTACK']).not.toContain(view.state);
    }
    expect(hurtBy(him), 'he never struck').toBe(before);

    // Struck: he answers.
    let answered = false;
    for (let i = 0; i < 20 && !answered; i++) {
      beside();
      step(INPUT_BUTTON.ATTACK_LIGHT);
      for (let t = 0; t < 0.7 * TPS && !answered; t++) {
        beside();
        step();
        const view = sim.getAi(him)!;
        answered = !view.leaving && ['CHASE', 'ATTACK'].includes(view.state);
      }
    }
    expect(answered).toBe(true);
  });
});
