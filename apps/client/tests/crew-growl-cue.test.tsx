import type { Party, SimEvent } from '@fch/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  chihuahuaStore,
  receiveChihuahuaEvents,
  resetChihuahuaState,
} from '../src/state/chihuahua-store';
import { publishGameState, resetGameState } from '../src/state/game-store';
import { ChihuahuaHudView, cueAngle } from '../src/ui/screens/chihuahuas/ChihuahuaHud';

/*
 * A crew member's growl (#465, slice 3) on the owner's HUD: who growls, pointing the way to what
 * it growls at, on the ring round the crosshair the wild ones' barks and growls use.
 */

const ME = 7;
const DOG = 21;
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
const growled = (dx: number, dz: number): SimEvent =>
  ({
    type: 'CREW_GROWLED',
    tick: 5,
    audience: 'me',
    entityId: DOG,
    instanceId: 'chihuahua-1',
    dx,
    dz,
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

describe('a crew growl on the HUD (#465)', () => {
  it('names the member and points the way it growls, out from where it stands', () => {
    // Facing -Z, it 1.5 m behind them growls toward +X: the cue is right, a little behind.
    receiveChihuahuaEvents([growled(1, 0)]);
    const cue = chihuahuaStore.getState().cue!;
    expect(cue.kind).toBe('CREW_GROWL');
    expect(cue.crew).toMatchObject({ entity: DOG, name: 'Pip', dx: 1, dz: 0, strength: 0.6 });
    expect(cueAngle(at(0, 0), cue)).toBeCloseTo(Math.PI / 2 + Math.atan2(1.5, 10), 6);
    const html = renderToStaticMarkup(
      <ChihuahuaHudView
        state={chihuahuaStore.getState()}
        near={null}
        calm
        inventory={null}
        cueShown
        noticeShown
        self={at(0, 0)}
        dogAt={null}
      />,
    );
    expect(html).toContain('data-kind="CREW_GROWL"');
    expect(html).toContain('Pip: GRRR');
  });

  it('each growl is a new cue; without a body it says nothing', () => {
    receiveChihuahuaEvents([growled(0, 1)]);
    const first = chihuahuaStore.getState().cue!.id;
    receiveChihuahuaEvents([growled(0, 1)]);
    expect(chihuahuaStore.getState().cue!.id).not.toBe(first);
    publishGameState({ entities: { [ME]: { kind: 'PLAYER', transform: at(0, 0) } } });
    const last = chihuahuaStore.getState().cue!.id;
    receiveChihuahuaEvents([growled(0, 1)]);
    expect(chihuahuaStore.getState().cue!.id).toBe(last);
  });
});
