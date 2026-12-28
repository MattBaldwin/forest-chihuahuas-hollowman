import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ContainerType, ItemType, ResourceNodeType, resolveText } from '@fch/content';
import { MAX_DISPLAY_NAME_LENGTH } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { FIRE_NAME } from '../src/scenes/gathering/fire-prompt';

/**
 * #393 (the supervisor): the name beside Use is kept off the player, tested end to end with the
 * longest name a prompt can carry. That name lives in `tests/e2e/support/longest-name.ts` (the e2e
 * package can't load content); this test keeps it equal to the content's.
 */
function promptNames(): string[] {
  const content = gameContent();
  const names = [FIRE_NAME, 'Camp stash'];
  for (const d of content.all(ItemType)) {
    const name = resolveText(d.name);
    names.push(d.stackSize > 1 ? `${name}\u00a0×${d.stackSize}` : name);
  }
  for (const d of content.all(ResourceNodeType)) names.push(resolveText(d.name));
  for (const d of content.all(ContainerType)) names.push(resolveText(d.name));
  return names;
}

function e2eConstant(name: string): string {
  const file = readFileSync(
    resolve(__dirname, '../../../tests/e2e/support/longest-name.ts'),
    'utf8',
  );
  const m = new RegExp(`export const ${name} = '([^']*)'`).exec(file);
  if (!m) throw new Error(`${name} not found`);
  return m[1]!.replace(/\\u00a0/g, '\u00a0');
}

describe('the longest prompt name (#393)', () => {
  it("the e2e check uses the content's longest name", () => {
    const longest = promptNames().reduce((a, b) => (b.length > a.length ? b : a));
    expect(e2eConstant('LONGEST_CONTENT_NAME')).toBe(longest);
  });

  it('and a teammate name as long as a display name may be', () => {
    expect(e2eConstant('LONGEST_PLAYER_NAME')).toHaveLength(MAX_DISPLAY_NAME_LENGTH);
  });
});
