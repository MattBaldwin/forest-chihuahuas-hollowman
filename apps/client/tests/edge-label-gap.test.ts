import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EDGE_LABEL_OFFSET } from '../src/comms/ping-markers';

/*
 * #397 blind review, rule 6: an edge marker's label touched its disc (23 px from the disc's
 * centre, the disc 19 px across half, its outline and arrow round it). The edge label stands
 * EDGE_LABEL_OFFSET off, at least 8 px clear of the disc, and the stylesheet draws it there.
 */
const css = readFileSync(
  fileURLToPath(new URL('../src/comms/ping-markers.module.css', import.meta.url)),
  'utf8',
);

describe("an edge marker's label stands clear of its disc (#397 blind review, rule 6)", () => {
  it('at least 8 px past the disc (19 px from its centre)', () => {
    expect(EDGE_LABEL_OFFSET - 19).toBeGreaterThanOrEqual(8);
  });
  it('the stylesheet draws it where the layout counts it, below and above', () => {
    const below = /\.marker\[data-edge='true'\] \.label \{[^}]*top: (\d+)px/.exec(css)?.[1];
    const above =
      /\.marker\[data-edge='true'\]\[data-label-up='true'\] \.label \{[^}]*bottom: (\d+)px/.exec(
        css,
      )?.[1];
    expect(Number(below)).toBe(EDGE_LABEL_OFFSET);
    expect(Number(above)).toBe(EDGE_LABEL_OFFSET);
  });
});
