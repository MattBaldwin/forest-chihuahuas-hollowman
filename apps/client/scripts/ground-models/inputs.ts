/**
 * What a baked ground model (#352) is made from, as one hash. The bake records each model's hash
 * in `src/items/ground/ground-models.json`; `tests/ground-models.test.ts` recomputes it and fails
 * when they differ, so a changed model, kit, ground recipe or scan can't ship with a stale bake.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from '../../src/assets/manifest.generated.json';

const CLIENT = fileURLToPath(new URL('../..', import.meta.url));
const SRC = join(CLIENT, 'src');

/** Code every baked model depends on: the model contract, the kit, the ground recipe, the bake. */
export function sharedGroundSources(): string[] {
  const kit = readdirSync(join(SRC, 'items/kit'))
    .filter((f) => f.endsWith('.ts'))
    .sort()
    .map((f) => `src/items/kit/${f}`);
  return [
    'src/items/model.ts',
    ...kit,
    'src/scenes/gathering/ground-model.ts',
    'src/items/ground/baked.ts',
    'src/items/ground/bake-page.ts',
    'scripts/ground-models/bake.ts',
  ];
}

export interface GroundInputs {
  /** The model's file, relative to `src/items/models/`. */
  file: string;
  /** Asset refs the model loads. */
  uses: readonly string[];
}

/** A short hash of everything one baked ground model is made from. */
export function groundInputHash(inputs: GroundInputs): string {
  const h = createHash('sha256');
  const add = (label: string, bytes: Uint8Array | string) => {
    h.update(`${label}\0`);
    h.update(typeof bytes === 'string' ? bytes.replace(/\r\n/g, '\n') : bytes);
    h.update('\0');
  };
  for (const f of sharedGroundSources()) add(f, readFileSync(join(CLIENT, f), 'utf8'));
  add(inputs.file, readFileSync(join(SRC, 'items/models', inputs.file), 'utf8'));
  const assets = manifest.assets as Record<string, { url: string }>;
  for (const ref of [...inputs.uses].sort()) {
    const entry = assets[ref];
    if (!entry) throw new Error(`${inputs.file}: "${ref}" is not in the asset manifest`);
    add(ref, readFileSync(join(CLIENT, 'public', entry.url)));
  }
  return h.digest('hex').slice(0, 16);
}
