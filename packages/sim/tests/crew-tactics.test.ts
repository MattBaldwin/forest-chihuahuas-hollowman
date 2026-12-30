import { CrewTactic } from '@fch/content';
import { describe, expect, it } from 'vitest';
import type { AiView, Brain } from '../src/ai/brain';
import { DEFAULT_AI } from '../src/ai/config';
import { crewTarget } from '../src/ai/states/follow';

/*
 * What each crew role takes on (#465), the rule alone: `crewTarget` with a made-up world. The
 * member (1) stands with its leader (2) at the origin; foes are 10 and up.
 */

const ALERT = DEFAULT_AI.alertAwareness;

interface Foe {
  x: number;
  z: number;
  health?: number;
  /** Going for this one (2: the leader). */
  after?: number;
  /** A body enemies leave be (a wild chihuahua). */
  ignored?: boolean;
}

function pick(
  tactic: Partial<CrewTactic>,
  foes: Record<number, Foe>,
  aware: Record<number, number> = {},
  own: { health?: number } = {},
): number | null {
  const t = CrewTactic.parse(tactic);
  const b = {
    eid: 1,
    leader: 2,
    home: { x: 0, z: 0 },
    follow: { radius: 2.5, runBeyond: 6, slot: 0, tactic: t },
    awareness: new Map(Object.entries(aware).map(([k, v]) => [Number(k), v])),
    def: { ai: { leashRadius: 99 } },
  } as unknown as Brain;
  const at = (eid: number) =>
    eid === 1 || eid === 2 ? { x: 0, y: 0, z: 0 } : foes[eid] ? { ...foes[eid]!, y: 0 } : null;
  const v = {
    tick: 0,
    config: DEFAULT_AI,
    position: at,
    targetable: (eid: number) => at(eid) !== null,
    healthShare: (eid: number) => (eid === 1 ? (own.health ?? 1) : (foes[eid]?.health ?? 1)),
    attackersOf: (eid: number) =>
      Object.entries(foes)
        .filter(([, f]) => f.after === eid)
        .map(([k]) => Number(k)),
    isThreat: (_b: Brain, eid: number) => foes[eid] !== undefined && foes[eid]!.ignored !== true,
  } as unknown as AiView;
  return crewTarget(b, v);
}

describe('crew tactics (#465)', () => {
  it('THREATS: any foe it is alert to near its leader, the nearest first; one going for the leader, seen or not', () => {
    const foes = { 10: { x: 6, z: 0 }, 11: { x: 3, z: 0 } };
    expect(pick({}, foes, { 10: ALERT, 11: ALERT })).toBe(11);
    // Not alert yet: nothing.
    expect(pick({}, foes, { 10: ALERT * 0.5 })).toBeNull();
    // Going for the leader: taken on although not seen.
    expect(pick({}, { 12: { x: 4, z: 0, after: 2 } })).toBe(12);
  });

  it('never beyond its role’s reach round the leader', () => {
    const foes = { 10: { x: 12, z: 0, after: 2 } };
    expect(pick({ engageRadius: 10 }, foes, { 10: 1 })).toBeNull();
    expect(pick({ engageRadius: 14 }, foes, { 10: 1 })).toBe(10);
  });

  it('never a wild chihuahua (one enemies leave be), even going for its leader', () => {
    expect(pick({}, { 10: { x: 2, z: 0, after: 2, ignored: true } }, { 10: 1 })).toBeNull();
  });

  it('ATTACKERS (WARDEN): only foes going for its leader, whatever else it sees', () => {
    const foes = { 10: { x: 1, z: 0 }, 11: { x: 5, z: 0, after: 2 }, 12: { x: 2, z: 0, after: 1 } };
    expect(pick({ engage: 'ATTACKERS' }, foes, { 10: 1, 11: 1, 12: 1 })).toBe(11);
    expect(pick({ engage: 'ATTACKERS' }, { 10: { x: 1, z: 0 } }, { 10: 1 })).toBeNull();
  });

  it('WEAKEST (STRIKER): the most hurt, not the nearest', () => {
    const foes = { 10: { x: 1, z: 0, health: 0.9 }, 11: { x: 8, z: 0, health: 0.2 } };
    expect(pick({ prefer: 'WEAKEST', engageRadius: 14 }, foes, { 10: 1, 11: 1 })).toBe(11);
    expect(pick({ prefer: 'NEAREST', engageRadius: 14 }, foes, { 10: 1, 11: 1 })).toBe(10);
  });

  it('breaks off below its share (KEEPER): takes nothing on until healed above it', () => {
    const foes = { 10: { x: 2, z: 0, after: 2 } };
    expect(pick({ breakOffBelowHealth: 0.4 }, foes, { 10: 1 }, { health: 0.3 })).toBeNull();
    expect(pick({ breakOffBelowHealth: 0.4 }, foes, { 10: 1 }, { health: 0.5 })).toBe(10);
  });

  it('content refuses a role reaching as far as being left behind (it would be placed back mid-fight)', async () => {
    const { ChihuahuaEncounters } = await import('@fch/content');
    const ok = ChihuahuaEncounters.safeParse({ crew: { inWorld: { placeBackDistance: 30 } } });
    expect(ok.success).toBe(true);
    const far = ChihuahuaEncounters.safeParse({
      crew: { inWorld: { placeBackDistance: 30, roles: { STRIKER: { engageRadius: 30 } } } },
    });
    expect(far.success).toBe(false);
  });

  it('the shipped roles are data: a guardian taunts, a scout reveals, a warden guards, a striker goes for the weakest, a keeper breaks off', async () => {
    const { SessionPresetType, loadGameContent } = await import('@fch/content');
    const roles =
      loadGameContent().all(SessionPresetType)[0]!.chihuahuaEncounters.crew.inWorld.roles;
    expect(roles.GUARDIAN.taunt).not.toBeNull();
    expect(roles.SCOUT.reveal).toBe(true);
    expect(roles.WARDEN.engage).toBe('ATTACKERS');
    expect(roles.STRIKER.prefer).toBe('WEAKEST');
    expect(roles.KEEPER.breakOffBelowHealth).toBeGreaterThan(0);
  });
});
