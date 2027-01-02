import { CrewTactic } from '@fch/content';
import { describe, expect, it } from 'vitest';
import type { AiView, Brain } from '../src/ai/brain';
import { DEFAULT_AI } from '../src/ai/config';
import { follow, placeBy } from '../src/ai/states/follow';

/*
 * A crew member that holds back from a foe further off, one that has not noticed its owner
 * (#465), stays at its place and points at it: a warning to its owner. The member (1) at its
 * place by its leader (2), who stands at the origin facing -z; the foe is 10.
 */
describe('pointing at a foe it leaves be (#465)', () => {
  it('stays at its place, facing the foe, and goes for nothing', () => {
    const f = { radius: 2.5, runBeyond: 6, slot: 1.6, tactic: CrewTactic.parse({}) };
    const lead = { x: 0, y: 0, z: 0 };
    const place = placeBy(lead, 0, f);
    const foe = { x: 0, y: 0, z: -10 };
    const b = {
      eid: 1,
      leader: 2,
      home: { x: 0, z: 0 },
      follow: f,
      goal: null,
      pace: 'STOP',
      face: null,
      target: null,
      awareness: new Map([[10, 1]]),
      joined: new Set<number>(),
      struckBy: new Set<number>(),
      tauntSince: new Map<number, number>(),
      nearOwnerSince: new Map<number, number>(),
      def: { ai: { leashRadius: 99 }, body: { radius: 0.18 }, walkSpeed: 1.6 },
    } as unknown as Brain;
    const v = {
      tick: 1000,
      ticks: (s: number) => Math.round(s * 20),
      config: DEFAULT_AI,
      position: (eid: number) =>
        eid === 1 ? { ...place, y: 0 } : eid === 2 ? lead : eid === 10 ? foe : null,
      yaw: () => 0,
      velocity: () => ({ x: 0, z: 0 }),
      targetable: () => true,
      healthShare: () => 1,
      attackersOf: () => [],
      isThreat: (_b: Brain, eid: number) => eid === 10,
      strikingAt: () => false,
      walkable: () => true,
    } as unknown as AiView;
    expect(follow.tick(b, v)).toBeUndefined();
    expect(b.target).toBeNull();
    expect(b.goal).toBeNull();
    expect(b.face).toEqual({ x: foe.x, z: foe.z });
  });
});
