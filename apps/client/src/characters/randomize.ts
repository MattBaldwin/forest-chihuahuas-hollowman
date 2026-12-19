import { writeField, type AppearanceField } from '@fch/content';
import type { Appearance } from '@fch/protocol';
import type { Rng } from '@fch/shared';

/** A random 6-digit hex colour, for colour fields without swatches. */
function randomHex(rng: Rng): string {
  return `#${rng.int(0, 0xffffff).toString(16).padStart(6, '0')}`;
}

/**
 * A random look: every field drawn independently from what the builder offers (choices, the
 * range in steps, the colour swatches). Deterministic for a given RNG state.
 */
export function randomAppearance(
  fields: readonly AppearanceField[],
  rng: Rng,
  base: Appearance,
): Appearance {
  let look = base;
  for (const field of fields) {
    let value: unknown;
    switch (field.kind) {
      case 'choice':
        value = rng.pick(field.options).value;
        break;
      case 'range': {
        const steps = Math.round((field.max - field.min) / field.step);
        value = field.min + rng.int(0, steps) * field.step;
        value = Math.round((value as number) * 1000) / 1000;
        break;
      }
      case 'color':
        value = field.swatches.length > 0 ? rng.pick(field.swatches) : randomHex(rng);
        break;
    }
    look = writeField(look, field.path, value);
  }
  return look;
}
