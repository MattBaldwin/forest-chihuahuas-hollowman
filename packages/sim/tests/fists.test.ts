import { EnemyType, ItemType } from '@fch/content';
import { INPUT_BUTTON } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { idleCombat, stepCombat, type StaminaState } from '../src/combat/combat';
import { DEFAULT_COMBAT as config } from '../src/combat/config';
import { createWeaponLookup, resolveAttack } from '../src/combat/weapons';
import { defaultContent } from '../src/content';
import { createSim } from '../src/sim';
import { FLAT_GROUND } from '../src/physics/static-world';
import { DEFAULT_STAT_RULES, type CharacterStats } from '../src/equipment/stats';

/* What a player's bare fists are worth against a stick (#310). */

const content = defaultContent();
const weapons = createWeaponLookup(
  content,
  config.unarmedMoveset,
  DEFAULT_STAT_RULES.ATTACK_SPEED.base,
  config.bareHandsMoveset,
);

/** Taps for as long as it takes to land blows worth `health`: how many, how long, what it leaves. */
function fight(itemId: string | undefined, health: number) {
  const weapon = weapons.forItem(itemId);
  const stats = Object.fromEntries(
    Object.entries(DEFAULT_STAT_RULES).map(([k, r]) => [k, r.base]),
  ) as unknown as CharacterStats;
  if (itemId) Object.assign(stats, content.require(ItemType, itemId).stats);
  const combat = idleCombat();
  const stamina: StaminaState = { current: 100, exhausted: false, sinceDrain: 5 };
  const input = { moveX: 0, moveY: 0, yaw: 0, grounded: true };
  const motions: (string | undefined)[] = [];
  let hits = 0;
  let left = health;
  let ticks = 0;
  for (; left > 1e-9 && ticks < 2000; ticks++) {
    const buttons = ticks % 2 === 0 ? INPUT_BUTTON.ATTACK_LIGHT : 0;
    stepCombat(
      combat,
      { ...input, buttons },
      stamina,
      (kind, n) => resolveAttack(kind, weapon, stats, n),
      config,
    );
    const a = combat.attack;
    if (!a || combat.elapsed !== a.windup) continue;
    hits++;
    motions.push(a.motion);
    left -= a.damage;
  }
  return { hits, seconds: ticks / 20, stamina: stamina.current, motions };
}

describe("a player's bare fists", () => {
  it('are a chain of three different blows', () => {
    expect(fight(undefined, 1000).motions.slice(0, 4)).toEqual([
      'straight',
      'hook',
      'uppercut',
      'straight',
    ]);
  });

  it('take a Hollowed down in 13 blows, a stick in 9; at 35 health in 9 and 6', () => {
    const { healthMax } = content.require(EnemyType, 'enemy.hollowed');
    expect(
      [healthMax, 35].map((h) => [fight(undefined, h).hits, fight('item.stick', h).hits]),
    ).toEqual([
      [13, 9],
      [9, 6],
    ]);
  });

  it('take him down without the player running out of breath, and slower than a stick does', () => {
    for (const health of [35, 50]) {
      const fists = fight(undefined, health);
      expect(fists.stamina).toBeGreaterThan(0);
      expect(fists.seconds).toBeGreaterThan(fight('item.stick', health).seconds * 1.25);
      // Every blow followed the last as soon as it could: none waited for breath.
      expect(fists.seconds / fists.hits).toBeLessThan(0.5);
    }
  });

  it('are not what a creature without a weapon strikes with', () => {
    expect(weapons.forMoveset(config.unarmedMoveset, 1).moveset.id).toBe('moveset.unarmed');
    expect(weapons.forItem(undefined).moveset.id).toBe('moveset.fists');
  });

  it('hit somebody right behind the player, whom the quick wind-up does not quite turn them to', () => {
    for (const [x, z] of [
      [0, 1.1],
      [0.25, 1.1],
      [-0.25, 1.1],
      [1.1, 0],
      [-1.1, 0],
    ] as const) {
      const sim = createSim({ seed: 'behind', mode: 'SINGLE_PLAYER', staticWorld: FLAT_GROUND });
      sim.addPlayer('p', { displayName: 'P' });
      sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x: 0, y: 0, z: 0, yaw: 0 });
      sim.spawnCombatant({ faction: 'HOLLOW', position: { x, y: 0, z }, yaw: 0, healthMax: 50 });
      const yaw = Math.atan2(-x, -z);
      const { events } = sim;
      let hits = 0;
      for (let t = 1; t <= 10; t++) {
        const buttons = t === 3 ? INPUT_BUTTON.ATTACK_LIGHT : 0;
        const look = t < 3 ? 0 : yaw;
        sim.applyInput('p', {
          seq: t,
          tick: sim.tick + 1,
          moveX: 0,
          moveY: 0,
          yaw: look,
          pitch: 0,
          buttons,
        });
        sim.tickOnce();
        hits += events.drain().filter((e) => e.type === 'ENTITY_DAMAGED').length;
      }
      sim.dispose();
      expect.soft(hits, `at ${x}, ${z}`).toBe(1);
    }
  });
});
