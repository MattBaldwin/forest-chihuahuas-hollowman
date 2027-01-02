import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { withButtonIcons } from '../src/ui/guide/GuideLine';
import { CARVED_INK } from '../src/ui/icons/carved-icons';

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

  it("the backpack's box is its ink, so no empty room stands either side of it (#397 follow-up 5)", () => {
    const html = renderToStaticMarkup(<span>{withButtonIcons('hand: Inventory, tap')}</span>);
    const ink = CARVED_INK.pack;
    const box = /viewBox="([^"]+)"/.exec(html)![1]!.split(' ').map(Number);
    const width = Number(/<svg[^>]*width="([^"]+)"/.exec(html)![1]);
    expect(box[0]).toBeCloseTo(ink.left, 5);
    expect(box[2]).toBeCloseTo(ink.right - ink.left, 5);
    // Drawn at the same scale as before (17 px to 23 units), only narrower.
    expect(width).toBeCloseTo((17 * (ink.right - ink.left)) / 23, 1);
    expect(width).toBeLessThan(17);
  });
});
