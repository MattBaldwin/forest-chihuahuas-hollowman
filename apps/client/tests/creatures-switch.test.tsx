import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { parseGameLaunch } from '../src/net/create-transport';
import { LocalGameHost } from '../src/net/local-host';
import { wantsCreatures } from '../src/net/starter-kit';
import { createAppStore } from '../src/state/app-store';
import { AppStoreContext } from '../src/ui/app-context';
import { TestStarts } from '../src/ui/screens/TestStarts';

/**
 * #46: creature spawning is off in every shipped preset until the creatures have their models.
 * Test-kit builds turn it on for one game, from Test starts → Creatures (no query string needed,
 * as an iOS artifact preview can't pass one) or `?creatures=on`.
 */
describe('the creatures switch (#46)', () => {
  it('is read from the menu or ?creatures=on, only with the test kit', () => {
    expect(wantsCreatures({ creatures: true }, '', true)).toBe(true);
    expect(wantsCreatures({}, '?creatures=on', true)).toBe(true);
    expect(wantsCreatures({}, '', true)).toBe(false);
    expect(wantsCreatures({ creatures: 'yes' }, '?creatures=1', true)).toBe(false);
    expect(wantsCreatures({ creatures: true }, '?creatures=on', false)).toBe(false);

    expect(parseGameLaunch({ creatures: true }, '', true)).toEqual({
      mode: 'SINGLE_PLAYER',
      creatures: true,
    });
    expect(parseGameLaunch({ scenario: 'start-scenario.scratch' }, '?creatures=on', true)).toEqual({
      mode: 'SINGLE_PLAYER',
      scenario: 'start-scenario.scratch',
      creatures: true,
    });
    // A production build, and multiplayer, never take it.
    expect(parseGameLaunch({ creatures: true }, '?creatures=on', false)).toEqual({
      mode: 'SINGLE_PLAYER',
    });
    expect(parseGameLaunch({ mode: 'MULTIPLAYER', creatures: true }, '', true)).toEqual({
      mode: 'MULTIPLAYER',
      host: true,
    });
  });

  it('reaches the sim the worker creates', async () => {
    const createSim = vi.fn(simModule.createSim);
    for (const enemySpawns of [true, undefined]) {
      const host = new LocalGameHost(
        {
          seed: 'creatures',
          displayName: 'Solo',
          staticWorld: testStaticWorld(),
          ...(enemySpawns ? { enemySpawns } : {}),
        },
        () => {},
        () => 0,
      );
      await host.start({ ...simModule, createSim }, false);
      expect(createSim.mock.lastCall?.[0]?.enemySpawns).toBe(enemySpawns);
      host.stop();
    }
  });

  it('is a switch in the Test starts panel, off to begin with', () => {
    const panel = renderToStaticMarkup(
      <AppStoreContext.Provider value={createAppStore()}>
        <TestStarts />
      </AppStoreContext.Provider>,
    );
    expect(panel).toMatch(
      /<input[^>]*type="checkbox"[^>]*role="switch"[^>]*data-testid="test-start-creatures"/,
    );
    expect(panel).not.toMatch(/data-testid="test-start-creatures"[^>]*checked/);
    expect(panel.indexOf('test-start-creatures')).toBeLessThan(panel.indexOf('test-start-scratch'));
  });
});
