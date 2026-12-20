/**
 * What an item icon is rendered from (#194, ADR 0047), as one hash. The atlas records each icon's
 * hash when it is rendered; `tests/item-icons.test.ts` recomputes it and fails when they differ,
 * so a changed model, studio or scan cannot ship with a stale icon.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from '../../src/assets/manifest.generated.json';

const CLIENT = fileURLToPath(new URL('../..', import.meta.url));
const ITEMS = join(CLIENT, 'src/items');

/** Code every icon depends on: the model contract, the kit and the studio. */
export function sharedIconSources(): string[] {
  const kit = readdirSync(join(ITEMS, 'kit'))
    .filter((f) => f.endsWith('.ts'))
    .sort()
    .map((f) => `kit/${f}`);
  return ['model.ts', ...kit, 'icons/studio.ts', 'icons/render-page.ts'];
}

export interface IconInputs {
  /** The model's file, relative to `src/items/models/`. */
  file: string;
  /** Asset refs the model loads. */
  uses: readonly string[];
}

/** A short hash of everything one icon is rendered from. */
export function iconInputHash(inputs: IconInputs): string {
  const h = createHash('sha256');
  const add = (label: string, bytes: Uint8Array | string) => {
    h.update(`${label}\0`);
    h.update(typeof bytes === 'string' ? bytes.replace(/\r\n/g, '\n') : bytes);
    h.update('\0');
  };
  for (const f of sharedIconSources()) add(f, readFileSync(join(ITEMS, f), 'utf8'));
  add(inputs.file, readFileSync(join(ITEMS, 'models', inputs.file), 'utf8'));
  const assets = manifest.assets as Record<string, { url: string }>;
  for (const ref of [...inputs.uses].sort()) {
    const entry = assets[ref];
    if (!entry) throw new Error(`${inputs.file}: "${ref}" is not in the asset manifest`);
    add(ref, readFileSync(join(CLIENT, 'public', entry.url)));
  }
  return h.digest('hex').slice(0, 16);
}
