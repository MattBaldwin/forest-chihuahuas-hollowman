import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/events';

describe('EventBus', () => {
  it('delivers to subscribers by type and queues for drain', () => {
    const bus = new EventBus();
    const onDamage = vi.fn();
    const off = bus.on('ENTITY_DAMAGED', onDamage);
    bus.emit({ type: 'ENTITY_DAMAGED', tick: 1, entityId: 2, sourceId: null, amount: 5 });
    bus.emit({ type: 'PLAYER_LEFT', tick: 1, playerId: 'p', entityId: 3 });
    expect(onDamage).toHaveBeenCalledTimes(1);
    expect(bus.peek()).toHaveLength(2);
    expect(bus.drain().map((e) => e.type)).toEqual(['ENTITY_DAMAGED', 'PLAYER_LEFT']);
    expect(bus.drain()).toEqual([]);
    off();
    bus.emit({ type: 'ENTITY_DAMAGED', tick: 2, entityId: 2, sourceId: 1, amount: 1 });
    expect(onDamage).toHaveBeenCalledTimes(1);
  });
});
