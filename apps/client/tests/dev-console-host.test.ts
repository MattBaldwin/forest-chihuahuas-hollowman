import type { IntentResultMessage } from '@fch/protocol';
import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { describe, expect, it, vi } from 'vitest';
import { LocalGameHost } from '../src/net/local-host';

/**
 * #30: single player runs console commands only when the build asks for dev mode (development
 * and test-kit builds); the worker's sim decides, as a server's does.
 */
describe('the console in single player (#30)', () => {
  it('reaches the sim the worker creates, which runs commands only in dev mode', async () => {
    const createSim = vi.fn(simModule.createSim);
    for (const devMode of [true, undefined]) {
      const sent: unknown[] = [];
      const host = new LocalGameHost(
        {
          seed: 'dev-console',
          displayName: 'Solo',
          staticWorld: testStaticWorld(),
          ...(devMode ? { devMode } : {}),
        },
        (m) => sent.push(m),
        () => 0,
      );
      await host.start({ ...simModule, createSim }, false);
      expect(createSim.mock.lastCall?.[0]?.devMode).toBe(devMode);
      host.receive({
        type: 'INTENT',
        requestId: 5,
        intent: { type: 'DEV_COMMAND', name: 'phase', args: ['set', 'NIGHT'] },
      });
      const result = sent.find(
        (m): m is IntentResultMessage => (m as { type?: string }).type === 'INTENT_RESULT',
      );
      expect(result).toMatchObject(
        devMode ? { requestId: 5, ok: true } : { requestId: 5, ok: false, reason: 'DEV_MODE_OFF' },
      );
      host.stop();
    }
  });
});
