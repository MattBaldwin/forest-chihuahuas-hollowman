import type { ItemStackState } from '@fch/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  InventoryView,
  type InventoryViewProps,
} from '../src/ui/screens/inventory/InventoryScreen';

/**
 * #362 review: with crafting off the inventory and the camp stash are main's, to the pixel (the
 * round's larger type, quiet status and banded cells had shrunk the stash's pictures to nothing
 * sideways). They draw from main's stylesheet with main's words; the crafting look is only where
 * the game has crafting.
 */
// Tests don't build CSS modules (every class is its own name), so each sheet's classes are named
// for their sheet here: which sheet the screen draws from is then in its markup.
vi.mock('../src/ui/screens/inventory/InventoryScreen.module.css', () => ({
  default: new Proxy({}, { get: (_, key) => `plain-${String(key)}` }),
}));
vi.mock('../src/ui/screens/inventory/InventoryCrafting.module.css', () => ({
  default: new Proxy({}, { get: (_, key) => `crafting-${String(key)}` }),
}));

const stack = (itemId: string, instanceId: number, count = 1): ItemStackState => ({
  instanceId,
  itemId,
  count,
});
const pack = {
  capacity: 4,
  slots: [stack('item.flashlight-battery', 1, 5), stack('item.wood', 2, 3), null, null],
};
const view = (props: Partial<InventoryViewProps>) =>
  renderToStaticMarkup(
    <InventoryView
      inventory={pack}
      equipment={null}
      stats={null}
      mode="SINGLE_PLAYER"
      paused
      lastRefusal={null}
      craftingPanel={() => null}
      {...props}
    />,
  );
const classes = (html: string) =>
  new Set([...html.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1]!.split(/\s+/)));

describe("the inventory with crafting off is main's (#362 review)", () => {
  const stashes: [string, InventoryViewProps['stash']][] = [
    ['the pack', null],
    ['the camp stash', { capacity: 4, slots: [stack('item.wood', 9, 2), null, null, null] }],
  ];
  for (const [name, stash] of stashes) {
    it(`${name}: main's stylesheet and main's words`, () => {
      const html = view({ stash });
      const used = classes(html);
      expect(used.has('plain-backdrop')).toBe(true);
      expect([...used].filter((c) => c.startsWith('crafting-'))).toEqual([]);
      expect(html).not.toContain('data-testid="tab-craft"');
      // Weight and slots in one run, and the stash help as on main.
      expect(html).toMatch(/carried · 2 \/ 4 slots/);
      if (stash) expect(html).toContain('drag between pack and stash');
      // No soft hyphens in names.
      expect(html).not.toContain('\u00ad');
    });
  }

  it('with crafting on, the crafting look', () => {
    const html = view({ knownRecipes: new Set(['recipe.torch']) });
    expect(classes(html).has('crafting-backdrop')).toBe(true);
    expect([...classes(html)].filter((c) => c.startsWith('plain-'))).toEqual([]);
    expect(html).toContain('data-testid="tab-craft"');
  });
});
