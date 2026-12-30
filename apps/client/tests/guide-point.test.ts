import { describe, expect, it } from 'vitest';
import { GuideStepType, checkGuideSteps, type GuidePoint } from '@fch/content';
import { gameContent } from '../src/content';
import type { ResourceNodeSite } from '@fch/worldgen';
import { gameStore } from '../src/state/game-store';
import { interactionStore } from '../src/state/interaction-store';
import {
  GUIDE_AT_HAND,
  guideMarker,
  guideTargetName,
  stickyPick,
  nearestYielding,
  setGuidePoint,
  setGuideSites,
} from '../src/ui/guide/guide-point';
import { stepText, withTarget } from '../src/ui/guide/guide-model';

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
    // Once Use names the fire, the button says it: the marker goes (#397 blind review).
    interactionStore.setState({
      prompt: { target: { kind: 'CAMPFIRE', id: 50 }, verb: 'Feed', name: 'Camp fire' },
    });
    expect(guideMarker()).toBeNull();
    interactionStore.setState({ prompt: null });
    expect(guideMarker()).not.toBeNull();
    setGuidePoint(null);
  });
});

describe('the guide rests while your own pack waits (#397 blind review)', () => {
  it('no guide marker among the status markers while the pack is there; back once taken', async () => {
    const { statusMarkers } = await import('../src/scenes/downed/status-markers');
    at(20, 0);
    gameStore.setState({ localPlayerId: 'me', packs: {} });
    interactionStore.setState({ campfire: { entityId: 50, x: 0, z: 0 } as never });
    setGuidePoint({ kind: 'CAMPFIRE' });
    const names = () => statusMarkers().map((m) => m.look?.name);
    expect(names()).toEqual(['Camp fire']);
    const pack = { packId: 40, ownerId: 'me', ownerName: 'Me', x: 25, y: 0, z: 0, shared: false };
    gameStore.setState({ packs: { 40: pack } as never });
    expect(names()).toEqual(['Your pack']);
    // Someone else's pack does not hold it back.
    gameStore.setState({ packs: { 41: { ...pack, packId: 41, ownerId: 'other' } } as never });
    expect(names()).toEqual(['Camp fire']);
    gameStore.setState({ packs: {} });
    setGuidePoint(null);
  });
});

