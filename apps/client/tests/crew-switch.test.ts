import { ChihuahuaType, StartScenarioType } from '@fch/content';
import { MAX_PARTY_SIZE, type SimEvent } from '@fch/protocol';
import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseGameLaunch } from '../src/net/create-transport';
import { wantsCrewInWorld } from '../src/net/crew-on';
import { LocalGameHost } from '../src/net/local-host';
import {
  chihuahuaStore,
  receiveChihuahuaEvents,
  resetChihuahuaState,
} from '../src/state/chihuahua-store';

/**
 * #465: a crew in the world. A test kit's `?crew=on` turns it on and nothing else does; the playable
 * build's is on unless `?crew=off`. The midway start then brings two members and the endgame four.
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

  it('is on in the playable build unless ?crew=off (playable 10)', () => {
    expect(wantsCrewInWorld('', false, true)).toBe(true);
    expect(wantsCrewInWorld('?start=endgame', false, true)).toBe(true);
    expect(wantsCrewInWorld('?crew=on', false, true)).toBe(true);
    expect(wantsCrewInWorld('?crew=off', false, true)).toBe(false);
    expect(wantsCrewInWorld('?crew=off', true, true)).toBe(false);
  });

  const content = simModule.defaultContent();
  const crewOf = (scenario: string) => content.get(StartScenarioType, scenario)!.crew;

  it('brings one to the start from scratch (#481), two to midway and four to the endgame, all real types, named', () => {
    expect(crewOf('start-scenario.scratch')).toHaveLength(1);
    expect(crewOf('start-scenario.midway')).toHaveLength(2);
    expect(crewOf('start-scenario.endgame')).toHaveLength(4);
    for (const s of content.all(StartScenarioType)) {
      expect(s.crew.length).toBeLessThanOrEqual(MAX_PARTY_SIZE);
      for (const m of s.crew) {
        expect(content.get(ChihuahuaType, m.chihuahua), m.chihuahua).toBeDefined();
        expect(m.name.length).toBeGreaterThan(0);
      }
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
      const crew = crewOf(scenario);
      const host = new LocalGameHost(
        {
          seed: 'crew',
          displayName: 'Solo',
          staticWorld: testStaticWorld(),
          scenario,
          ...(on ? { crewInWorld: true } : {}),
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
      expect(new Set(bodies.map((b) => b.chihuahuaId))).toEqual(
        new Set(on ? crew.map((m) => m.chihuahua) : []),
      );
      // Under the names content gives them, already named: no prompt opens. Without the switch
      // the scenario brings no crew at all.
      const party = events.flatMap((e) => (e.type === 'PARTY_CHANGED' ? [e.party] : [])).at(-1);
      expect(party?.members.map((m) => [m.chihuahuaId, m.name, m.named]) ?? []).toEqual(
        on ? crew.map((m) => [m.chihuahua, m.name, true]) : [],
      );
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
