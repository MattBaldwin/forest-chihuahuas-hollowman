import { describe, expect, it } from 'vitest';
import type { GuidePoint } from '@fch/content';
import type { ResourceNodeSite } from '@fch/worldgen';
import { gameStore } from '../src/state/game-store';
import { interactionStore } from '../src/state/interaction-store';
import {
  GUIDE_AT_HAND,
  guideMarker,
  nearestYielding,
  setGuidePoint,
  setGuideSites,
} from '../src/ui/guide/guide-point';

/*
 * The guide points the way (#393, the supervisor): while the sticks step shows, a marker with the
 * distance on the nearest deadfall not yet emptied; while the fire step shows, on the camp fire.
 */

const site = (id: number, node: string, x: number, z: number): ResourceNodeSite => ({
  id,
  node,
  ring: 1,
  x,
  y: 0,
  z,
  yaw: 0,
  size: 1,
});
const DEADFALL = 'resource-node.deadfall-pile';
const STICKS = { kind: 'NODE', item: 'item.stick' } as GuidePoint;
const sites = [
  site(1, 'resource-node.reed-bed', 4, 0),
  site(2, DEADFALL, 30, 0),
  site(3, DEADFALL, 12, 5),
  site(4, DEADFALL, 9, 1),
];

const at = (x: number, z: number) =>
  gameStore.setState({
    localEntityId: 7,
    entities: { 7: { id: 7, transform: { x, y: 0, z, yaw: 0 }, player: {} } } as never,
  });

describe('where the guide points', () => {
  it('the nearest node that yields the item, skipping emptied ones and other kinds', () => {
    const yieldsStick = (node: string) => node === DEADFALL;
    expect(nearestYielding(sites, 'item.stick', new Set(), 0, 0, yieldsStick)?.id).toBe(4);
    expect(nearestYielding(sites, 'item.stick', new Set([4]), 0, 0, yieldsStick)?.id).toBe(3);
    expect(nearestYielding(sites, 'item.stick', new Set([2, 3, 4]), 0, 0, yieldsStick)).toBeNull();
  });

  it('the sticks step: a marker on the nearest deadfall, named, from content', () => {
    setGuideSites(sites);
    interactionStore.setState({ depleted: new Set() });
    at(0, 0);
    setGuidePoint(STICKS);
    const m = guideMarker()!;
    expect([m.x, m.z]).toEqual([9, 1]);
    expect(m.look?.icon).toBe('WAYPOINT');
    expect(m.look?.name).toMatch(/deadfall/i);
  });

  it('gone at hand, with no step, and while down', () => {
    setGuidePoint(STICKS);
    at(9 - GUIDE_AT_HAND + 0.5, 1);
    expect(guideMarker()).toBeNull();
    at(0, 0);
    setGuidePoint(null);
    expect(guideMarker()).toBeNull();
    setGuidePoint(STICKS);
    gameStore.setState({
      entities: {
        7: { id: 7, transform: { x: 0, y: 0, z: 0, yaw: 0 }, player: { downed: {} } },
      } as never,
    });
    expect(guideMarker()).toBeNull();
  });

  it('the fire step: a marker on the camp fire', () => {
    at(20, 0);
    interactionStore.setState({ campfire: { entityId: 50, x: 0, z: 0 } as never });
    setGuidePoint({ kind: 'CAMPFIRE' });
    const m = guideMarker()!;
    expect([m.x, m.z]).toEqual([0, 0]);
    expect(m.look?.name).toBe('Camp fire');
    setGuidePoint(null);
  });
});

describe('the guide points at the nearest cooler not yet searched (#393)', () => {
  it('passes over searched ones', async () => {
    const { nearestUnsearched } = await import('../src/ui/guide/guide-point');
    const site = (id: number, x: number) =>
      ({ id, container: 'container.cooler', poi: 0, part: 0, x, y: 0, z: 0 }) as never;
    const all = [site(1, 2), site(2, 5), site(3, 9)];
    expect(nearestUnsearched(all, new Set(), 0, 0)?.id).toBe(1);
    expect(nearestUnsearched(all, new Set([1]), 0, 0)?.id).toBe(2);
    expect(nearestUnsearched(all, new Set([1, 2, 3]), 0, 0)).toBe(null);
  });
});
