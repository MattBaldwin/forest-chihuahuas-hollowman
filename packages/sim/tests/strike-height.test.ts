import { INPUT_BUTTON, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import type { ResolvedAttack } from '../src/combat/combat';
import { DEFAULT_COMBAT } from '../src/combat/config';
import { strikeHeight, sweepStrike, type Hitbox } from '../src/combat/hits';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/**
 * Strikes swung at the target's height (#330), within the attacker's body and reach. The sim's
 * combat-hits system starts each strike at `strikeHeight`; these tests drive the same geometry.
 */

const config = DEFAULT_COMBAT;
const SHOULDER = config.strikeHeightFraction;

/** A one-tick, zero-arc strike straight ahead (yaw 0 faces -Z). */
const strike = (reach: number, hitRadius = 0.25): ResolvedAttack => ({
  kind: 'LIGHT',
  move: 'moveset.test:LIGHT',
  windup: 1,
  active: 1,
  recovery: 1,
  damage: 10,
  damageType: 'PHYSICAL',
  reach,
  hitRadius,
  arc: 0,
  staminaCost: 0,
  hitStagger: 0,
});

/** A fighter of `height` standing at feet height `y`, `ahead` metres in front of the attacker. */
const body = (ahead: number, height: number, y = 0, radius = 0.35): Hitbox => ({
  x: 0,
  y,
  z: -ahead,
  radius,
  height,
});
const PLAYER = 1.8;
const DOG = { height: 0.45, radius: 0.2 };

/** Swing a strike from an attacker of `height` at feet `feetY` against `target`. */
function swing(height: number, reach: number, target: Hitbox, feetY = 0, flat = false) {
  const shoulderY = feetY + height * SHOULDER;
  const y = flat ? shoulderY : strikeHeight({ feetY, shoulderY, reach, hitRadius: 0.25 }, target);
  return { y, contact: sweepStrike({ x: 0, y, z: 0 }, strike(reach), 0, 0, target, config) };
}

describe('strike height (#330)', () => {
  it('lands every strike that landed before exactly as before, and changes nothing in reach', () => {
    let landed = 0;
    let gained = 0;
    for (const a of [1.2, 1.5, 1.6, 1.8, 2, 2.2, 2.6, 3]) {
      for (const t of [1, 1.5, 1.6, 1.8, 2, 2.2]) {
        for (const ahead of [0.5, 0.9, 1.2, 1.5, 1.9]) {
          const before = swing(a, 1.2, body(ahead, t), 0, true);
          const now = swing(a, 1.2, body(ahead, t));
          if (before.contact) {
            expect(now).toEqual(before); // same height, same contact, same hit location
            landed++;
          } else if (now.contact) {
            gained++; // missed only because it passed over or under the body
          }
        }
      }
    }
    // Fighters of a similar size (1.5–2.2 m) all keep their shoulder swing.
    for (const a of [1.5, 1.6, 1.8, 2, 2.2]) {
      for (const t of [1.5, 1.6, 1.8, 2, 2.2]) {
        expect(swing(a, 1.2, body(1, t)).y).toBe(a * SHOULDER);
      }
    }
    expect(landed).toBeGreaterThan(100);
    expect(gained).toBeGreaterThan(0);
  });

  it('lets a 6 m attacker reach down and hit a standing player, which a flat swing would miss', () => {
    const player = body(3.5, PLAYER);
    expect(swing(6, 3, player, 0, true).contact).toBeNull(); // the old swing, at 4.2 m
    const { y, contact } = swing(6, 3, player);
    expect(y).toBeCloseTo(PLAYER - 0.35); // the top of the player's body
    expect(contact?.location).toBe('HEAD');
  });

  it('does it in the sim: a 6 m creature hits a player standing in front of it', () => {
    const sim = createSim({ seed: 'tall', mode: 'MULTIPLAYER', staticWorld: FLAT_GROUND });
    const player = sim.addPlayer('p', { displayName: 'P' });
    const m = sim.getPlayerMotion('p')!;
    sim.setPlayerMotion('p', { ...m, x: 0, z: 0, vx: 0, vy: 0, vz: 0 });
    const giant = sim.spawnCombatant({
      faction: 'HOLLOW',
      position: { x: 0, y: 0, z: -3.5 },
      yaw: Math.PI, // faces +Z: the player
      healthMax: 1000,
      stats: { DAMAGE: 10, REACH: 3 },
      hitbox: { radius: 1, height: 6 },
    });
    sim.setCombatantControl(giant, { buttons: INPUT_BUTTON.ATTACK_LIGHT, yaw: Math.PI });
    let hit: SimEvent | undefined;
    for (let i = 0; i < 40 && !hit; i++) {
      sim.applyInput('p', {
        seq: i + 1,
        tick: sim.tick + 1,
        moveX: 0,
        moveY: 0,
        yaw: 0,
        pitch: 0,
        buttons: 0,
      });
      sim.tickOnce();
      hit = sim.events.drain().find((e) => e.type === 'ENTITY_DAMAGED' && e.entityId === player);
    }
    expect(hit).toBeDefined();
    sim.dispose();
  });

  it('lets a player reach down to a dog, and a dog reach a player', () => {
    const dog = body(1, DOG.height, 0, DOG.radius);
    expect(swing(PLAYER, 0.9, dog, 0, true).contact).toBeNull(); // over its back, before
    expect(swing(PLAYER, 0.9, dog).contact).not.toBeNull();
    expect(swing(DOG.height, 0.5, body(0.7, PLAYER)).contact).not.toBeNull();
  });

  it('never lets a small, low attacker strike above its reach', () => {
    // A player on a 1.5 m ledge, just in front of a dog: its body starts at 1.85 m.
    const onLedge = body(0.7, PLAYER, 1.5);
    const { y, contact } = swing(DOG.height, 0.5, onLedge);
    expect(y).toBeCloseTo(DOG.height * SHOULDER + 0.5); // its shoulder plus its reach, no higher
    expect(contact).toBeNull();
    // A player-sized attacker reaches that far up: 1.26 + 0.9 covers 1.85.
    expect(swing(PLAYER, 0.9, onLedge).contact).not.toBeNull();
  });

  it('reaches a crouched target', () => {
    // Crouched, a body is shorter (the sim does not shrink a crouching player's hitbox yet: the
    // rule takes whatever height the hitbox has).
    const crouched = body(1.2, 1.1);
    // A person's flat swing already touches it: unchanged.
    expect(swing(PLAYER, 1, crouched)).toEqual(swing(PLAYER, 1, crouched, 0, true));
    expect(swing(PLAYER, 1, crouched).contact).not.toBeNull();
    // A Bark Skin-sized or giant attacker comes down to it.
    expect(swing(3, 1.2, body(1.4, 1.1), 0, true).contact).toBeNull();
    expect(swing(3, 1.2, body(1.4, 1.1)).contact).not.toBeNull();
    expect(swing(6, 3, body(3.5, 1.1)).y).toBeCloseTo(1.1 - 0.35);
    expect(swing(6, 3, body(3.5, 1.1)).contact).not.toBeNull();
  });

  it('follows height differences on a slope, as far as the attacker can bend or raise an arm', () => {
    // Downhill, 1 m lower: the swing goes down to the top of the body (flat, it would pass over).
    const below = body(1.2, PLAYER, -1);
    expect(swing(PLAYER, 1, below, 0, true).contact).toBeNull();
    expect(swing(PLAYER, 1, below).y).toBeCloseTo(PLAYER - 0.35 - 1);
    expect(swing(PLAYER, 1, below).contact).not.toBeNull();
    // Uphill, 1 m higher: a flat swing still touches the body, so nothing changes.
    const step = body(1.2, PLAYER, 1);
    expect(swing(PLAYER, 1, step)).toEqual(swing(PLAYER, 1, step, 0, true));
    // 2 m higher: it raises an arm, at most its reach above the shoulder, and just reaches.
    const above = body(1.2, PLAYER, 2);
    expect(swing(PLAYER, 1, above, 0, true).contact).toBeNull();
    expect(swing(PLAYER, 1, above).y).toBeCloseTo(PLAYER * SHOULDER + 1);
    expect(swing(PLAYER, 1, above).contact).not.toBeNull();
    // Far below, off a 3 m drop: no lower than its own feet, so it misses.
    const drop = body(1.2, PLAYER, -3);
    expect(swing(PLAYER, 1, drop).y).toBe(0);
    expect(swing(PLAYER, 1, drop).contact).toBeNull();
  });

  it('is only where the strike starts: the active ticks sweep its arc as before (#310 timing)', () => {
    const giant = { x: 0, y: 6 * SHOULDER, z: 0 };
    const target = body(2, PLAYER);
    const y = strikeHeight({ feetY: 0, shoulderY: giant.y, reach: 3, hitRadius: 0.25 }, target);
    // Two active ticks sweeping 90° from the left: the target, straight ahead, is touched on the
    // tick whose share of the arc crosses it, at the swung height either way.
    const swingArc = { ...strike(3), active: 2, arc: Math.PI / 2 };
    const at = { ...giant, y };
    const ticks = [0, 1].map((i) => sweepStrike(at, swingArc, 0, i, target, config));
    expect(ticks.filter(Boolean).length).toBeGreaterThan(0);
    expect(ticks.map((c) => (c ? c.point.y : null)).filter((v) => v !== null)).toEqual(
      ticks.filter(Boolean).map(() => y),
    );
  });
});
