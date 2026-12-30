import {
  INPUT_BUTTON,
  sanitizeInputCommand,
  type InputCommand,
  type SimEvent,
} from '@fch/protocol';
import { MovesetType } from '@fch/content';
import { describe, expect, it } from 'vitest';
import { rebasePush, stepInWanted } from '../src/combat/step-in';
import { defaultContent } from '../src/content';
import { forwardFromYaw, rightFromYaw } from '../src/movement';
import { FLAT_GROUND, type StaticWorldData } from '../src/physics/static-world';
import { motionBookkeeping, Predictor } from '../src/prediction';
import { createSim } from '../src/sim';

/* The opener steps in towards its target (#310): predicted exactly, capped, safe. */

const { ATTACK_LIGHT } = INPUT_BUTTON;

/** A block to stand on, 2 m high, whose edge is `edge` metres ahead of the player. */
const ledge = (edge: number): StaticWorldData => ({
  ...FLAT_GROUND,
  primitives: [
    {
      shape: { type: 'BOX', halfExtents: { x: 5, y: 1, z: 5 } },
      position: { x: 0, y: 1, z: 5 - edge },
    },
  ],
});
const wall = (ahead: number): StaticWorldData => ({
  ...FLAT_GROUND,
  primitives: [
    {
      shape: { type: 'BOX', halfExtents: { x: 5, y: 2, z: 0.1 } },
      position: { x: 0, y: 2, z: -ahead - 0.1 },
    },
  ],
});

/**
 * A player with a stick (or `bare` hands) at the origin facing -Z, and a client that predicts them. The client asks
 * for steps from where it last saw the target, `lag` ticks ago.
 */
function fight(
  world: StaticWorldData = FLAT_GROUND,
  y = 0,
  lag = 2,
  deepWaterAt?: (x: number, z: number) => boolean,
  bare = false,
) {
  const water = deepWaterAt ? { deepWaterAt } : {};
  const sim = createSim({ seed: 'step', mode: 'MULTIPLAYER', staticWorld: world, ...water });
  sim.addPlayer('p', { displayName: 'P' });
  if (!bare) {
    sim.giveItem('p', 'item.stick', 1);
    const stack = sim.getInventory('p')!.slots.find((s) => s?.itemId === 'item.stick')!;
    sim.handleIntent('p', { type: 'EQUIP', itemInstanceId: stack.instanceId, slot: 'MAIN_HAND' });
  }
  sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x: 0, y: y + 0.02, z: 0, yaw: 0 });
  for (let i = 0; i < 10; i++) sim.tickOnce();
  const now = sim.getPlayerMotion('p')!;
  const client = new Predictor(
    { staticWorld: world, ...water },
    { ...now, ...motionBookkeeping(now) },
  );
  for (const e of sim.events.drain() as SimEvent[])
    if (e.type === 'EQUIPMENT_CHANGED') client.setEquipment(e.equipment, e.stats);
  const target = (distance: number, aside = 0) =>
    sim.spawnCombatant({
      faction: 'HOLLOW',
      position: { x: now.x + aside, y, z: now.z - distance },
      yaw: Math.PI,
      healthMax: 5000,
    });
  let seq = 0;
  let worst = 0;
  const seen: number[] = [];
  const step = (foe: number | null | 'NOBODY', buttons = 0, extra: Partial<InputCommand> = {}) => {
    const cmd: InputCommand = {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons,
      ...extra,
    };
    if (foe !== null) {
      if (foe !== 'NOBODY') seen.push(sim.snapshot().entities[foe]!.transform!.z);
      const z = foe === 'NOBODY' ? -Infinity : seen[Math.max(0, seen.length - 1 - lag)]!;
      const { combat } = client.state;
      const winding = combat.attack && combat.elapsed + 1 < combat.attack.windup;
      const attack = winding ? combat.attack : client.previewAttack(buttons);
      const want = attack
        ? stepInWanted(attack, winding ? combat.elapsed + 1 : 0, client.state.z - z)
        : 0;
      if (want > 0) cmd.step = want;
    }
    sim.applyInput('p', cmd);
    sim.tickOnce();
    client.predict(cmd);
    const a = sim.getPlayerMotion('p')!;
    const b = client.state;
    worst = Math.max(worst, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
    return (sim.events.drain() as SimEvent[]).filter((e) => e.type === 'ENTITY_DAMAGED').length;
  };
  return { sim, step, target, start: now, at: () => sim.getPlayerMotion('p')!, off: () => worst };
}

