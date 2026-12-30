import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * #397 blind review of 2ec8df25, must 6: the disc sat about 6 px (at 3x) right of its stem, and
 * the edge arrow's shaft a few px left of its disc. The disc's box was 38 px plus its 2 px border
 * on each side (no border-box), so its middle lay 2 px right of and below the marker's point,
 * where the stem and the arrow are centred. And shaft and point each cast their own shadow, which
 * showed as a seam where they meet.
 */
const css = readFileSync(
  fileURLToPath(new URL('../src/comms/ping-markers.module.css', import.meta.url)),
  'utf8',
);

/** The declarations of the first rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const at = css.indexOf(`\n${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
}

const px = (body: string, prop: string): number =>
  Number(new RegExp(`\\n\\s*${prop}: (-?[\\d.]+)px`).exec(body)?.[1]);

describe('the disc is centred on its marker point (#397 blind review, must 6)', () => {
  it('the disc counts its border inside its size, and is offset by half of it', () => {
    const badge = rule('.badge');
    expect(badge).toMatch(/box-sizing: border-box/);
    expect(px(badge, 'left')).toBe(-px(badge, 'width') / 2);
    expect(px(badge, 'top')).toBe(-px(badge, 'height') / 2);
  });
  it('the stem and the arrow are centred on the same point', () => {
    const stem = rule('.stem');
    expect(px(stem, 'left')).toBe(-px(stem, 'width') / 2);
    const arrow = rule('.arrow');
    expect(px(arrow, 'left')).toBe(-px(arrow, 'width') / 2);
    expect(px(arrow, 'top')).toBe(-px(arrow, 'height') / 2);
  });
  it("the guide's edge arrow casts one shadow, not one per part", () => {
    const guide = ".marker[data-edge='true'][data-ping-type='status.guide'] .arrow";
    expect(rule(guide)).toMatch(/filter: drop-shadow/);
    expect(rule(`${guide}::before`)).toMatch(/filter: none/);
    expect(rule(`${guide}::after`)).not.toMatch(/filter:/);
  });
});
