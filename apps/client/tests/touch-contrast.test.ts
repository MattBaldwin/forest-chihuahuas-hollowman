import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * #296 round 3: over a white sky the touch buttons went pale grey with weak labels. The disc now
 * has an opacity floor, so at its lightest (the gradient's lighter stop, at the floor, over pure
 * white) every label still measures at least 4.5:1. Read from the stylesheet itself, so a change
 * to either colour or the floor is checked.
 */

const css = readFileSync(
  fileURLToPath(new URL('../src/ui/touch/TouchControls.module.css', import.meta.url)),
  'utf8',
);
const tokens = readFileSync(
  fileURLToPath(new URL('../src/ui/tokens.css', import.meta.url)),
  'utf8',
);

type Rgba = [number, number, number, number];

function rgb(text: string): Rgba {
  const m = text.match(/rgb\((\d+)\s+(\d+)\s+(\d+)(?:\s*\/\s*([\d.]+)%)?\)/);
  if (!m) throw new Error(`no colour in ${text}`);
  return [+m[1]!, +m[2]!, +m[3]!, m[4] === undefined ? 1 : +m[4] / 100];
}

function hex(name: string): Rgba {
  const m = tokens.match(new RegExp(`--${name}:\\s*#([0-9a-f]{6})`, 'i'));
  if (!m) throw new Error(`no token ${name}`);
  const v = parseInt(m[1]!, 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255, 1];
}

/** The rule body for `selector` (the first match). */
function rule(selector: string): string {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no rule ${selector}`);
  return css.slice(at, css.indexOf('}', at));
}

/** The lighter (first) stop of the rule's radial-gradient background. */
function discStop(selector: string): Rgba {
  const bg = rule(selector).match(/radial-gradient\([^,]+,\s*(rgb\([^)]*\))/);
  return rgb(bg![1]!);
}

const floor = Number(css.match(/--touch-disc-floor:\s*([\d.]+)/)![1]);

function over(c: Rgba, alpha: number, under: [number, number, number]): [number, number, number] {
  const a = c[3] * alpha;
  return [0, 1, 2].map((i) => c[i]! * a + under[i]! * (1 - a)) as [number, number, number];
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

const contrast = (a: [number, number, number], b: [number, number, number]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

const WHITE: [number, number, number] = [255, 255, 255];

describe('touch labels over a white sky (#296 round 3)', () => {
  it('has a disc floor that keeps the panels\u2019 dark tone', () => {
    expect(floor).toBeGreaterThanOrEqual(0.85);
    expect(rule('.button::before')).toContain('max(var(--touch-disc-floor), var(--touch-opacity))');
  });

  it('every label measures at least 4.5:1 on its disc at its lightest', () => {
    const disc = over(discStop('.button::before'), floor, WHITE);
    const ink = hex('color-ink');
    expect(contrast([ink[0], ink[1], ink[2]], disc)).toBeGreaterThanOrEqual(4.5);
    // Use, ready: amber caption on its amber disc.
    const amberDisc = over(discStop(".button[data-ready='true']::before"), floor, WHITE);
    const amber = rgb(
      rule(".button[data-ready='true'] .caption").match(/color:\s*(rgb\([^)]*\))/)![1]!,
    );
    expect(contrast([amber[0], amber[1], amber[2]], amberDisc)).toBeGreaterThanOrEqual(4.5);
    // Not available (#296 round 5 review, one look): the glyph dimmed, the caption in full ink
    // (so it keeps the disc's contrast), never amber.
    const dim = Number(rule(".button[data-quiet='true'] > svg").match(/opacity:\s*([\d.]+)/)![1]);
    expect(dim).toBeLessThan(1);
    expect(rule(".button[data-quiet='true'] .caption")).toContain('var(--color-ink)');
    expect(rule(".button[data-quiet='true']")).toContain('var(--color-ink)');
    expect(contrast([ink[0], ink[1], ink[2]], disc)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('a ready button is at full strength (#296 round 6)', () => {
  it('its icon is not dimmed, even on a quieter secondary button', () => {
    const css = readFileSync(
      fileURLToPath(new URL('../src/ui/touch/TouchControls.module.css', import.meta.url)),
      'utf8',
    );
    const ready = css.indexOf(".button[data-ready='true'] > svg");
    const secondary = css.indexOf(".button[data-secondary='true'] > svg");
    expect(ready).toBeGreaterThan(secondary); // later, same specificity: it wins
    expect(css.slice(ready, css.indexOf('}', ready))).toMatch(/opacity:\s*1;/);
  });

  it('a refused press (too tired) shakes dully, with no bright press ring', () => {
    // #296 round 12 review: the bright ring on a greyed Block read as "it worked".
    const ring = css.indexOf(".button[data-pressed='true']::after {");
    const refused = css.indexOf(".button[data-afford='false'][data-pressed='true']::after {");
    expect(ring).toBeGreaterThan(0);
    // After the press ring, so it wins.
    expect(refused).toBeGreaterThan(ring);
    expect(css.slice(refused).split('}')[0]).toMatch(/opacity:\s*0;/);
    expect(css).toMatch(
      /\.button\[data-afford='false'\]\[data-pressed='true'\] \{[^}]*animation: refused /,
    );
    expect(css).toMatch(/@keyframes refused \{/);
    // Reduced motion: no shake, a brief dim.
    expect(css).toMatch(/prefers-reduced-motion[^@]*\{[^@]*animation: refused-still/);
  });
});
