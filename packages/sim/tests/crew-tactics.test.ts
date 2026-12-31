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

/** How the fight stands for the hold-back rule: see `pick`. */
interface Fight {
  /** Foes its owner's fight, or its own, has begun with. */
  joined?: number[];
  /** Foe → whom it is striking now. */
  striking?: Record<number, number>;
  /** Foe → since which tick it stands near the owner. */
  nearSince?: Record<number, number>;
  tick?: number;
}

/**
 * The foe `crewTarget` picks. The role rules are tried alone, with no holding back
 * (`holdBackSeconds` 0) unless a test gives one; `fight` is how the hold-back sees things.
 */
function pick(
  tactic: Partial<CrewTactic>,
  foes: Record<number, Foe>,
  aware: Record<number, number> = {},
  own: { health?: number } = {},
  fight: Fight = {},
): number | null {
  const t = CrewTactic.parse({ holdBackSeconds: 0, ...tactic });
  const b = {
    joined: new Set(fight.joined ?? []),
    struckBy: new Set(),
    tauntSince: new Map(),
    nearOwnerSince: new Map(Object.entries(fight.nearSince ?? {}).map(([k, v]) => [Number(k), v])),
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
    tick: fight.tick ?? 0,
    ticks: (seconds: number) => Math.round(seconds * 20),
    strikingAt: (foe: number, target: number) => fight.striking?.[foe] === target,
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

  it('holds back (#465: its owner leads) until its owner struck or was struck, a foe strikes, or a foe stood by its owner long enough', () => {
    const hold = { holdBackSeconds: 1.5, standOff: 2.5 };
    const near = { 10: { x: 2, z: 0, after: 2 } };
    // Going for its owner, but nobody has struck yet: it holds back.
    expect(pick(hold, near)).toBeNull();
    // Its owner struck it, or was struck by it (the runtime records that as joined).
    expect(pick(hold, near, {}, {}, { joined: [10] })).toBe(10);
    // It is striking its owner, or the member itself.
    expect(pick(hold, near, {}, {}, { striking: { 10: 2 } })).toBe(10);
    expect(pick(hold, near, {}, {}, { striking: { 10: 1 } })).toBe(10);
    // Striking someone else does not count.
    expect(pick(hold, near, {}, {}, { striking: { 10: 7 } })).toBeNull();
    // By its owner (within standOff) for holdBackSeconds: 30 ticks at 20 a second.
    expect(pick(hold, near, {}, {}, { nearSince: { 10: 0 }, tick: 29 })).toBeNull();
    expect(pick(hold, near, {}, {}, { nearSince: { 10: 0 }, tick: 30 })).toBe(10);
    // Further than standOff from its owner the clock does not run.
    const far = { 10: { x: 4, z: 0, after: 2 } };
    expect(pick(hold, far, {}, {}, { nearSince: { 10: 0 }, tick: 100 })).toBeNull();
    // A foe it sees 10 m off that has not noticed its owner is never taken on, however long.
    expect(pick(hold, { 10: { x: 10, z: 0 } }, { 10: ALERT }, {}, { tick: 10_000 })).toBeNull();
    // 0: in at once, as the role rules alone.
    expect(pick({ holdBackSeconds: 0 }, near)).toBe(10);
  });
});
