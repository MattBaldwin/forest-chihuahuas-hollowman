import type { EntityState, PackState, SimEvent } from '@fch/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { nearFade } from '../src/comms/ping-markers';
import { secondsLeft, statusMarkers } from '../src/scenes/downed/status-markers';
import { InteractionTargets } from '../src/scenes/gathering/interaction-targets';
import { gameStore, publishEvents, resetGameState } from '../src/state/game-store';
import { refusalText, setPromptTarget } from '../src/state/interaction-store';
import { selectDowned } from '../src/ui/touch/touch-context';
import { DownedCard } from '../src/ui/screens/downed/DownedOverlay';
import { downedText, respawnText } from '../src/ui/screens/downed/downed-text';
import { CLOSES, GIVES_UP, OPENS, SHUT, wakeDark } from '../src/ui/screens/downed/WakeFade';

/*
 * The client side of downed, revive and death (#42): what the downed screen says, the markers
 * that show where downed teammates and packs are, and the prompts to revive and to take a pack.
 * It draws what the authority says and decides nothing.
 */

const ME = 7;
const pack = (o: Partial<PackState> = {}): PackState => ({
  packId: 40,
  ownerId: 'me',
  ownerName: 'Me',
  x: 3,
  y: 0,
  z: -2,
  shared: false,
  items: [{ itemId: 'item.wood', count: 3 }],
  ...o,
});
const player = (id: string, name: string, o: Partial<EntityState['player']> = {}): EntityState => ({
  kind: 'PLAYER',
  transform: { x: 1, y: 0, z: -1, yaw: 0 },
  player: {
    playerId: id,
    displayName: name,
    pitch: 0,
    grounded: true,
    movement: 'IDLE',
    connected: true,
    appearance: undefined as never,
    ...o,
  },
});
const packEvent = (p: PackState | null, reason: 'DROPPED' | 'SHARED' | 'TAKEN', id = 40) =>
  ({ type: 'PACK_CHANGED', tick: 1, packId: id, reason, pack: p }) as SimEvent;

afterEach(() => {
  resetGameState();
  setPromptTarget(null);
});

describe('the downed screen (#42)', () => {
  it('says plainly that gear stays behind if nobody comes, and counts down', () => {
    const text = downedText({ bleedOutEndsTick: 100, alone: false }, false);
    expect(text.title).toBe('You’re down');
    expect(text.stakes).toMatch(/nobody reaches you.*gear stays here/);
    expect(text.hint).toMatch(/can see where you are/);
    expect(downedText({ bleedOutEndsTick: 100, alone: true }, false).stakes).toMatch(
      /wake at camp.*gear stays here.*come back for it/,
    );
    expect(downedText({ bleedOutEndsTick: 100, alone: false }, true).title).toBe(
      'Everyone is down',
    );
    expect(secondsLeft(100, 60)).toBe(2);
    expect(secondsLeft(100, 61)).toBe(2);
    expect(secondsLeft(100, 140)).toBe(0);
  });

  it('shows the countdown while down, and says everyone is down without one', () => {
    const down = { bleedOutEndsTick: 800, alone: false };
    const html = renderToStaticMarkup(<DownedCard down={down} everyoneDown={false} tick={200} />);
    expect(html).toContain('data-testid="downed-screen"');
    expect(html).toContain('You’re down');
    expect(html).toMatch(/data-testid="downed-countdown">30</);
    const all = renderToStaticMarkup(<DownedCard down={down} everyoneDown tick={200} />);
    expect(all).toContain('Everyone is down');
    expect(all).not.toContain('downed-countdown');
  });

  it('closes over the cut to camp, and always opens again', () => {
    expect(wakeDark(0, false)).toBe(0);
    expect(wakeDark(CLOSES, false)).toBe(1);
    // Shut from the moment it wakes until the camera has come to rest.
    for (const t of [0, 0.2, SHUT]) expect(wakeDark(t, true)).toBe(1);
    expect(wakeDark(SHUT + OPENS / 2, true)).toBeCloseTo(0.5);
    expect(wakeDark(SHUT + OPENS, true)).toBe(0);
    // Nor does it stay shut if no word of the waking ever comes.
    expect(wakeDark(GIVES_UP + OPENS, false)).toBe(0);
    expect(wakeDark(60, false)).toBe(0);
  });

  it('after waking at camp, says where the gear is', () => {
    expect(respawnText('BLED_OUT', true).stakes).toMatch(/pack where you fell.*marker/);
    expect(respawnText('TEAM_WIPE', true).title).toMatch(/Dawn/);
    expect(refusalText('NOT_YOURS')).toBe('Theirs until dawn');
  });
});

