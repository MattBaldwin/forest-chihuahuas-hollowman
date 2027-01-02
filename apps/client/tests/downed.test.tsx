import { readFileSync } from 'node:fs';
import { clearNamedHolds } from '../src/comms/named-hold';
import { fileURLToPath } from 'node:url';
import { SERVER_TICK_HZ, type EntityState, type PackState, type SimEvent } from '@fch/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { nearFade } from '../src/comms/ping-markers';
import { secondsLeft, statusMarkers, timeLeft } from '../src/scenes/downed/status-markers';
import { InteractionTargets } from '../src/scenes/gathering/interaction-targets';
import { gameStore, publishEvents, resetGameState } from '../src/state/game-store';
import { refusalText, setPromptTarget } from '../src/state/interaction-store';
import { selectDowned } from '../src/ui/touch/touch-context';
import { DownedCard, TeammateRows } from '../src/ui/screens/downed/DownedOverlay';
import {
  downedRows,
  downedTeammates,
  MAX_DOWNED_ROWS,
  URGENT_SECONDS,
} from '../src/ui/screens/downed/downed-rows';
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

function cssOf(path: string): string {
  return readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
}

describe('the downed screen (#42)', () => {
  it('says plainly that gear stays behind if nobody comes, and counts down', () => {
    // A teammate is up: help can still come, and revived means gear kept (#296 round 10).
    const text = downedText({ bleedOutEndsTick: 100, alone: false }, false);
    expect(text.title).toBe('You’re down');
    // Round 12, H; kept by the supervisor's decision on #397 rule 4: with a teammate up, crawl.
    expect(text.stakes).toBe('Crawl toward your teammate.');
    // Then the dim line: revived means gear kept; at 0:00, camp, and the pack stays where they fell.
    expect(text.hint).toMatch(/Revived, you keep your gear/);
    expect(text.hint).toMatch(/At 0:00 you wake at camp; your pack stays here/);
    // Nobody can come: what happens at 0:00.
    expect(downedText({ bleedOutEndsTick: 100, alone: true }, false).stakes).toMatch(
      /Nobody can reach you\. At 0:00 you wake at camp, and your gear stays here in your pack/,
    );
    const all = downedText({ bleedOutEndsTick: 100, alone: false }, true);
    expect(all.title).toBe('Everyone is down');
    expect(all.stakes).toMatch(/Nobody is left.*Morning comes at camp.*gear stays here/);
    // Never seconds alone ("541 s", #373): minutes and seconds everywhere.
    for (const t of [text, all]) expect(`${t.stakes} ${t.hint ?? ''}`).not.toMatch(/\d+ ?s\b/);
    expect(secondsLeft(100, 60)).toBe(2);
    expect(secondsLeft(100, 61)).toBe(2);
    expect(secondsLeft(100, 140)).toBe(0);
  });

  it('shows the countdown while down, and says everyone is down without one', () => {
    const down = { bleedOutEndsTick: 800, alone: false };
    const html = renderToStaticMarkup(<DownedCard down={down} everyoneDown={false} tick={200} />);
    expect(html).toContain('data-testid="downed-screen"');
    expect(html).toContain('You’re down');
    expect(html).toMatch(/data-testid="downed-countdown">0:30</);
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

describe('the rows at the top (#296 round 10)', () => {
  const at = (x: number, z: number, e: EntityState): EntityState => ({
    ...e,
    transform: { x, y: 0, z, yaw: 0 },
  });
  it('gives each downed teammate one row (who, how long, how far), the least time first', () => {
    const hz = SERVER_TICK_HZ;
    const entities = {
      [ME]: at(0, 0, player('me', 'Me', { downed: { bleedOutEndsTick: 50, alone: false } })),
      8: at(
        0,
        -6,
        player('mate', 'Mate', {
          downed: { bleedOutEndsTick: 600 * hz, alone: false, bleedOutTicks: 600 * hz },
        }),
      ),
      9: at(
        3,
        4,
        player('wren', 'Wren', {
          downed: { bleedOutEndsTick: 30 * hz, alone: false, bleedOutTicks: 120 * hz },
        }),
      ),
      10: at(9, 9, player('up', 'Up')),
    };
    const rows = downedRows(entities, ME, 0);
    // Not the local player (they have their own card), not someone standing.
    expect(rows.map((r) => [r.name, r.seconds, r.metres])).toEqual([
      ['Wren', 30, 5],
      ['Mate', 600, 6],
    ]);
    expect(rows[0]!.left).toBeCloseTo(0.25);
    // Before the local player appears, no distance.
    expect(downedRows(entities, null, 0).every((r) => r.metres === null)).toBe(true);
    const html = renderToStaticMarkup(<TeammateRows rows={rows} />);
    expect(html.match(/data-testid="downed-row"/g)).toHaveLength(2);
    expect(html).toContain('>Wren<');
    expect(html).toContain('>0:30<'); // minutes and seconds, never "30 s"
    expect(html).toContain('>10:00<');
    expect(html).toContain('>5 m<');
    // A quarter of Wren's time left, but 30 s: not yet urgent, so the arc is not red either.
    expect(html).not.toContain('data-low="true"');
  });

  it('shows at most three rows', () => {
    const entities = Object.fromEntries(
      [1, 2, 3, 4, 5].map((i) => [
        i,
        player(`p${i}`, `P${i}`, { downed: { bleedOutEndsTick: 100 * i, alone: false } }),
      ]),
    );
    const rows = downedRows(entities, null, 0);
    expect(MAX_DOWNED_ROWS).toBe(3);
    expect(rows.map((r) => r.name)).toEqual(['P1', 'P2', 'P3']);
  });

  it('marks a row urgent under 15 s: its time steady, larger and a strong red, its arc too (round 12, F)', () => {
    const hz = SERVER_TICK_HZ;
    // B has most of a long time left but only 15 s: the arc's share decides nothing.
    const entities = {
      1: player('a', 'A', {
        downed: { bleedOutEndsTick: 14 * hz, alone: false, bleedOutTicks: 15 * hz },
      }),
      2: player('b', 'B', {
        downed: { bleedOutEndsTick: 15 * hz, alone: false, bleedOutTicks: 100 * hz },
      }),
    };
    const rows = downedRows(entities, null, 0);
    expect(URGENT_SECONDS).toBe(15);
    const html = renderToStaticMarkup(<TeammateRows rows={rows} />);
    expect(html.match(/data-urgent="(true|false)"/g)).toEqual([
      'data-urgent="true"',
      'data-urgent="false"',
    ]);
    // The arc turns red at the same moment as the number, by the same constant.
    expect(html.match(/data-low="(true|false)"/g)).toEqual(['data-low="true"', 'data-low="false"']);
    const css = cssOf('../src/ui/screens/downed/DownedOverlay.module.css');
    const rule = css.slice(css.indexOf(".row[data-urgent='true'] .rowTime {")).split('}')[0]!;
    expect(rule).toMatch(/color: #ff5f52;/);
    expect(rule).toMatch(/font-size: 1\.1875rem;/);
    // Steady: no animation on an urgent row.
    expect(css).not.toMatch(/data-urgent[^{]*\{[^}]*animation/);
  });

  it('while the player is down too, shows the most urgent row and how many more (round 12, G)', () => {
    const entities = {
      [ME]: player('me', 'Me', { downed: { bleedOutEndsTick: 50, alone: false } }),
      1: player('a', 'A', { downed: { bleedOutEndsTick: 300, alone: false } }),
      2: player('b', 'B', { downed: { bleedOutEndsTick: 100, alone: false } }),
      3: player('c', 'C', { downed: { bleedOutEndsTick: 200, alone: false } }),
    };
    expect(downedTeammates(entities, ME)).toBe(3);
    const rows = downedRows(entities, ME, 0);
    const html = renderToStaticMarkup(<TeammateRows rows={rows.slice(0, 1)} more={2} />);
    expect(html.match(/data-testid="downed-row"/g)).toHaveLength(1);
    expect(html).toContain('>B<'); // the least time left
    expect(html).toMatch(/data-testid="downed-row-more"[^>]*>\+2</);
    // No "+0" when there is nobody else.
    expect(renderToStaticMarkup(<TeammateRows rows={rows.slice(0, 1)} more={0} />)).not.toContain(
      'downed-row-more',
    );
  });
});

describe('markers and prompts (#42)', () => {
  it('down with a team, marks the nearest teammate on their feet; alone, nobody (#397)', () => {
    const at = (x: number) => ({ x, y: 0, z: 0 });
    const base = {
      localEntityId: ME,
      localPlayerId: 'me',
      tick: 0,
    };
    const mates = {
      8: { ...player('far', 'Far'), transform: { ...player('far', 'Far').transform!, ...at(30) } },
      9: {
        ...player('near', 'Near'),
        transform: { ...player('near', 'Near').transform!, ...at(10) },
      },
      10: player('down', 'Down', { downed: { bleedOutEndsTick: 300, alone: false } }),
    };
    const me = (alone: boolean | null) => ({
      ...player('me', 'Me', alone === null ? {} : { downed: { bleedOutEndsTick: 400, alone } }),
      transform: { ...player('me', 'Me').transform!, ...at(0) },
    });
    const mateNames = () =>
      statusMarkers()
        .filter((m) => m.pingType === 'status.mate')
        .map((m) => m.look?.name);
    gameStore.setState({ ...base, entities: { [ME]: me(false), ...mates } });
    expect(mateNames()).toEqual(['Near']);
    gameStore.setState({ ...base, entities: { [ME]: me(true), ...mates } });
    expect(mateNames()).toEqual([]);
    gameStore.setState({ ...base, entities: { [ME]: me(null), ...mates } });
    expect(mateNames()).toEqual([]);
  });

  it('marks downed teammates with their time left, and packs the player may take', () => {
    gameStore.setState({
      localEntityId: ME,
      localPlayerId: 'me',
      tick: 0,
      entities: {
        [ME]: player('me', 'Me', { downed: { bleedOutEndsTick: 400, alone: false } }),
        8: player('mate', 'Mate', {
          downed: { bleedOutEndsTick: 300, alone: false, bleedOutTicks: 1200 },
        }),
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
    // Down with a team (#397): the teammate on their feet, "Other", is marked last.
    expect(markers.map((m) => m.look?.name)).toEqual(['DOWN 0:15', 'Your pack', 'Other']);
    expect(markers[2]!.look).toMatchObject({ icon: 'MATE', who: '' });
    expect(markers[2]!.pingType).toBe('status.mate');
    expect(markers[0]!.look?.who).toBe('Mate');
    // #296 round 10: a fallen-figure disc on the body, its ring a quarter full (300 of 1200
    // ticks left), never faint.
    expect(markers[0]!.look).toMatchObject({ icon: 'DOWNED', ring: 0.25, urgent: false });
    expect(timeLeft({ bleedOutEndsTick: 300, alone: false }, 0)).toBe(1); // no length: full
    expect(timeLeft({ bleedOutEndsTick: 300, alone: false, bleedOutTicks: 1200 }, 400)).toBe(0);
    expect(nearFade('status.downed', 1, true)).toBeGreaterThanOrEqual(0.85);
    // The pack: a backpack glyph, and no line under "Your pack, 24 m".
    expect(markers[1]!.look).toMatchObject({ icon: 'PACK', who: '', rise: 2.4 });
    // Reaching it, the marker fades so the pack itself shows; placed pings never fade.
    expect(nearFade('status.pack', 10)).toBe(1);
    // #397 blind review of 2ec8df25: whole to 4 m, then down to 0.6 at 2 m (in reach, where the
    // thing's own ring takes over), never a ghost before that.
    expect(nearFade('status.pack', 4)).toBe(1);
    expect(nearFade('status.pack', 3)).toBeCloseTo(0.8);
    expect(nearFade('status.pack', 1)).toBeCloseTo(0.6);
    expect(nearFade('ping.danger', 1)).toBe(1);
    // Once Take shows for it (or the take runs), the pack is at hand: no marker, no "0 m".
    setPromptTarget({
      target: { kind: 'PACK', id: pack().packId },
      verb: 'Take',
      name: 'Your pack',
    });
    expect(statusMarkers().map((m) => m.look?.name)).toEqual(['DOWN 0:15', 'Other']);
    setPromptTarget({ target: { kind: 'PACK', id: 41 }, verb: 'Take', name: 'Other’s pack' });
    // Use let go of it: its marker is back once the short hold has passed (named-hold).
    clearNamedHolds();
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

  it('offers a teammate, then a pack, within reach whatever the look; before the fire (#397)', () => {
    const targets = new InteractionTargets({ nodes: [], content: gameContent(), nodeDefs: [] });
    const fire = {
      id: 3,
      x: 0,
      z: -1.5,
      radius: 0.6,
      prompt: {
        target: { kind: 'CAMPFIRE', id: 3 },
        verb: 'Feed',
        name: 'Campfire',
        act: { intent: 'FEED' },
      },
    } as never;
    // Looking toward -z, at the fire; the teammate lies behind, 1.5 m off, past the 1 m where
    // anything counts as faced; the pack at the side.
    const look = {
      x: 0,
      z: 0,
      yaw: 0,
      depleted: new Set<number>(),
      mainHand: undefined,
      items: [],
      item: () => undefined,
      fire,
      downed: [{ id: 8, x: 0, z: 1.5, name: 'Mate' }],
      packs: [{ id: 40, x: 1.4, z: 0.3, name: 'Your pack' }],
    };
    expect(targets.pick(look)?.target).toEqual({ kind: 'DOWNED_PLAYER', id: 8 });
    expect(targets.pick({ ...look, downed: [] })?.target).toEqual({ kind: 'PACK', id: 40 });
    expect(targets.pick({ ...look, downed: [], packs: [] })?.target).toEqual({
      kind: 'CAMPFIRE',
      id: 3,
    });
    // Reach is unchanged: out of it, behind, nothing of theirs is offered.
    expect(
      targets.pick({ ...look, downed: [{ id: 8, x: 0, z: 2.6, name: 'Mate' }], packs: [] })?.target,
    ).toEqual({ kind: 'CAMPFIRE', id: 3 });
  });
});
