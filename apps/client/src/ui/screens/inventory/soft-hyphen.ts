/**
 * Where a long word in an item's name may break across a cell's two lines (#362): a soft hyphen
 * at the consonant-to-consonant boundary nearest its middle ("Marsh­mallow", "Flash­light"), so
 * a narrow cell breaks it at a seam rather than one letter from its end. Display only; words
 * shorter than `min` and words with no such boundary are left whole.
 */
const SOFT_HYPHEN = '\u00ad';
const consonant = (c: string | undefined) => !!c && /[b-df-hj-np-tv-z]/i.test(c);

export function softHyphenate(name: string, min = 10): string {
  return name.replace(/[A-Za-z]+/g, (word) => {
    if (word.length < min) return word;
    let best = -1;
    // Keep at least three letters on each side.
    for (let i = 3; i <= word.length - 3; i++) {
      if (!consonant(word[i - 1]) || !consonant(word[i])) continue;
      if (best < 0 || Math.abs(i - word.length / 2) < Math.abs(best - word.length / 2)) best = i;
    }
    return best < 0 ? word : `${word.slice(0, best)}${SOFT_HYPHEN}${word.slice(best)}`;
  });
}