describe('markers and prompts (#42)', () => {
  it('marks downed teammates with their seconds left, and packs the player may take', () => {
    gameStore.setState({
      localEntityId: ME,
      localPlayerId: 'me',
      tick: 0,
      entities: {
        [ME]: player('me', 'Me', { downed: { bleedOutEndsTick: 400, alone: false } }),
        8: player('mate', 'Mate', { downed: { bleedOutEndsTick: 300, alone: false } }),
        9: player('other', 'Other'),
      },
    });
    publishEvents([
      packEvent(pack(), 'DROPPED'),
      packEvent(pack({ packId: 41, ownerId: 'other', ownerName: 'Other' }), 'DROPPED', 41),
    ]);
    // Down, the touch HUD drops the fight buttons (it reads this).
    expect(selectDowned(gameStore.getState())).toBe(true);
    const markers = statusMarkers();
    // Not the local player (they have the screen), and not someone else's unshared pack.
    expect(markers.map((m) => m.look?.name)).toEqual(['Down · 15 s', 'Your pack']);
    expect(markers[0]!.look?.who).toBe('Mate');
    // The pack: a backpack glyph, and no line under "Your pack, 24 m".
    expect(markers[1]!.look).toMatchObject({ icon: 'PACK', who: '', rise: 2.4 });
    // Reaching it, the marker fades so the pack itself shows; placed pings never fade.
    expect(nearFade('status.pack', 10)).toBe(1);
    expect(nearFade('status.pack', 4)).toBeCloseTo(0.65);
    expect(nearFade('status.pack', 1)).toBeCloseTo(0.3);
    expect(nearFade('ping.danger', 1)).toBe(1);
    // Once Take shows for it (or the take runs), the pack is at hand: no marker, no "0 m".
    setPromptTarget({
      target: { kind: 'PACK', id: pack().packId },
      verb: 'Take',
      name: 'Your pack',
    });
    expect(statusMarkers().map((m) => m.look?.name)).toEqual(['Down · 15 s']);
    setPromptTarget({ target: { kind: 'PACK', id: 41 }, verb: 'Take', name: 'Other’s pack' });
    expect(statusMarkers().map((m) => m.look?.name)).toContain('Your pack');
    setPromptTarget(null);
    publishEvents([
      packEvent(
        pack({ packId: 41, ownerId: 'other', ownerName: 'Other', shared: true }),
        'SHARED',
        41,
      ),
    ]);
    expect(statusMarkers().map((m) => m.look?.name)).toContain('Other’s pack');
    publishEvents([packEvent(null, 'TAKEN')]);
    expect(Object.keys(gameStore.getState().packs)).toEqual(['41']);
  });

  it('offers to revive a downed teammate first, and to take a pack', () => {
    const targets = new InteractionTargets({ nodes: [], content: gameContent(), nodeDefs: [] });
    const look = {
      x: 0,
      z: 0,
      yaw: 0,
      depleted: new Set<number>(),
      mainHand: undefined,
      items: [],
      item: () => undefined,
      downed: [{ id: 8, x: 0, z: -1.2, name: 'Mate' }],
      packs: [{ id: 40, x: 0.2, z: -1, name: 'your pack' }],
    };
    expect(targets.pick(look)).toEqual({
      target: { kind: 'DOWNED_PLAYER', id: 8 },
      verb: 'Revive',
      name: 'Mate',
    });
    expect(targets.pick({ ...look, downed: [] })).toEqual({
      target: { kind: 'PACK', id: 40 },
      verb: 'Take',
      name: 'your pack',
    });
    expect(targets.pick({ ...look, downed: [], packs: [] })).toBeNull();
  });
});
