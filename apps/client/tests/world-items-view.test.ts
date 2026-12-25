import type { EntityId, EntityState } from '@fch/protocol';
import { SERVER_TICK_HZ } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import type { FloraMaterials } from '../src/scenes/flora/materials';
import {
  ROT_WARNING_SECONDS,
  createWorldItemsView,
  rotBlinkVisible,
} from '../src/scenes/gathering/world-items-view';

const MATERIALS = { bark: { map: null, normalMap: null } } as unknown as FloraMaterials;

/** How much of `seconds` (sampled every 10 ms from `from`) a drop with `left` seconds is shown. */
function shownFraction(left: number, from = 0, seconds = 6): number {
  let shown = 0;
  const n = seconds * 100;
  for (let i = 0; i < n; i++) if (rotBlinkVisible(left, from + i / 100)) shown++;
  return shown / n;
}

/** Times the drop appears again after being hidden, in `seconds`. */
function blinks(left: number, seconds = 6): number {
  let count = 0;
  let was = true;
  for (let i = 0; i < seconds * 100; i++) {
    const now = rotBlinkVisible(left, i / 100);
    if (now && !was) count++;
    was = now;
  }
  return count;
}

describe('a drop about to rot away (#37)', () => {
  it('stays shown until its last 20 seconds, then blinks, faster near the end', () => {
    expect(ROT_WARNING_SECONDS).toBe(20);
    expect(shownFraction(ROT_WARNING_SECONDS + 0.5)).toBe(1);
    expect(shownFraction(300)).toBe(1);
    const early = blinks(19);
    const late = blinks(1);
    expect(early).toBeGreaterThan(2);
    expect(late).toBeGreaterThan(early * 2);
    // Mostly shown, so it can still be found and picked up.
    for (const left of [19, 10, 1, 0]) {
      expect(shownFraction(left)).toBeGreaterThan(0.6);
      expect(shownFraction(left)).toBeLessThan(0.8);
    }
  });

  it('blinks the drawn drops that rot, and leaves the ones that never do alone', () => {
    const entities = new Map<EntityId, EntityState>([
      [
        1,
        {
          kind: 'ITEM',
          transform: { x: 0, y: 0, z: 0, yaw: 0 },
          item: { itemId: 'item.stone', count: 1, rotsAtTick: 1000 },
        },
      ],
      [
        2,
        {
          kind: 'ITEM',
          transform: { x: 1, y: 0, z: 0, yaw: 0 },
          item: { itemId: 'item.relic', count: 1 },
        },
      ],
    ]);
    const mirror = {
      tick: 1000 - 5 * SERVER_TICK_HZ, // 5 s before the stone rots
      get: (id: EntityId) => entities.get(id),
      ids: () => entities.keys(),
    };
    const view = createWorldItemsView({ mirror }, MATERIALS);
    const stone = view.root.getObjectByName('world-item:1')!;
    const relic = view.root.getObjectByName('world-item:2')!;
    const seen = { stone: new Set<boolean>(), relic: new Set<boolean>() };
    for (let i = 0; i < 300; i++) {
      view.update(i / 100);
      seen.stone.add(stone.visible);
      seen.relic.add(relic.visible);
    }
    expect([...seen.stone].sort()).toEqual([false, true]);
    expect([...seen.relic]).toEqual([true]);
    // Long before it rots: always shown.
    mirror.tick = 0;
    view.update(0.95);
    expect(stone.visible).toBe(true);
    view.dispose();
  });
});
