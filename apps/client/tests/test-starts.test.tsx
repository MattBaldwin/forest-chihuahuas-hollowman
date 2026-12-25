import type { ServerMessage, SimEvent } from '@fch/protocol';
import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { parseGameLaunch } from '../src/net/create-transport';
import { LocalGameHost } from '../src/net/local-host';
import { TEST_KIT, scenarioId, wantsTestStart } from '../src/net/starter-kit';
import { createAppStore } from '../src/state/app-store';
import { App } from '../src/ui/App';
import { AppStoreContext } from '../src/ui/app-context';
import { TestStarts } from '../src/ui/screens/TestStarts';

/** #306: test starts are a test-kit feature, applied by the sim when the worker creates the game. */
describe('test starts (#306)', () => {
  it('reads a scenario from the menu or ?start=, only with the test kit', () => {
    expect(scenarioId('midway')).toBe('start-scenario.midway');
    expect(scenarioId('start-scenario.endgame')).toBe('start-scenario.endgame');
    for (const bad of ['', 'Mid Way', '../x', 'start-scenario.', 7, null]) {
      expect(scenarioId(bad)).toBeNull();
    }
    expect(wantsTestStart({ scenario: 'start-scenario.midway' }, '', true)).toBe(
      'start-scenario.midway',
    );
    expect(wantsTestStart({}, '?start=endgame', true)).toBe('start-scenario.endgame');
    expect(
      wantsTestStart({ scenario: 'start-scenario.midway' }, '?start=endgame', false),
    ).toBeNull();

    expect(parseGameLaunch({ scenario: 'start-scenario.midway' }, '', true)).toEqual({
      mode: 'SINGLE_PLAYER',
      scenario: 'start-scenario.midway',
    });
    // A production build (no test kit) starts a new game whatever the launch asked for.
    expect(parseGameLaunch({ scenario: 'start-scenario.midway' }, '?start=endgame', false)).toEqual(
      {
        mode: 'SINGLE_PLAYER',
      },
    );
    // Multiplayer never takes one.
    expect(
      parseGameLaunch({ mode: 'MULTIPLAYER', scenario: 'start-scenario.midway' }, '', true),
    ).toEqual({ mode: 'MULTIPLAYER', host: true });
  });

  it('starts the local game from the scenario: day, level, gear, pack and stash synced', async () => {
    const sent: ServerMessage[] = [];
    const host = new LocalGameHost(
      {
        seed: 'test-start',
        displayName: 'Solo',
        staticWorld: testStaticWorld(),
        scenario: 'start-scenario.midway',
      },
      (m) => sent.push(m),
      () => 0,
    );
    await host.start(simModule, false);
    const synced: SimEvent[] = sent.flatMap((m) => (m.type === 'EVENTS' ? m.events : []));
    const of = <T extends SimEvent['type']>(type: T) =>
      synced.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
    // Only syncs reach the client: the start itself (the XP award, the equips) is not replayed.
    expect(of('XP_CHANGED').map((e) => e.source)).toEqual(['SYNC']);
    expect(of('XP_CHANGED')[0]?.progression.level).toBe(10);
    expect(of('PHASE_SYNC')[0]).toMatchObject({ day: 8, phase: 'DAY' });
    const worn = Object.values(of('EQUIPMENT_CHANGED')[0]!.equipment).filter(Boolean);
    expect(worn).toHaveLength(5);
    expect(of('INVENTORY_CHANGED')[0]?.inventory.slots.filter(Boolean).length).toBeGreaterThan(0);
    expect(of('STASH_CHANGED')[0]?.inventory.slots.filter(Boolean).length).toBeGreaterThan(0);
    host.stop();
  });

  it('starts a new game for an id that names no scenario', async () => {
    const sent: ServerMessage[] = [];
    const host = new LocalGameHost(
      {
        seed: 'test-start',
        displayName: 'Solo',
        staticWorld: testStaticWorld(),
        scenario: 'start-scenario.nope',
      },
      (m) => sent.push(m),
      () => 0,
    );
    await host.start(simModule, false);
    const xp = sent
      .flatMap((m) => (m.type === 'EVENTS' ? m.events : []))
      .find((e) => e.type === 'XP_CHANGED');
    expect(xp).toMatchObject({ progression: { level: 1, xp: 0 } });
    host.stop();
  });

  it('offers Test starts under Single Player in this (test-kit) build, one button a scenario', () => {
    expect(TEST_KIT).toBe(true);
    const store = createAppStore();
    const menu = renderToStaticMarkup(
      <AppStoreContext.Provider value={store}>
        <App />
      </AppStoreContext.Provider>,
    );
    expect(menu.indexOf('menu-test-starts')).toBeGreaterThan(menu.indexOf('menu-single-player'));
    expect(menu.indexOf('menu-test-starts')).toBeLessThan(menu.indexOf('menu-host'));
    const panel = renderToStaticMarkup(
      <AppStoreContext.Provider value={store}>
        <TestStarts />
      </AppStoreContext.Provider>,
    );
    const order = ['scratch', 'midway', 'endgame'].map((n) => panel.indexOf(`test-start-${n}`));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(panel).toContain('From scratch');
  });
});