describe("no pack marker at the player's feet (#397 blind review of 2ec8df25)", () => {
  it('a pack within 2 m has no marker, whatever Use names; from 2 m on it has', async () => {
    const { statusMarkers, PACK_MARKER_NEAR_M } =
      await import('../src/scenes/downed/status-markers');
    gameStore.setState({ localPlayerId: 'me' });
    interactionStore.setState({ prompt: null, channel: null });
    setGuidePoint(null);
    const pack = { packId: 40, ownerId: 'me', ownerName: 'Me', x: 0, y: 0, z: 0, shared: false };
    gameStore.setState({ packs: { 40: pack } as never });
    const names = () => statusMarkers().map((m) => m.look?.name);
    at(1, 0);
    expect(names()).toEqual([]);
    at(0.6, 1.4);
    expect(names()).toEqual([]);
    at(PACK_MARKER_NEAR_M + 0.01, 0);
    expect(names()).toEqual(['Your pack']);
    at(20, 0);
    expect(names()).toEqual(['Your pack']);
    gameStore.setState({ packs: {} });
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

describe('the line names what the marker points at, and the marker keeps its target (#393)', () => {
  // The supervisor's play (229333eb, f8f2c746): the line said "Search the cooler by camp" while
  // the marker read "SUPPLY CRATE 9 m" or "BACKPACK 12 m", and it changed every few steps.
  const box = (id: number, container: string, x: number, z: number) => ({
    id,
    container,
    x,
    y: 0,
    z,
  });
  const boxes = [
    box(11, 'container.cooler', 6, 0),
    box(12, 'container.supply-crate', -9, 2),
    box(13, 'container.backpack', 0, 12),
    box(14, 'container.supply-crate', 60, 40),
  ];
  const SEARCH = { kind: 'CONTAINER' } as GuidePoint;
  const searchStep = () =>
    [...gameContent().all(GuideStepType)].find((s) => s.point?.kind === 'CONTAINER')!;
  const line = () => withTarget(stepText(searchStep()), guideTargetName(SEARCH));

  it('at every standing point the words and the marker name the same thing', () => {
    setGuideSites([], boxes);
    interactionStore.setState({ searched: new Set() });
    setGuidePoint(SEARCH);
    const spots: [number, number][] = [
      [0, 0],
      [-4, 1],
      [-8, 6],
      [3, 9],
      [-12, -3],
      [10, 6],
      [25, 20],
      [0, -10],
    ];
    for (const [x, z] of spots) {
      at(x, z);
      const m = guideMarker();
      const name = guideTargetName(SEARCH);
      expect(name, `(${x}, ${z})`).not.toBeNull();
      expect(line()).toContain(name!.toLowerCase());
      if (m) expect(m.look?.name, `(${x}, ${z})`).toBe(name);
    }
    expect(line()).not.toMatch(/\{|\}|cooler by camp/);
  });

  it('keeps its target walking about, until it is searched or another is much nearer', () => {
    setGuideSites([], boxes);
    interactionStore.setState({ searched: new Set() });
    setGuidePoint(SEARCH);
    at(0, 0);
    // Forget the last test's choice: with every box searched there is none.
    interactionStore.setState({ searched: new Set(boxes.map((b) => b.id)) });
    guideMarker();
    expect(guideTargetName(SEARCH)).toBeNull();
    interactionStore.setState({ searched: new Set() });
    guideMarker();
    expect(guideTargetName(SEARCH)).toBe('Cooler');
    // Walking towards the crate: past the half-way point (x = -1.5) the crate is the nearer one,
    // but not much (at x = -4: 5.1 m against 10.0 m).
    const seen: string[] = [];
    for (let x = 0; x >= -4; x -= 0.5) {
      at(x, 1);
      guideMarker();
      seen.push(guideTargetName(SEARCH)!);
    }
    expect(new Set(seen)).toEqual(new Set(['Cooler']));
    // Right by the crate it is much nearer: the marker moves to it, once.
    at(-8.5, 2);
    guideMarker();
    expect(guideTargetName(SEARCH)).toBe('Supply crate');
    at(-7, 1.5);
    guideMarker();
    expect(guideTargetName(SEARCH)).toBe('Supply crate');
    // Searched: the next nearest (from here the backpack, 12.6 m, just before the cooler, 13.1 m).
    interactionStore.setState({ searched: new Set([12]) });
    guideMarker();
    expect(guideTargetName(SEARCH)).toBe('Backpack');
    interactionStore.setState({ searched: new Set([12, 13]) });
    guideMarker();
    expect(guideTargetName(SEARCH)).toBe('Cooler');
    expect(line()).toBe('Search the cooler, pick up what falls out');
    setGuidePoint(null);
  });

  it('a new step names its target at once, before any frame is drawn', () => {
    setGuideSites([], boxes);
    interactionStore.setState({ searched: new Set() });
    setGuidePoint(null);
    at(0, 0);
    // Forget earlier choices: with every box searched there is none.
    interactionStore.setState({ searched: new Set(boxes.map((b) => b.id)) });
    setGuidePoint(SEARCH);
    expect(guideTargetName(SEARCH)).toBeNull();
    setGuidePoint(null);
    interactionStore.setState({ searched: new Set() });
    // No guideMarker() call (the drawn frame) in between: the step alone chooses.
    setGuidePoint(SEARCH);
    expect(guideTargetName(SEARCH)).toBe('Cooler');
    setGuidePoint(null);
  });

  it('stickyPick switches only for a much nearer one', () => {
    const a = { x: 10, z: 0 };
    const b = { x: -6, z: 0 };
    expect(stickyPick(a, b, 0, 0)).toBe(a); // 6 m vs 10 m: nearer, not much
    expect(stickyPick(a, { x: 1, z: 0 }, 0, 0)).toEqual({ x: 1, z: 0 }); // 1 m vs 10 m
    expect(stickyPick(null, b, 0, 0)).toBe(b);
    expect(stickyPick(a, null, 0, 0)).toBe(a);
  });

  it('the words fall back until a target is chosen, and a step that names one must point', () => {
    expect(withTarget('Search the {target|container}, then', null)).toBe(
      'Search the container, then',
    );
    expect(withTarget('Search the {target|container}, then', 'Supply crate')).toBe(
      'Search the supply crate, then',
    );
    const done = { kind: 'DEED', deed: 'CONTAINER_SEARCHED' };
    expect(
      checkGuideSteps([{ id: 'guide-step.t', order: 0, text: 'Search the {target|box}', done }]),
    ).toHaveLength(1);
    expect(
      checkGuideSteps([
        { id: 'guide-step.t', order: 0, text: 'Search the {target|box}', done, point: SEARCH },
      ]),
    ).toEqual([]);
  });
});
