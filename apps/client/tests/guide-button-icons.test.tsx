import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { withButtonIcons } from '../src/ui/guide/GuideLine';

/*
 * #397 (the supervisor): the Inventory button has no word, only a backpack, so the guide line
 * shows that backpack where it says "Inventory", read aloud as "Inventory".
 */
describe('the guide names buttons by their icons (#397)', () => {
  it('draws "Inventory" as the backpack, keeping the rest of the words', () => {
    const html = renderToStaticMarkup(
      <span>{withButtonIcons('Make a torch: Inventory, then Crafting, then Make')}</span>,
    );
    expect(html).toMatch(/^<span>Make a torch: <span[^>]*role="img"[^>]*aria-label="Inventory"/);
    expect(html).toContain('<svg');
    expect(html).toContain(', then Crafting, then Make</span>');
    expect(html.replace(/<[^>]+>/g, '')).not.toContain('Inventory');
  });

  it('leaves words without it as they are', () => {
    expect(withButtonIcons('Gather sticks')).toBe('Gather sticks');
  });
});
