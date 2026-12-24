import type { ServerMessage } from '@fch/protocol';
import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { describe, expect, it } from 'vitest';
import { LocalGameHost } from '../src/net/local-host';
import { wantsTestPhase } from '../src/net/starter-kit';

/**
 * `?phase=night` (#215): a test or preview launch that starts Day 1 at another phase, so the
 * WebKit luminance guard can check the camp at NIGHT without waiting for it.
 */
describe('test launch phase (test and preview builds only)', () => {
  it('is honoured only when allowed, for a real phase, in any case', () => {
    expect(wantsTestPhase('?phase=night', true)).toBe('NIGHT');
    expect(wantsTestPhase('?debug=gl&phase=Dusk', true)).toBe('DUSK');
    expect(wantsTestPhase('?phase=night', false)).toBeNull();
    expect(wantsTestPhase('?phase=noon', true)).toBeNull();
    expect(wantsTestPhase('?quality=medium', true)).toBeNull();
  });

  it('starts the single-player sim at that phase, and says so in the first sync', async () => {
    const sent: ServerMessage[] = [];
    const host = new LocalGameHost(
      { seed: 'test', displayName: 'Solo', staticWorld: testStaticWorld(), startPhase: 'NIGHT' },
      (m) => sent.push(m),
      () => 0,
    );
    await host.start(simModule, false);
    const sync = sent
      .flatMap((m) => (m.type === 'EVENTS' ? m.events : []))
      .find((e) => e.type === 'PHASE_SYNC');
    expect(sync).toMatchObject({ phase: 'NIGHT', day: 1 });
    host.stop();
  });

  it('starts at DAY without it', async () => {
    const sent: ServerMessage[] = [];
    const host = new LocalGameHost(
      { seed: 'test', displayName: 'Solo', staticWorld: testStaticWorld() },
      (m) => sent.push(m),
      () => 0,
    );
    await host.start(simModule, false);
    const sync = sent
      .flatMap((m) => (m.type === 'EVENTS' ? m.events : []))
      .find((e) => e.type === 'PHASE_SYNC');
    expect(sync).toMatchObject({ phase: 'DAY', day: 1 });
    host.stop();
  });
});
