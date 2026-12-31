import { INPUT_BUTTON } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { DeathRulesType } from '@fch/content';
import {
  duelistOptions,
  executionerOver,
  sparButtons,
  sparDownRules,
  sparDeathRules,
  sparDownsYou,
  sparTeam,
  sparSpawns,
  wantsSparring,
  yawTowards,
} from '../src/net/sparring';

describe('sparring ground (#40, ?spar=1)', () => {
  it('is honoured only where debug handles are', () => {
    expect(wantsSparring('?spar=1', true)).toBe(true);
    expect(wantsSparring('?spar=1', false)).toBe(false);
    expect(wantsSparring('?kit=1', true)).toBe(false);
    expect(wantsSparring('?spar=down', true)).toBe(true);
    expect(sparDownsYou('?spar=down', true)).toBe(true);
    expect(sparDownsYou('?spar=down', false)).toBe(false);
    expect(sparDownsYou('?spar=1', true)).toBe(false);
    // #397: a teammate who can come, only with `spar=down`, test builds only.
    expect(sparTeam('?spar=down&sparTeam=1', true)).toBe(true);
    expect(sparTeam('?spar=down&sparTeam=1', false)).toBe(false);
    expect(sparTeam('?spar=1&sparTeam=1', true)).toBe(false);
    expect(sparTeam('?spar=down', true)).toBe(false);
  });

  it('holds the downed on the sparring ground; ?spar=down downs the local player (#42)', () => {
    expect(sparDownRules(gameContent().all(DeathRulesType)[0]!).aloneBleedOutSeconds).toBe(40);
    const rules = gameContent().all(DeathRulesType)[0]!;
    const held = sparDeathRules(rules);
    expect(held.bleedOutSeconds).toBe(600);
    expect(held.aloneBleedOutSeconds).toBe(600);
    expect(held.hitSeconds).toBe(0);
    expect(held.loss).toBe(rules.loss);
    const player = { x: 2, y: 0, z: 0, yaw: 0 };
    const executioner = executionerOver(player);
    expect(executioner.role).toBe('EXECUTIONER');
    expect(executioner.yaw).toBeCloseTo(yawTowards(executioner.position, player));
    expect(Math.hypot(executioner.position.x - 2, executioner.position.z)).toBeCloseTo(1.05);
    // `&sparBleed=real`: a teammate's own length (alone too: single player marks the teen
    // alone), still not shortened by blows.
    const real = sparDeathRules(rules, '?kit=1&spar=1&sparBleed=real');
    expect(real.bleedOutSeconds).toBe(rules.bleedOutSeconds);
    expect(real.aloneBleedOutSeconds).toBe(rules.bleedOutSeconds);
    expect(real.hitSeconds).toBe(0);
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

  it('lets a capture ask for a harder duelist, or one behind the player (#337)', () => {
    expect(duelistOptions('?spar=1')).toEqual({});
    expect(duelistOptions('?spar=1&sparHit=15&sparAt=behind')).toEqual({
      damage: 15,
      behind: true,
    });
    expect(duelistOptions('?sparHit=900').damage).toBe(100);
    expect(duelistOptions('?sparHit=-3')).toEqual({});
    const player = { x: 0, y: 0, z: 0, yaw: 0 };
    const ahead = sparSpawns(player, null).find((s) => s.role === 'DUELIST')!;
    expect(ahead.stats?.DAMAGE).toBe(1);
    expect(ahead.position.z).toBeLessThan(0);
    const behind = sparSpawns(
      player,
      null,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { damage: 15, behind: true },
    ).find((s) => s.role === 'DUELIST')!;
    expect(behind.stats?.DAMAGE).toBe(15);
    // Yaw 0 looks down -Z: behind is +Z.
    expect(behind.position.z).toBeGreaterThan(1);
    expect(behind.yaw).toBeCloseTo(yawTowards(behind.position, player));
  });
});
