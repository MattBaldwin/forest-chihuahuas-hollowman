import { ChihuahuaType } from '@fch/content';
import { MAX_PARTY_SIZE, type SimEvent } from '@fch/protocol';
import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseGameLaunch } from '../src/net/create-transport';
import { CREW_AT_START, wantsCrewInWorld } from '../src/net/crew-on';
import { LocalGameHost } from '../src/net/local-host';
import {
  chihuahuaStore,
  receiveChihuahuaEvents,
  resetChihuahuaState,
} from '../src/state/chihuahua-store';

/**
 * #465: a crew in the world, for the supervisor's films first. `?crew=on` turns it on and nothing
 * else does; the midway start then brings two members and the endgame four.
 */
describe('the crew switch (#465)', () => {
  it('is read from ?crew=on only, where the test switches are honoured, single player only', () => {
    expect(wantsCrewInWorld('?crew=on', true)).toBe(true);
    expect(wantsCrewInWorld('?crew=on', false)).toBe(false);
    expect(wantsCrewInWorld('?crew=1', true)).toBe(false);
    expect(wantsCrewInWorld('', true)).toBe(false);
    expect(parseGameLaunch({}, '?crew=on', true)).toMatchObject({ crew: true });
    expect(parseGameLaunch({}, '', true)).not.toHaveProperty('crew');
    expect(parseGameLaunch({ mode: 'MULTIPLAYER' }, '?crew=on', true)).not.toHaveProperty('crew');
  });

  it('brings two to the midway start and four to the endgame, all real types', () => {
    expect(CREW_AT_START['start-scenario.midway']).toHaveLength(2);
    expect(CREW_AT_START['start-scenario.endgame']).toHaveLength(4);
    expect(CREW_AT_START['start-scenario.scratch']).toBeUndefined();
    const content = simModule.defaultContent();
    for (const crew of Object.values(CREW_AT_START)) {
      expect(crew.length).toBeLessThanOrEqual(MAX_PARTY_SIZE);
      for (const id of crew) expect(content.get(ChihuahuaType, id), id).toBeDefined();
    }
  });

  it('reaches the sim, whose start puts the crew beside the player', async () => {
    const createSim = vi.fn(simModule.createSim);
    for (const [scenario, on] of [
      ['start-scenario.midway', true],
      ['start-scenario.endgame', true],
      ['start-scenario.midway', false],
    ] as const) {
      const sent: unknown[] = [];
      const startCrew = CREW_AT_START[scenario]!;
      const host = new LocalGameHost(
        {
          seed: 'crew',
          displayName: 'Solo',
          staticWorld: testStaticWorld(),
          scenario,
          ...(on ? { crewInWorld: true, startCrew } : {}),
        },
        (m) => sent.push(m),
        () => now,
      );
      let now = 0;
      await host.start({ ...simModule, createSim }, false);
      // A second of play: the bodies come out beside their owner on the first ticks.
      for (let i = 0; i < 10; i++) {
        now += 100;
        host.alive();
        host.update();
      }
      const options = createSim.mock.lastCall?.[0];
      expect(options?.crewInWorld).toBe(on ? true : undefined);
      const events = sent.flatMap((m) =>
        (m as { type?: string }).type === 'EVENTS' ? (m as { events: SimEvent[] }).events : [],
      );
      const bodies = events.flatMap((e) => (e.type === 'CREW_MEMBERS' ? e.members : []));
      expect(new Set(bodies.map((b) => b.chihuahuaId))).toEqual(new Set(on ? startCrew : []));
      host.stop();
    }
  });
});

describe('crew bodies in the chihuahua store (#465)', () => {
  afterEach(() => resetChihuahuaState());
  const members = (...ids: [number, string][]) =>
    ids.map(([entity, chihuahuaId]) => ({
      entity,
      owner: 'p1',
      instanceId: `i${entity}`,
      chihuahuaId,
      state: 'FOLLOW' as const,
    }));

  it('keeps every crew body by entity, and a full list replaces the last', () => {
    receiveChihuahuaEvents([
      { type: 'CREW_MEMBERS', tick: 1, full: true, members: members([5, 'chihuahua.standard']) },
    ] as SimEvent[]);
    expect([...chihuahuaStore.getState().crew]).toEqual([[5, 'chihuahua.standard']]);
    receiveChihuahuaEvents([
      { type: 'CREW_MEMBERS', tick: 2, full: true, members: members([7, 'chihuahua.hush']) },
    ] as SimEvent[]);
    expect([...chihuahuaStore.getState().crew]).toEqual([[7, 'chihuahua.hush']]);
  });

  it('takes a body off the wild list once it is a member', () => {
    receiveChihuahuaEvents([
      {
        type: 'WILD_CHIHUAHUAS',
        tick: 1,
        full: true,
        chihuahuas: [{ entity: 9, chihuahuaId: 'chihuahua.moss' }],
      },
      { type: 'CREW_MEMBERS', tick: 1, full: true, members: members([9, 'chihuahua.moss']) },
    ] as SimEvent[]);
    expect(chihuahuaStore.getState().wild.has(9)).toBe(false);
    expect(chihuahuaStore.getState().crew.get(9)).toBe('chihuahua.moss');
  });
});
