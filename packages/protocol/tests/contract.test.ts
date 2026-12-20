import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  ERROR_CODES,
  ERROR_MESSAGES,
  GAME_CODE_ALPHABET,
  GAME_CODE_LENGTH,
  MAX_PARTY_SIZE,
  MAX_PLAYERS,
  PHASES,
  RECONNECT_WINDOW_MS,
  SERVER_TICK_HZ,
  TICK_MS,
  eventsFor,
  fullSnapshotMessage,
  isErrorCode,
  isIntentType,
  type Intent,
  type IntentOf,
  type Phase,
  type SnapshotMessage,
  type SimEvent,
  type WorldSnapshot,
} from '../src';

describe('constants', () => {
  it('match the bible', () => {
    expect(MAX_PLAYERS).toBe(10);
    expect(MAX_PARTY_SIZE).toBe(4);
    expect(SERVER_TICK_HZ).toBe(20);
    expect(TICK_MS).toBe(50);
    expect(RECONNECT_WINDOW_MS).toBe(180_000);
    expect(GAME_CODE_LENGTH).toBe(6);
    expect(GAME_CODE_ALPHABET).toBe('ABCDEFGHJKMNPQRSTUVWXYZ23456789');
    expect(PHASES).toEqual(['DAY', 'DUSK', 'NIGHT', 'DAWN']);
    expectTypeOf<Phase>().toEqualTypeOf<'DAY' | 'DUSK' | 'NIGHT' | 'DAWN'>();
  });
});

describe('errors', () => {
  it('has a message for every code', () => {
    for (const code of ERROR_CODES) expect(ERROR_MESSAGES[code]).toBeTruthy();
    expect(ERROR_CODES).toEqual(
      expect.arrayContaining(['ROOM_FULL', 'INVALID_CODE', 'LATE_JOIN_CLOSED']),
    );
    expect(isErrorCode('ROOM_FULL')).toBe(true);
    expect(isErrorCode('NOPE')).toBe(false);
    expect(isErrorCode(3)).toBe(false);
  });
});

describe('intents', () => {
  it('narrow by type', () => {
    const intent: Intent = { type: 'CRAFT', recipeId: 'recipe.torch', count: 1 };
    expect(isIntentType(intent, 'CRAFT')).toBe(true);
    expect(isIntentType(intent, 'EQUIP')).toBe(false);
    if (isIntentType(intent, 'CRAFT')) expectTypeOf(intent).toEqualTypeOf<IntentOf<'CRAFT'>>();
  });
});

describe('events', () => {
  it('lets each player see public events and only their own private ones', () => {
    const inventory = { capacity: 0, slots: [] };
    const events: SimEvent[] = [
      { type: 'PLAYER_JOINED', tick: 1, playerId: 'a', entityId: 1 },
      { type: 'INVENTORY_CHANGED', tick: 1, audience: 'a', entityId: 1, reason: 'SYNC', inventory },
      { type: 'INVENTORY_CHANGED', tick: 1, audience: 'b', entityId: 2, reason: 'SYNC', inventory },
    ];
    expect(eventsFor(events, 'a').map((e) => e.audience)).toEqual([undefined, 'a']);
    expect(eventsFor(events, 'c')).toEqual([events[0]]);
  });
});

describe('snapshots', () => {
  it('wraps a world snapshot as a full snapshot message', () => {
    const world: WorldSnapshot = {
      tick: 5,
      timeMs: 250,
      phase: 'DAY',
      entities: { 1: { kind: 'PLAYER', transform: { x: 0, y: 0, z: 0, yaw: 0 } } },
    };
    const msg: SnapshotMessage = fullSnapshotMessage(world, 9);
    expect(msg).toEqual({
      type: 'SNAPSHOT',
      tick: 5,
      timeMs: 250,
      phase: 'DAY',
      baseTick: null,
      ack: 9,
      entities: world.entities,
      removed: [],
    });
  });
});