describe('the opener steps in', () => {
  it('two chains in a row land every blow while the player stands still, predicted exactly', () => {
    const f = fight();
    const foe = f.target(1.35);
    let hits = 0;
    let swings = 0;
    while (swings < 6) {
      hits += f.step(foe, ATTACK_LIGHT);
      swings++;
      for (let i = 0; i < 11; i++) hits += f.step(foe);
    }
    for (let i = 0; i < 12; i++) hits += f.step(foe);
    expect(hits).toBe(6);
    expect(f.off()).toBe(0);
    const gap = f.at().z - f.sim.snapshot().entities[foe]!.transform!.z;
    expect(gap).toBeGreaterThan(1);
  });

  it('closes on a target out of reach, stops short of its body, and is still when it strikes', () => {
    for (const from of [2.0, 2.3, 2.5]) {
      const f = fight();
      const foe = f.target(from);
      let hits = f.step(foe, ATTACK_LIGHT);
      let struckAt: number | null = null;
      for (let i = 0; i < 10; i++) {
        hits += f.step(foe);
        if (hits && struckAt === null) struckAt = f.at().z;
      }
      expect(hits, `from ${from} m`).toBe(1);
      expect(f.at().z).toBe(struckAt);
      expect(from + f.at().z).toBeGreaterThan(1.3);
      expect(f.start.z - f.at().z).toBeLessThanOrEqual(0.81);
    }
  });

  it('stays put for a target near enough', () => {
    for (const from of [0.8, 1.35]) {
      const f = fight();
      const foe = f.target(from);
      f.step(foe, ATTACK_LIGHT);
      for (let i = 0; i < 10; i++) f.step(foe);
      expect(f.start.z - f.at().z, `from ${from} m`).toBeLessThan(0.005);
    }
  });

  it('stands where it is with nobody in reach, however often it swings, predicted exactly', () => {
    for (const from of [null, 3.6, 6]) {
      const f = fight();
      const foe = from === null ? 'NOBODY' : f.target(from);
      f.step(foe, ATTACK_LIGHT);
      // The whole chain: swings at the air used to carry a player out of the firelight (#394).
      for (let i = 1; i < 60; i++) f.step(foe, i % 5 === 0 ? ATTACK_LIGHT : 0);
      expect(f.at().stamina).toBeLessThan(75);
      expect(Math.abs(f.start.z - f.at().z), `from ${from} m`).toBeLessThan(0.01);
      expect(f.off()).toBe(0);
    }
  });

  it('the finisher reaches for its target, as far as it takes and no further', () => {
    const { chain } = defaultContent().require(MovesetType, 'moveset.club');
    const most = chain[1]!.stepIn;
    for (const more of [0, 0.3, 0.6, 0.9]) {
      const f = fight();
      // Two swings at nobody, then someone to finish off.
      let foe: number | null = null;
      let from = 0;
      let struckAt: number | null = null;
      for (let i = 0; i < 60 && struckAt === null; i++) {
        const before = f.at();
        if (before.combat.attack?.step === 1 && foe === null && before.combat.elapsed >= 5) {
          from = before.z;
          foe = f.target(f.start.z - before.z + 1.5 + more);
        }
        if (f.step(foe, i % 4 === 0 ? ATTACK_LIGHT : 0)) struckAt = f.at().z;
      }
      expect(struckAt, `${more} m further`).not.toBeNull();
      expect(from - struckAt!).toBeGreaterThan(more - 0.2);
      expect(from - struckAt!).toBeLessThanOrEqual(Math.min(most, more + 0.35) + 0.01);
      expect(f.off()).toBe(0);
    }
  });

  it('never goes through somebody in between', () => {
    const f = fight();
    const between = f.target(1);
    f.step(null, ATTACK_LIGHT, { step: 0.5 });
    for (let i = 0; i < 20; i++) f.step(null, 0, { step: 0.5 });
    const gap = f.at().z - f.sim.snapshot().entities[between]!.transform!.z;
    expect(gap).toBeGreaterThan(0.55);
  });

  it('never goes into deep water', () => {
    for (const shore of [0.5, 0.7, 1]) {
      const f = fight(FLAT_GROUND, 0, 2, (_x, z) => z < -shore);
      f.step(null, ATTACK_LIGHT, { step: 0.5 });
      for (let i = 0; i < 20; i++) f.step(null, 0, { step: 0.5 });
      expect(f.start.z - f.at().z, `shore ${shore} m ahead`).toBeLessThan(shore);
      expect(f.off()).toBe(0);
    }
  });

  it('no backhand lands from further off than it is drawn to reach, on the move either', () => {
    for (const [moveX, moveY] of [
      [0, 0.3],
      [0.6, 0],
      [0, -0.6],
    ] as const)
      for (let from = 1; from < 2.4; from += 0.2) {
        const f = fight();
        const foe = f.target(from);
        for (let i = 0; i < 14; i++) {
          const hit = f.step(foe, i % 7 < 2 ? ATTACK_LIGHT : 0, { moveX, moveY });
          const { x, z, combat } = f.at();
          if (!hit || combat.attack?.step !== 1) continue;
          const at = f.sim.snapshot().entities[foe]!.transform!;
          expect(Math.hypot(at.x - x, at.z - z), `from ${from} m`).toBeLessThan(1.9);
        }
      }
  });

  it('is capped however much a command asks for', () => {
    const f = fight();
    f.step(null, ATTACK_LIGHT, { step: 0.5 });
    for (let i = 0; i < 20; i++) f.step(null, 0, { step: 0.5 });
    expect(f.start.z - f.at().z).toBeGreaterThan(0.75);
    expect(f.start.z - f.at().z).toBeLessThanOrEqual(0.81);
    expect(f.off()).toBe(0);
  });

  it('never goes off a ledge', () => {
    for (const edge of [0.3, 0.5, 0.8, 1.2]) {
      const f = fight(ledge(edge), 2);
      expect(f.start.y).toBeGreaterThan(1.9);
      f.step(null, ATTACK_LIGHT, { step: 0.5 });
      for (let i = 0; i < 20; i++) f.step(null, 0, { step: 0.5 });
      expect(f.at().y, `edge ${edge} m ahead`).toBeGreaterThan(1.9);
      expect(f.start.z - f.at().z).toBeLessThan(edge);
      expect(f.off()).toBe(0);
    }
  });

  it('never goes through a wall', () => {
    const f = fight(wall(0.9));
    f.step(null, ATTACK_LIGHT, { step: 0.5 });
    for (let i = 0; i < 20; i++) f.step(null, 0, { step: 0.5 });
    expect(f.start.z - f.at().z).toBeLessThan(0.6);
  });

  it('a stick pulled away wins over the step', () => {
    const f = fight();
    const foe = f.target(2.4);
    f.step(foe, ATTACK_LIGHT, { moveY: -1 });
    for (let i = 0; i < 4; i++) f.step(foe, 0, { moveY: -1 });
    expect(f.at().z).toBeGreaterThan(f.start.z);
  });
});

