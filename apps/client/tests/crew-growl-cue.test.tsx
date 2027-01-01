import type { Party, SimEvent } from '@fch/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  chihuahuaStore,
  receiveChihuahuaEvents,
  resetChihuahuaState,
} from '../src/state/chihuahua-store';
import { publishGameState, resetGameState } from '../src/state/game-store';

/*
 * A crew member's growl (#465, slice 3) reaches the owner's client as its own state, not as a cue
 * on the crosshair's ring (the supervisor's review: that ring cannot say "behind"): who growls, at
 * what, and the way it faced. `CrewGrowlSign` and the member's pose read it.
 */

const ME = 7;
const DOG = 21;
const FOE = 40;
const at = (x: number, z: number, yaw = 0) => ({ x, y: 0, z, yaw });
const party: Party = {
  version: 1,
  owner: 'me',
  members: [
    {
      version: 1,
      instanceId: 'chihuahua-1',
      chihuahuaId: 'chihuahua.hush',
      name: 'Pip',
      named: true,
      level: 1,
      joinedDay: 1,
    },
  ],
};
const growled = (instanceId = 'chihuahua-1'): SimEvent =>
  ({
    type: 'CREW_GROWLED',
    tick: 5,
    audience: 'me',
    entityId: DOG,
    instanceId,
    threat: FOE,
    dx: 0.6,
    dz: 0.8,
    strength: 0.6,
  }) as SimEvent;

beforeEach(() => {
  publishGameState({
    localEntityId: ME,
    localPlayerId: 'me',
    entities: {
      [ME]: { kind: 'PLAYER', transform: at(0, 0) },
      [DOG]: { kind: 'CHIHUAHUA', transform: at(0, 1.5) },
    },
  });
  receiveChihuahuaEvents([{ type: 'PARTY_CHANGED', tick: 1, party } as unknown as SimEvent]);
});
afterEach(() => {
  resetGameState();
  resetChihuahuaState();
});

describe('a crew growl on the client (#465)', () => {
  it('names the member, keeps its threat and way, and is no crosshair cue', () => {
    receiveChihuahuaEvents([growled()]);
    const { growl, cue } = chihuahuaStore.getState();
    expect(cue).toBeNull();
    expect(growl).toMatchObject({ member: DOG, threat: FOE, name: 'Pip', dx: 0.6, dz: 0.8 });
  });

  it('each growl is a new one; an unknown member is "Your crew"', () => {
    receiveChihuahuaEvents([growled()]);
    const first = chihuahuaStore.getState().growl!.id;
    receiveChihuahuaEvents([growled('chihuahua-9')]);
    const second = chihuahuaStore.getState().growl!;
    expect(second.id).not.toBe(first);
    expect(second.name).toBe('Your crew');
  });
});
