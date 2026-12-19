import { loadGameContent, type ContentRegistry } from '@fch/content';

let content: ContentRegistry | null = null;

/** The game's content (presets, gore policy, ...), validated once on first use. */
export function gameContent(): ContentRegistry {
  content ??= loadGameContent();
  return content;
}
