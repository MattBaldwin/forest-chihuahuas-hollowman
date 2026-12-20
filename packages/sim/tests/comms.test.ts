import { MAX_CHAT_LENGTH, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { Comms, createComms, type CommsResult, type PingTypeRule } from '../src/comms/comms';
import { DEFAULT_COMMS } from '../src/comms/config';
import { TokenBucket } from '../src/comms/token-bucket';

const TYPES: PingTypeRule[] = [
  { id: 'ping-type.danger', lifetimeMs: 20_000, maxRange: 100 },
  { id: 'ping-type.go-here', lifetimeMs: 10_000, maxRange: 50, default: true },
];
const at = (nowMs: number, tick = 1) => ({ nowMs, tick });
const origin = { entityId: 7, x: 10, y: 2, z: -5 };

function events(result: CommsResult): SimEvent[] {
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result.events;
}

describe('TokenBucket', () => {
  it('allows a burst, then one per refill period', () => {
    const b = new TokenBucket(2, 1000);
    expect([b.take(0), b.take(0), b.take(0)]).toEqual([true, true, false]);
    expect(b.take(500)).toBe(false);
    expect(b.take(1000)).toBe(true);
    expect(b.take(1000)).toBe(false);
    expect([b.take(10_000), b.take(10_000), b.take(10_000)]).toEqual([true, true, false]);
  });

  it('never mints tokens when the clock goes backwards', () => {
    const b = new TokenBucket(1, 1000);
    expect(b.take(5000)).toBe(true);
    expect(b.take(0)).toBe(false);
    expect(b.take(999)).toBe(false);
    expect(b.take(1000)).toBe(true);
  });
});

describe('Comms chat', () => {
  it('broadcasts sanitized text with the sender', () => {
    const comms = new Comms(TYPES);
    const [e] = events(comms.chat('p1', 'Ana\u202E', '  hello\u0000  there ', at(0, 42)));
    expect(e).toEqual({
      type: 'CHAT_MESSAGE',
      tick: 42,
      messageId: 1,
      playerId: 'p1',
      displayName: 'Ana',
      text: 'hello there',
    });
  });

  it('refuses empty and non-string messages', () => {
    const comms = new Comms(TYPES);
    for (const text of ['', '   ', '\u200b\u202e', 5, null, { text: 'x' }]) {
      expect(comms.chat('p1', 'A', text, at(0))).toEqual({ ok: false, reason: 'EMPTY_MESSAGE' });
    }
  });

  it('cuts long messages to the limit', () => {
    const comms = new Comms(TYPES);
    const [e] = events(comms.chat('p1', 'A', 'x'.repeat(MAX_CHAT_LENGTH * 3), at(0)));
    expect(e?.type === 'CHAT_MESSAGE' && e.text.length).toBe(MAX_CHAT_LENGTH);
  });

  it('rate limits each player separately', () => {
    const comms = new Comms(TYPES, { chatBurst: 2, chatRefillSeconds: 2 });
    expect(comms.chat('p1', 'A', 'one', at(0)).ok).toBe(true);
    expect(comms.chat('p1', 'A', 'two', at(10)).ok).toBe(true);
    expect(comms.chat('p1', 'A', 'three', at(20))).toEqual({ ok: false, reason: 'RATE_LIMITED' });
    expect(comms.chat('p2', 'B', 'mine', at(20)).ok).toBe(true);
    expect(comms.chat('p1', 'A', 'three', at(2010)).ok).toBe(true);
  });

  it('refuses the same text twice in a row inside the window', () => {
    const comms = new Comms(TYPES);
    const windowMs = DEFAULT_COMMS.duplicateWindowSeconds * 1000;
    expect(comms.chat('p1', 'A', 'run', at(0)).ok).toBe(true);
    expect(comms.chat('p1', 'A', ' run ', at(100))).toEqual({
      ok: false,
      reason: 'DUPLICATE_MESSAGE',
    });
    expect(comms.chat('p2', 'B', 'run', at(100)).ok).toBe(true);
    expect(comms.chat('p1', 'A', 'run', at(windowMs)).ok).toBe(true);
  });

  it('numbers messages in order', () => {
    const comms = new Comms(TYPES);
    const ids = ['a', 'b', 'c'].map((t, i) => {
      const [e] = events(comms.chat(`p${i}`, 'X', t, at(0)));
      return e?.type === 'CHAT_MESSAGE' ? e.messageId : -1;
    });
    expect(ids).toEqual([1, 2, 3]);
  });
});

describe('Comms pings', () => {
  const ping = (x = 20, y = 2, z = -5, pingType?: unknown) => ({ x, y, z, pingType });

  it('places a ping of the requested type, rounded to centimetres', () => {
    const comms = new Comms(TYPES);
    const [e] = events(comms.ping('p1', origin, ping(20.123456, 2, -5, 'ping-type.danger'), at(0)));
    expect(e).toEqual({
      type: 'PING_PLACED',
      tick: 1,
      ping: {
        pingId: 1,
        playerId: 'p1',
        entityId: 7,
        pingType: 'ping-type.danger',
        x: 20.12,
        y: 2,
        z: -5,
        remainingMs: 20_000,
      },
    });
  });

  it('uses the default type when none is given', () => {
    const comms = new Comms(TYPES);
    const [e] = events(comms.ping('p1', origin, { x: 10, y: 2, z: 0 }, at(0)));
    expect(e?.type === 'PING_PLACED' && e.ping.pingType).toBe('ping-type.go-here');
  });

  it('refuses pings before the game starts', () => {
    const comms = new Comms(TYPES);
    expect(comms.ping('p1', null, ping(), at(0))).toEqual({ ok: false, reason: 'NOT_IN_GAME' });
  });

  it('refuses unknown types, including prototype keys', () => {
    const comms = new Comms(TYPES);
    for (const t of ['ping-type.nope', '__proto__', 'constructor', 3, null]) {
      expect(comms.ping('p1', origin, ping(20, 2, -5, t), at(0))).toEqual({
        ok: false,
        reason: 'UNKNOWN_PING_TYPE',
      });
    }
  });

  it('refuses positions that are not finite numbers', () => {
    const comms = new Comms(TYPES);
    for (const bad of [
      { x: NaN, y: 0, z: 0 },
      { x: 0, y: Infinity, z: 0 },
      { x: '1', y: 0, z: 0 },
      { x: 0, y: 0 },
      null,
      'ping',
    ]) {
      expect(comms.ping('p1', origin, bad, at(0))).toEqual({
        ok: false,
        reason: 'INVALID_POSITION',
      });
    }
  });

  it("refuses points beyond the type's range or too far above or below", () => {
    const comms = new Comms(TYPES);
    // go-here reaches 50 m; danger reaches 100 m.
    expect(comms.ping('p1', origin, ping(10, 2, 46), at(0)).ok).toBe(false);
    expect(comms.ping('p1', origin, ping(10, 2, 44), at(0)).ok).toBe(true);
    expect(comms.ping('p1', origin, ping(10, 2, 90, 'ping-type.danger'), at(0)).ok).toBe(true);
    const rise = DEFAULT_COMMS.maxPingRise;
    expect(comms.ping('p2', origin, ping(10, 2 + rise + 1, -5), at(0))).toEqual({
      ok: false,
      reason: 'OUT_OF_RANGE',
    });
  });

  it('rate limits pings, and a refused ping spends nothing', () => {
    const comms = new Comms(TYPES, { pingBurst: 2, pingRefillSeconds: 1 });
    expect(comms.ping('p1', origin, ping(999), at(0)).ok).toBe(false); // out of range: free
    expect(comms.ping('p1', origin, ping(), at(0)).ok).toBe(true);
    expect(comms.ping('p1', origin, ping(), at(0)).ok).toBe(true);
    expect(comms.ping('p1', origin, ping(), at(0))).toEqual({ ok: false, reason: 'RATE_LIMITED' });
    expect(comms.ping('p1', origin, ping(), at(1000)).ok).toBe(true);
  });

  it("replaces a player's oldest ping past the per-player cap", () => {
    const comms = new Comms(TYPES, { maxPingsPerPlayer: 2, pingBurst: 10 });
    events(comms.ping('p1', origin, ping(), at(0)));
    events(comms.ping('p2', origin, ping(), at(0)));
    events(comms.ping('p1', origin, ping(), at(1)));
    const third = events(comms.ping('p1', origin, ping(), at(2)));
    expect(third.map((e) => e.type)).toEqual(['PING_REMOVED', 'PING_PLACED']);
    expect(third[0]).toMatchObject({ pingId: 1, reason: 'REPLACED' });
    expect(comms.livePings(3).map((p) => p.pingId)).toEqual([2, 3, 4]);
  });

  it('expires pings after their lifetime', () => {
    const comms = new Comms(TYPES);
    events(comms.ping('p1', origin, ping(20, 2, -5, 'ping-type.danger'), at(0)));
    events(comms.ping('p1', origin, ping(), at(5000)));
    expect(comms.livePings(9_999).map((p) => p.remainingMs)).toEqual([10_001, 5_001]);
    expect(comms.livePings(15_000).map((p) => p.pingType)).toEqual(['ping-type.danger']);
    expect(comms.livePings(20_000)).toEqual([]);
  });

  it('syncs live pings with the time they have left', () => {
    const comms = new Comms(TYPES);
    events(comms.ping('p1', origin, ping(), at(0)));
    expect(comms.sync(at(4000, 80))).toEqual({
      type: 'PING_SYNC',
      tick: 80,
      pings: [expect.objectContaining({ pingId: 1, remainingMs: 6000 })],
    });
    expect(comms.sync(at(10_000))).toMatchObject({ pings: [] });
  });

  it("removes a leaving player's pings", () => {
    const comms = new Comms(TYPES);
    events(comms.ping('p1', origin, ping(), at(0)));
    events(comms.ping('p2', origin, ping(), at(0)));
    expect(comms.removePlayer('p1', at(1))).toEqual([
      { type: 'PING_REMOVED', tick: 1, pingId: 1, reason: 'PLAYER_LEFT' },
    ]);
    expect(comms.livePings(2).map((p) => p.playerId)).toEqual(['p2']);
  });
});

describe('createComms', () => {
  it("reads the game's ping types from content", () => {
    const comms = createComms();
    const [e] = events(comms.ping('p1', origin, { x: 15, y: 2, z: -5 }, at(0)));
    expect(e?.type === 'PING_PLACED' && e.ping.pingType).toBe('ping-type.go-here');
    for (const t of ['ping-type.danger', 'ping-type.loot']) {
      expect(comms.ping(`p-${t}`, origin, { x: 15, y: 2, z: -5, pingType: t }, at(0)).ok).toBe(
        true,
      );
    }
  });
});
