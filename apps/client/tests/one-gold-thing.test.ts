import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { attackHot } from '../src/ui/touch/TouchControls';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const touch = read('../src/ui/touch/TouchControls.module.css');
const hud = read('../src/ui/screens/GameHud.module.css');
/** A rule's body by one of its selectors, alone or in a list (`a,\nb {`). */
const block = (css: string, selector: string) => {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(^|[,}]\\s*)${esc}(\\s*,[^{]*)?\\s*\\{`, 'm').exec(css);
  expect(m, selector).not.toBeNull();
  const at = m!.index + m![0].length;
  return css.slice(at, css.indexOf('}', at));
};
/** Classes, attributes and pseudo-classes in a selector: its weight against another class rule. */
const weight = (selector: string) =>
  (selector.match(/\.[\w-]+|\[[^\]]+\]|:global\(\.[\w-]+\)/g) ?? []).length;

describe('one gold thing at a time (#397 review C)', () => {
  it('ATTACK is gold with the diamond, but not while REVIVE is lit or held', () => {
    expect(attackHot(true, false)).toBe(true);
    expect(attackHot(true, true)).toBe(false);
    expect(attackHot(false, false)).toBe(false);
  });

  it('a ready Use the guide does not ask for (PICK UP during "Equip") has no gold', () => {
    for (const part of ['', '::before', ' .caption']) {
      const css = block(touch, `.button[data-guide='calm'][data-ready='true']${part}`);
      expect(css).not.toMatch(/--color-flame|255 196 92|255 214 140|255 204 102/);
    }
  });

  it('on touch, the pack the guide asks for carries the gold, outranking the touch buttons rule', () => {
    const guided = ".topRight[data-touch='true'] .buttons .packButton[data-guide='guided']";
    expect(block(hud, guided)).toMatch(/2\.5px solid rgb\(255 196 92\)/);
    const plain = ".topRight[data-touch='true'] .buttons :global(.btn)";
    block(hud, plain);
    expect(weight(guided)).toBeGreaterThan(weight(plain));
  });
});