describe('the command that carries it', () => {
  const base = { seq: 1, tick: 1, moveX: 0, moveY: 0, yaw: 0, pitch: 0, buttons: 0 };
  it('is checked and capped at the door', () => {
    expect(sanitizeInputCommand(base)).not.toHaveProperty('step');
    expect(sanitizeInputCommand({ ...base, step: 0.4 })?.step).toBe(0.4);
    expect(sanitizeInputCommand({ ...base, step: 50 })?.step).toBe(0.5);
    expect(sanitizeInputCommand({ ...base, step: -1 })).not.toHaveProperty('step');
    expect(sanitizeInputCommand({ ...base, step: Number.NaN })).toBeNull();
    expect(sanitizeInputCommand({ ...base, step: 'far' })).toBeNull();
  });

  it('a stick push means the same way in the world whatever yaw carries it', () => {
    const world = (p: { moveX: number; moveY: number }, yaw: number) => {
      const f = forwardFromYaw(yaw);
      const r = rightFromYaw(yaw);
      return [f.x * p.moveY + r.x * p.moveX, f.z * p.moveY + r.z * p.moveX];
    };
    const push = { moveX: 0.3, moveY: 0.8 };
    const [x, z] = world(push, 0.4);
    const [x2, z2] = world(rebasePush(push, 0.4, 1.3), 1.3);
    expect(x2).toBeCloseTo(x!);
    expect(z2).toBeCloseTo(z!);
  });

  describe('with bare hands', () => {
    const bare = (world = FLAT_GROUND, y = 0, water?: (x: number, z: number) => boolean) =>
      fight(world, y, 2, water, true);

    it('lands on one within two metres, a metre from them, predicted exactly', () => {
      for (const from of [1.6, 1.8, 2]) {
        const f = bare();
        const foe = f.target(from);
        let hits = f.step(foe, ATTACK_LIGHT);
        for (let i = 0; i < 20; i++) hits += f.step(foe, 0);
        expect(hits, `from ${from} m`).toBe(1);
        expect(from - (f.start.z - f.at().z)).toBeGreaterThan(0.95);
        expect(f.off()).toBe(0);
      }
    });

    it('goes through no wall, off no ledge and into no deep water, however much is asked', () => {
      const all = (f: ReturnType<typeof bare>) => {
        for (let i = 0; i < 60; i++) f.step(null, i % 7 < 2 ? ATTACK_LIGHT : 0, { step: 0.5 });
        expect(f.off()).toBe(0);
        return f.start.z - f.at().z;
      };
      expect(all(bare(wall(0.9)))).toBeLessThan(0.6);
      expect(all(bare(FLAT_GROUND, 0, (_x, z) => z < -0.7))).toBeLessThan(0.7);
      const f = bare(ledge(0.8), 2);
      expect(all(f)).toBeLessThan(0.8);
      expect(f.at().y).toBeGreaterThan(1.9);
      // (With the way free the same three blows carry them on: the case bites.)
      expect(all(bare())).toBeGreaterThan(1.2);
    });
  });
});
