import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { askedButton, guideLight } from '../src/ui/guide/guide-asks';

const css = readFileSync(
  new URL('../src/ui/touch/TouchControls.module.css', import.meta.url),
  'utf8',
);
const block = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};

describe('one gold thing (#397 rule 5)', () => {
  it('the control the guide asks for is lit; the others are calm', () => {
    expect(guideLight('USE', 'interact', true)).toBe('GUIDED');
    expect(guideLight('STICK', 'interact', true)).toBe('CALM');
    expect(guideLight('PACK', 'interact', true)).toBe('CALM');
    expect(guideLight('LIGHT', 'flashlight', true)).toBe('GUIDED');
    expect(guideLight(null, 'interact', true)).toBe('PLAIN');
  });
  it('a grey Use is never the lit thing', () => {
    expect(guideLight('USE', 'interact', false)).toBe('CALM');
  });
  it('the stick and the pack are not touch buttons', () => {
    expect(askedButton('STICK')).toBeNull();
    expect(askedButton('PACK')).toBeNull();
  });
  it('Attack is gold only with a foe near', () => {
    expect(css).not.toMatch(/\.button\[data-primary='true'\] \{/);
    expect(block(".button[data-primary='true'][data-hot='true']")).toMatch(/--color-flame/);
  });
  it('Light on is calm: no solid gold fill, a softer rim than the lit thing', () => {
    const on = block(".button[data-on='true']::before");
    expect(on).not.toMatch(/rgb\(255 226 160\)/);
    // #397 review: on is pale warm white, never the guide's gold (the reviewer could not tell
    // LIGHT on from "press LIGHT now").
    expect(on).toMatch(/1\.5px solid rgb\(250 240 215 \/ 80%\)/);
    for (const part of ['', '::before', '::after', ' .caption'])
      expect(block(`.button[data-on='true']${part}`)).not.toMatch(
        /255 196 92|255 204 102|255 214 140|--color-flame|240 200 130/,
      );
    expect(block(".button[data-guide='guided']::before")).toMatch(/2\.5px solid rgb\(255 196 92\)/);
    expect(css).not.toMatch(/\.root\[data-day='true'\] \.button\[data-on='true'\]/);
  });
});
