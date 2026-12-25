import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { parseGameLaunch } from '../src/net/create-transport';
import { LocalGameHost } from '../src/net/local-host';
import { wantsChihuahuas, wantsTestSpawn } from '../src/net/starter-kit';
import { createAppStore } from '../src/state/app-store';
import { AppStoreContext } from '../src/ui/app-context';
import { TestStarts } from '../src/ui/screens/TestStarts';

/**
 * #64: wild chihuahua encounters are off in every shipped preset until chihuahuas have their
 * models and screens. Test-kit builds turn them on for one game, from Test starts → Chihuahua
 * encounters (no query string needed) or `?chihuahuas=on`, exactly like the creatures switch.
 */
describe('the chihuahua encounters switch (#64)', () => {
  it('is read from the menu or ?chihuahuas=on, only with the test kit', () => {
    expect(wantsChihuahuas({ chihuahuas: true }, '', true)).toBe(true);
    expect(wantsChihuahuas({}, '?chihuahuas=on', true)).toBe(true);
    expect(wantsChihuahuas({}, '', true)).toBe(false);
    expect(wantsChihuahuas({ chihuahuas: 'yes' }, '?chihuahuas=1', true)).toBe(false);
    expect(wantsChihuahuas({ chihuahuas: true }, '?chihuahuas=on', false)).toBe(false);

    expect(parseGameLaunch({ chihuahuas: true }, '', true)).toEqual({
      mode: 'SINGLE_PLAYER',
      chihuahuas: true,
    });
    expect(parseGameLaunch({ scenario: 'start-scenario.scratch' }, '?chihuahuas=on', true)).toEqual(
      {
        mode: 'SINGLE_PLAYER',
        scenario: 'start-scenario.scratch',
        chihuahuas: true,
      },
    );
    // A production build, and multiplayer, never take it.
    expect(parseGameLaunch({ chihuahuas: true }, '?chihuahuas=on', false)).toEqual({
      mode: 'SINGLE_PLAYER',
    });
    expect(parseGameLaunch({ mode: 'MULTIPLAYER', chihuahuas: true }, '', true)).toEqual({
      mode: 'MULTIPLAYER',
      host: true,
    });
  });

  it('can place one a few steps ahead for a review capture, test builds only', () => {
    expect(wantsTestSpawn('?spawn=chihuahua.standard', true)).toBe('chihuahua.standard');
    expect(wantsTestSpawn('?spawn=chihuahua.standard', false)).toBeNull();
    expect(wantsTestSpawn('?spawn=chihuahua.', true)).toBeNull();
  });

  it('reaches the sim the worker creates', async () => {
    const createSim = vi.fn(simModule.createSim);
    for (const chihuahuaEncounters of [true, undefined]) {
      const host = new LocalGameHost(
        {
          seed: 'chihuahuas',
          displayName: 'Solo',
          staticWorld: testStaticWorld(),
          ...(chihuahuaEncounters ? { chihuahuaEncounters } : {}),
        },
        () => {},
        () => 0,
      );
      await host.start({ ...simModule, createSim }, false);
      expect(createSim.mock.lastCall?.[0]?.chihuahuaEncounters).toBe(chihuahuaEncounters);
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
      /<input[^>]*type="checkbox"[^>]*role="switch"[^>]*data-testid="test-start-chihuahuas"/,
    );
    expect(panel).not.toMatch(/data-testid="test-start-chihuahuas"[^>]*checked/);
    expect(panel.indexOf('test-start-chihuahuas')).toBeLessThan(
      panel.indexOf('test-start-scratch'),
    );
  });
});
