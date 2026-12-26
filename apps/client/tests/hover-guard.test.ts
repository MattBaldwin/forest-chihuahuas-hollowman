import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * #296 rounds 6 and 7: a phone keeps :hover on whatever lies where the last tap landed, so a hover
 * look lit a control that had just slid into that place (Settings under Single player; the
 * "Reduced" segment under the menu's Settings button). Every :hover rule in the UI's stylesheets
 * sits inside `@media (hover: hover)`, where there is a real pointer.
 */

const UI = fileURLToPath(new URL('../src/ui', import.meta.url));

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return cssFiles(p);
    return p.endsWith('.css') ? [p] : [];
  });
}

/** The selectors with :hover that are not inside an `@media (hover: hover)` block. */
function unguarded(css: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: string[] = [];
  const stack: boolean[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '{') {
      const prelude = text.slice(start, i).trim();
      const guarded = stack.includes(true) || /^@media[^{]*\(hover:\s*hover\)/.test(prelude);
      if (prelude.includes(':hover') && !prelude.startsWith('@') && !stack.includes(true))
        out.push(prelude);
      stack.push(guarded && prelude.startsWith('@'));
      start = i + 1;
    } else if (c === '}') {
      stack.pop();
      start = i + 1;
    } else if (c === ';') {
      start = i + 1;
    }
  }
  return out;
}

describe('hover looks only where there is a real pointer (#296 round 7)', () => {
  it('the checker sees an unguarded rule and passes a guarded one', () => {
    expect(unguarded('.a:hover { color: red; }')).toEqual(['.a:hover']);
    expect(unguarded('@media (hover: hover) { .a:hover { color: red; } }')).toEqual([]);
  });

  it.each(cssFiles(UI).map((f) => [f.slice(UI.length + 1), f]))('%s', (_name, file) => {
    expect(unguarded(readFileSync(file, 'utf8'))).toEqual([]);
  });
});
