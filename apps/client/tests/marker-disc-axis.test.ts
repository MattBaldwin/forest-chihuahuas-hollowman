import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ARROW_HALF, ARROW_LEN, ARROW_SHAFT } from '../src/comms/marker-form';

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
  it('every edge arrow casts one shadow, not one per part (one construction, #397)', () => {
    expect(rule('.arrow')).toMatch(/filter: drop-shadow/);
    expect(rule('.arrow::before')).not.toMatch(/filter:/);
    expect(rule(".marker[data-edge='true'] .arrow::after")).not.toMatch(/filter:/);
  });
  it('one arrow head for every disc: its base on the rim, as the side form keeps it on screen', () => {
    const head = rule('.arrow::before');
    expect(px(head, 'border-left')).toBe(ARROW_LEN);
    expect(px(head, 'border-top')).toBe(ARROW_HALF);
    expect(px(rule('.arrow'), 'width')).toBe(2 * (19 + ARROW_LEN));
    expect(px(rule(".marker[data-layout='ring'] .arrow"), 'width')).toBe(2 * (22 + ARROW_LEN));
  });
  it('the head is longer than wide, so it points along its shaft at any turn (#397 blind review of 8bf8fb88, must 2)', () => {
    // An equal-sided head turned a third of a turn looks unturned (Bea's, down-left, read as right).
    expect(ARROW_LEN).toBeGreaterThanOrEqual(1.25 * 2 * ARROW_HALF);
    // The shaft meets the head's base a shaft out from the rim (every edge arrow, #397 follow-up 3).
    const shafted = rule(".marker[data-edge='true'] .arrow::after");
    expect(px(shafted, 'right')).toBe(ARROW_LEN);
    expect(px(rule(".marker[data-edge='true'] .arrow"), 'width')).toBe(
      2 * (19 + ARROW_SHAFT + ARROW_LEN),
    );
  });
});

describe('one spelling of a name (#397 review)', () => {
  it('a marker shows a name as written: never capitals by style', () => {
    const css = readFileSync(
      new URL('../src/comms/ping-markers.module.css', import.meta.url),
      'utf8',
    );
    expect(css).not.toMatch(/text-transform:\s*uppercase/);
  });
});

describe('#397 blind review of 6b8eaa8b, point 7: the crew arrow is shafted like the gold one', () => {
  it('every edge arrow, the guide too, gets a shaft from the rim, and the layout knows its length (follow-up 3)', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(
      new URL('../src/comms/ping-markers.module.css', import.meta.url),
      'utf8',
    );
    expect(css).toMatch(/\.marker\[data-edge='true'\] \.arrow::after \{[^}]*width: 10px/);
    // No guide-only arrow any more: it ran its shaft through an empty disc (the supervisor).
    expect(css).not.toMatch(/status\.guide'\][^{]*\.arrow/);
    const ts = readFileSync(new URL('../src/comms/ping-markers.ts', import.meta.url), 'utf8');
    expect(ts).toMatch(/len: \(ARROW_LEN \+ ARROW_SHAFT\) \* scale/);
  });
});

describe('#397 follow-up 3: the guide edge disc is never empty', () => {
  it('on the edge a marker with an edge glyph shows it in place of its pin', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(
      new URL('../src/comms/ping-markers.module.css', import.meta.url),
      'utf8',
    );
    expect(css).toMatch(
      /\.marker\[data-edge='true'\]\[data-edge-glyph='true'\] \.glyph \{\s*display: none;/,
    );
    expect(css).toMatch(
      /\.marker\[data-edge='true'\]\[data-edge-glyph='true'\] \.edgeGlyph \{\s*display: grid;/,
    );
    // And nothing hides a glyph on the edge any more (the old guide disc was left empty).
    expect(css).not.toMatch(/\.glyph \{\s*visibility: hidden/);
  });
});
