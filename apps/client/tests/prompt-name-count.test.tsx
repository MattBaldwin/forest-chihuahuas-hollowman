import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PromptName } from '../src/ui/screens/InteractPrompt';

/**
 * #397 (the supervisor): a phone tag read "Marshmallow ×" over "2". The touch tag breaks a word
 * anywhere to fit its narrow box, so a name with a count was broken inside "×2". The count and the
 * word before it are one piece that never breaks, and the tag widens to that piece.
 */
const whole = (name: string): string[] =>
  [...renderToStaticMarkup(<PromptName name={name} />).matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map(
    (m) => m[1]!,
  );

describe('a name with a count on a phone tag (#397)', () => {
  it('keeps the count with the word before it, in one piece', () => {
    expect(whole('Marshmallow\u00a0×2')).toEqual(['Marshmallow\u00a0×2']);
    expect(whole('Flashlight Battery\u00a0×5')).toEqual(['Battery\u00a0×5']);
  });

  it('leaves a name without a count as it is', () => {
    expect(whole('Cooler')).toEqual([]);
    expect(renderToStaticMarkup(<PromptName name="Camp fire" />)).toBe('Camp fire');
  });

  it('the piece never breaks, and the touch tag grows to hold it', () => {
    const css = readFileSync(
      resolve(__dirname, '../src/ui/screens/InteractPrompt.module.css'),
      'utf8',
    );
    expect(css).toMatch(/\.whole\s*\{[^}]*white-space:\s*nowrap/);
    expect(css).toMatch(/\.prompt\[data-touch='true'\]\s*\{[^}]*min-width:\s*min-content/);
  });
});
