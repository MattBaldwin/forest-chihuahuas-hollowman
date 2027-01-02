import { afterEach, describe, expect, it } from 'vitest';
import { GuideStepType, type GuidePoint } from '@fch/content';
import { gameContent } from '../src/content';
import { gameStore } from '../src/state/game-store';
import { interactionStore } from '../src/state/interaction-store';
import {
  OUT_OF_VIEW_MS,
  guideMarker,
  guideTargetName,
  guideTargetWhere,
  nearestInView,
  setGuidePoint,
  setGuideSites,
  setGuideView,
  whereFrom,
} from '../src/ui/guide/guide-point';
import { stepText, whereWords, withTarget } from '../src/ui/guide/guide-model';

/*
 * #397 follow-up 1 (the supervisor, 12-left): the guide names the near crate in view, else says
 * where its target is ("the supply crate up the trail"). The scene hands in its camera's view;
 * here a stand-in: everything with x > 0 is in the picture, and the camera looks along +z.
 */

const box = (id: number, container: string, x: number, z: number) => ({
  id,
  container,
  x,
  y: 0,
  z,
});
const SEARCH = { kind: 'CONTAINER' } as GuidePoint;
const at = (x: number, z: number) =>
  gameStore.setState({
    localEntityId: 7,
    entities: { 7: { id: 7, transform: { x, y: 0, z, yaw: 0 }, player: {} } } as never,
  });
let rightInView = true;
const view = {
  inFrame: (x: number) => (rightInView ? x > 0 : x < 0),
  forward: () => ({ x: 0, z: 1 }),
  halfWidthDeg: () => 40,
};

afterEach(() => {
  setGuideView(null);
  setGuidePoint(null);
  rightInView = true;
});

describe('the guide names the crate in view (#397 follow-up 1)', () => {
  it('a crate in the picture is named over a nearer one out of it, when not much farther', () => {
    const all = [box(1, 'c', -4, 0), box(2, 'c', 9, 0), box(3, 'c', 40, 0)];
    const nearest = all[0]!;
    const inView = (c: { x: number }) => c.x > 0;
    // Within max(2 x 4, 4 + 10) = 14 m: the 9 m crate; the 40 m one is too far.
    expect(nearestInView(all, new Set(), 0, 0, nearest, inView)?.id).toBe(2);
    expect(nearestInView(all, new Set([2]), 0, 0, nearest, inView)).toBeNull();
    expect(nearestInView(all, new Set(), 0, 0, null, inView)).toBeNull();
  });

  it('says which way a thing lies from the camera forward', () => {
    // Looking along +z; three.js right is forward x up: -x.
    expect(whereFrom(0, 1, 0, 10)).toBe('ahead');
    expect(whereFrom(0, 1, 3, 10)).toBe('ahead');
    expect(whereFrom(0, 1, -10, 0)).toBe('to your right');
    expect(whereFrom(0, 1, 10, 0)).toBe('to your left');
    expect(whereFrom(0, 1, 1, -10)).toBe('behind you');
    // Upright the picture is narrow (about 22 degrees each side): 30 degrees off is to a side.
    expect(whereFrom(0, 1, -5.8, 10, 22)).toBe('to your right');
    expect(whereFrom(0, 1, -5.8, 10, 40)).toBe('ahead');
  });

  it('names the crate in view from the start, and the marker agrees', () => {
    setGuideSites(
      [],
      [box(11, 'container.cooler', -5, 0), box(12, 'container.supply-crate', 9, 2)],
    );
    interactionStore.setState({ searched: new Set() });
    setGuideView(view);
    at(0, 0);
    setGuidePoint(SEARCH);
    expect(guideTargetName(SEARCH)).toBe('Supply crate');
    expect(guideMarker(0)?.look?.name).toBe('Supply crate');
  });

  it('out of the picture a while, the words say where; a crate come into view then takes over', () => {
    setGuideSites(
      [],
      [box(21, 'container.cooler', 5, 0), box(22, 'container.supply-crate', -12, 0)],
    );
    interactionStore.setState({ searched: new Set() });
    setGuideView(view);
    at(0, 0);
    setGuidePoint(SEARCH);
    guideMarker(0);
    expect(guideTargetName(SEARCH)).toBe('Cooler');
    expect(guideTargetWhere(SEARCH)).toBeNull();
    // The camera turns: the cooler leaves the picture, the crate comes in. A moment later:
    // nothing changes yet (a turn past it says nothing).
    rightInView = false;
    guideMarker(1000);
    guideMarker(1000 + OUT_OF_VIEW_MS / 2);
    expect(guideTargetName(SEARCH)).toBe('Cooler');
    expect(guideTargetWhere(SEARCH)).toBeNull();
    // Out long enough: the crate in view (12 m, within max(2 x 5, 5 + 10)) is named instead.
    guideMarker(1000 + OUT_OF_VIEW_MS);
    guideMarker(1000 + OUT_OF_VIEW_MS + 16);
    expect(guideTargetName(SEARCH)).toBe('Supply crate');
  });

  it('with nothing in view to take over, the words say where the target lies', () => {
    setGuideSites([], [box(31, 'container.cooler', 5, 0)]);
    interactionStore.setState({ searched: new Set() });
    setGuideView(view);
    at(0, 0);
    setGuidePoint(SEARCH);
    guideMarker(0);
    rightInView = false;
    guideMarker(1000);
    guideMarker(1000 + OUT_OF_VIEW_MS);
    // At +x with the camera along +z: to the left.
    expect(guideTargetWhere(SEARCH)).toBe('to your left');
    expect(
      withTarget(
        'Go to the {target|container} to search it',
        guideTargetName(SEARCH),
        'to your left',
      ),
    ).toBe('Go to the cooler to your left to search it');
    // Back in the picture for as long: the words drop it.
    rightInView = true;
    guideMarker(3000);
    guideMarker(3000 + OUT_OF_VIEW_MS);
    expect(guideTargetWhere(SEARCH)).toBeNull();
  });

  it('with no view (no scene), it names the nearest and says no where, as before', () => {
    setGuideSites(
      [],
      [box(41, 'container.cooler', -5, 0), box(42, 'container.supply-crate', 9, 2)],
    );
    interactionStore.setState({ searched: new Set() });
    at(0, 0);
    setGuidePoint(SEARCH);
    guideMarker(0);
    expect(guideTargetName(SEARCH)).toBe('Cooler');
    expect(guideTargetWhere(SEARCH)).toBeNull();
  });
});

describe('at hand, the words name the thing alone (#397 follow-up 1, the gate run)', () => {
  const search = gameContent().get(GuideStepType, 'guide-step.search')!;
  const text = (lit: { kind: string } | null, done = false) =>
    withTarget(
      stepText(search, false, done ? undefined : (lit?.kind ?? null)),
      'Supply crate',
      whereWords(search, done, lit, 'behind you'),
    );

  it('out of reach, the words say where it lies', () => {
    expect(text(null)).toBe('Go to the supply crate behind you to search it');
  });

  it('at hand (Use names a container), no where-word', () => {
    expect(text({ kind: 'CONTAINER' })).toBe('Search the supply crate: press Search');
  });

  it('with Use naming another kind of thing, still where it lies', () => {
    expect(text({ kind: 'RESOURCE_NODE' })).toMatch(/supply crate behind you/);
  });
});
