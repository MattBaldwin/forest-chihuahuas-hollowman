import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import PingTypeType, { checkPingTypes, pingTypesInOrder } from '../src/types/ping-type';

describe('ping types', () => {
  it('ships danger, loot and go here, with go here the default', () => {
    const all = pingTypesInOrder(loadGameContent().all(PingTypeType));
    expect(checkPingTypes(all)).toEqual([]);
    expect(all.map((p) => p.id)).toEqual([
      'ping-type.danger',
      'ping-type.loot',
      'ping-type.go-here',
    ]);
    expect(all.filter((p) => p.default).map((p) => p.id)).toEqual(['ping-type.go-here']);
    for (const p of all) {
      expect(p.lifetimeSeconds).toBeGreaterThan(0);
      expect(p.maxRangeMeters).toBeGreaterThan(0);
    }
  });

  it('needs exactly one default and distinct picker positions', () => {
    const a = { id: 'ping-type.a', order: 0, default: true };
    const b = { id: 'ping-type.b', order: 1 };
    expect(checkPingTypes([a, b])).toEqual([]);
    expect(checkPingTypes([{ ...a, default: false }, b])).toEqual([
      { message: 'Need exactly one default ping type, found 0' },
    ]);
    expect(checkPingTypes([a, { ...b, default: true }])[0]?.message).toMatch(/found 2/);
    expect(checkPingTypes([a, { ...b, order: 0 }])).toEqual([
      { id: 'ping-type.b', path: ['order'], message: 'Same order as ping-type.a' },
    ]);
  });

  it('rejects bad fields', () => {
    const ok = {
      id: 'ping-type.x',
      name: 'X',
      icon: 'WARNING',
      color: '#ffffff',
      lifetimeSeconds: 10,
      maxRangeMeters: 50,
      order: 5,
    };
    expect(PingTypeType.schema.safeParse(ok).success).toBe(true);
    for (const bad of [
      { icon: 'SKULL' },
      { color: 'red' },
      { lifetimeSeconds: 0 },
      { lifetimeSeconds: 1000 },
      { maxRangeMeters: -1 },
      { order: 1.5 },
    ]) {
      expect(PingTypeType.schema.safeParse({ ...ok, ...bad }).success).toBe(false);
    }
  });
});
