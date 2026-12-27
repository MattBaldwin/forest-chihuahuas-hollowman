import type { SimEvent } from '@fch/protocol';
import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { LocalGameHost } from '../src/net/local-host';
import type { ServerMessage } from '@fch/protocol';
import { gameStore, publishEvents, resetGameState } from '../src/state/game-store';
import { XpHud, XpHudView } from '../src/ui/screens/xp/XpHud';
import {
  gainLabel,
  gainNote,
  perkLine,
  perkLines,
  xpDetail,
  xpLine,
} from '../src/ui/screens/xp/xp-labels';

const xpEvent = (
  over: Partial<Extract<SimEvent, { type: 'XP_CHANGED' }>> = {},
): Extract<SimEvent, { type: 'XP_CHANGED' }> => ({
  type: 'XP_CHANGED',
  tick: 5,
  audience: 'me',
  entityId: 1,
  source: 'KILL',
  gained: 40,
  multiplier: 1,
  levelsGained: 0,
  progression: { xp: 340, level: 4, levelXp: 180, nextLevelXp: 550 },
  ...over,
});

afterEach(() => resetGameState());

describe('XP labels', () => {
  it('shows progress within the level, on the bar’s scale, and the cap', () => {
    const mid = { xp: 340, level: 4, levelXp: 180, nextLevelXp: 550 };
    expect(xpLine(mid)).toBe('160 / 370 XP');
    expect(xpDetail(mid)).toBe('210 XP to level 5 · 340 XP in all');
    const cap = { xp: 6670, level: 20, levelXp: 6670, nextLevelXp: null };
    expect(xpLine(cap)).toBe('Max level');
    expect(xpDetail(cap)).toBe('Max level · 6,670 XP in all');
  });

  it('names the gain and calls out the night bonus', () => {
    expect(gainLabel({ gained: 1500 })).toBe('+1,500 XP');
    expect(gainNote({ source: 'KILL', multiplier: 1 })).toBe('Kill');
    expect(gainNote({ source: 'KILL', multiplier: 1.5 })).toBe('Night kill outside the light ×1.5');
    expect(gainNote({ source: 'POI_DISCOVERY', multiplier: 1 })).toBe('New place found');
    expect(gainNote({ source: 'SYNC', multiplier: 1 })).toBe('');
  });

  it('lists the perks the levels crossed gave, summed per stat', () => {
    expect(perkLine({ stat: 'MOVE_SPEED', op: 'MULTIPLY', value: 1.02 })).toBe('+2% move speed');
    expect(perkLines(gameContent(), 2, 1)).toEqual(['+4 max stamina', '+0.25 damage']);
    expect(perkLines(gameContent(), 5, 2)).toEqual([
      '+8 max stamina',
      '+0.25 damage',
      '+0.5 armour',
      '+2% move speed',
    ]);
    expect(perkLines(gameContent(), 1, 0)).toEqual([]);
  });
});

describe('XP in the game store', () => {
  it('keeps the progression from every XP_CHANGED, and gains (not syncs) for feedback', () => {
    publishEvents([xpEvent({ source: 'SYNC', gained: 0 })]);
    expect(gameStore.getState().progression?.xp).toBe(340);
    expect(gameStore.getState().lastXpGain).toBeNull();
    publishEvents([xpEvent(), xpEvent({ gained: 60, multiplier: 1.5 })]);
    expect(gameStore.getState().lastXpGain).toMatchObject({ seq: 2, gained: 60, multiplier: 1.5 });
    publishEvents([xpEvent({ levelsGained: 1 })]);
    expect(gameStore.getState().lastXpGain).toMatchObject({ seq: 3, levelsGained: 1, level: 4 });
  });

  it('ignores another player’s public level-up for the local bar', () => {
    publishEvents([{ type: 'PLAYER_LEVELED_UP', tick: 1, entityId: 9, playerId: 'x', level: 3 }]);
    expect(gameStore.getState().progression).toBeNull();
  });
});

describe('XP HUD', () => {
  it('renders nothing before the first sync', () => {
    expect(renderToStaticMarkup(<XpHud />)).toBe('');
  });

  it('shows the level, the bar, the gain and the level-up card', () => {
    publishEvents([xpEvent({ gained: 60, multiplier: 1.5, levelsGained: 1 })]);
    const { progression, lastXpGain } = gameStore.getState();
    const html = renderToStaticMarkup(
      <XpHudView progression={progression!} gain={lastXpGain} shown />,
    );
    expect(html).toContain('data-testid="xp-bar"');
    expect(html).toContain('Level 4');
    expect(html).toContain('160 / 370 XP');
    expect(html).toContain('aria-valuenow="43"'); // (340 − 180) / (550 − 180)
    expect(html).toContain('+60 XP');
    expect(html).toContain('Night kill outside the light ×1.5');
    expect(html).toContain('data-testid="level-up"');
    expect(html).toContain('+0.25 damage');
    const quiet = renderToStaticMarkup(
      <XpHudView progression={progression!} gain={lastXpGain} shown={false} />,
    );
    expect(quiet).toContain('data-shown="false"');
    expect(quiet).not.toContain('+60 XP');
  });

  it('never shows "+0 XP" (#296 round 12, H)', () => {
    publishEvents([xpEvent({ gained: 0, multiplier: 1, levelsGained: 0 })]);
    const { progression, lastXpGain } = gameStore.getState();
    expect(lastXpGain?.gained).toBe(0);
    for (const touch of [false, true]) {
      const html = renderToStaticMarkup(
        <XpHudView progression={progression!} gain={lastXpGain} shown touch={touch} />,
      );
      expect(html).not.toContain('+0 XP');
      expect(html).not.toContain('data-testid="xp-gain"');
    }
  });
});

describe('single player sends the XP sync', () => {
  it('includes the progression in the first sync', async () => {
    const sent: ServerMessage[] = [];
    const host = new LocalGameHost(
      { seed: 'xp', displayName: 'Solo', staticWorld: testStaticWorld() },
      (m) => sent.push(m),
      () => 0,
    );
    await host.start(simModule, false);
    const events = sent.flatMap((m) => (m.type === 'EVENTS' ? m.events : []));
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'XP_CHANGED',
        source: 'SYNC',
        progression: { xp: 0, level: 1, levelXp: 0, nextLevelXp: 60 },
      }),
    );
    host.stop();
  });
});
