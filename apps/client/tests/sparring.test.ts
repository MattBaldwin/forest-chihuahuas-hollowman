import { INPUT_BUTTON } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { sparButtons, sparSpawns, wantsSparring, yawTowards } from '../src/net/sparring';

describe('sparring ground (#40, ?spar=1)', () => {
  it('is honoured only where debug handles are', () => {
    expect(wantsSparring('?spar=1', true)).toBe(true);
    expect(wantsSparring('?spar=1', false)).toBe(false);
    expect(wantsSparring('?kit=1', true)).toBe(false);
  });

  it('places the fighters round the player, each facing whom it fights', () => {
    const player = { x: 2, y: 0, z: 0, yaw: 0 };
    const teen = { x: 1.6, y: 0, z: 1.2 };
    const spawns = sparSpawns(player, teen);
    expect(spawns.map((s) => s.role)).toEqual(['DUELIST', 'TARGET', 'EXECUTIONER']);
    const [duelist, target, executioner] = spawns;
    // Yaw 0 faces -Z: the target is ahead, a little left (within a swing's reach).
    expect(target!.position.x).toBeLessThan(2);
    expect(target!.position.x).toBeGreaterThan(1.5);
    expect(target!.position.z).toBeLessThan(-1);
    expect(target!.yaw).toBeCloseTo(yawTowards(target!.position, player));
    expect(duelist!.position.x).toBeGreaterThan(player.x);
    expect(executioner!.yaw).toBeCloseTo(yawTowards(executioner!.position, teen));
    expect(sparSpawns(player, null)).toHaveLength(2);
    // `?sparhp`: the target alone, for recordings.
    expect(sparSpawns(player, teen, 60, 1.35, true).map((s) => s.role)).toEqual(['TARGET']);
    // ... and may fight back from there.
    const [foe] = sparSpawns(player, teen, 60, 1.35, true, undefined, true);
    expect(foe).toMatchObject({ role: 'DUELIST', healthMax: 60 });
  });

  it('yaw 0 faces -Z, as the sim has it', () => {
    expect(yawTowards({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 })).toBeCloseTo(0);
    expect(Math.abs(yawTowards({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }))).toBeCloseTo(Math.PI);
  });

  it('scripts one-tick presses after a settling delay', () => {
    const presses = (role: 'DUELIST' | 'TARGET' | 'EXECUTIONER') =>
      Array.from({ length: 400 }, (_, t) => sparButtons(role, t)).filter((b) => b !== 0);
    expect(presses('TARGET')).toEqual([]);
    expect(presses('DUELIST').every((b) => b === INPUT_BUTTON.ATTACK_LIGHT)).toBe(true);
    expect(presses('EXECUTIONER').every((b) => b === INPUT_BUTTON.ATTACK_HEAVY)).toBe(true);
    expect(sparButtons('DUELIST', 0)).toBe(0);
  });
});
