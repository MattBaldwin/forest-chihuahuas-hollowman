import { z } from 'zod';
import { CONTENT_ID_PATTERN, contentTypeOf, type ContentId } from './primitives';

/**
 * The set of known IDs while a registry runs cross-reference validation.
 * Parsing is synchronous, so a module-level slot is safe: it is set only for
 * the duration of `ContentRegistry.validate()`. When it is unset (structural
 * parsing during `register()`), references are format-checked only.
 */
let knownIds: ReadonlyMap<string, string> | null = null;

export function withKnownIds<T>(ids: ReadonlyMap<string, string>, fn: () => T): T {
  const previous = knownIds;
  knownIds = ids;
  try {
    return fn();
  } finally {
    knownIds = previous;
  }
}

/**
 * A reference to another definition of content type `type`, by ID.
 * Use it in schemas for every cross-reference (recipe → item, zone → loot table).
 * The registry reports dangling references with the full path to the field.
 */
export function ref<const T extends string>(type: T) {
  return z
    .string()
    .superRefine((id, ctx) => {
      if (!CONTENT_ID_PATTERN.test(id)) {
        ctx.addIssue({ code: 'custom', message: `"${id}" is not a valid content ID` });
        return;
      }
      if (contentTypeOf(id) !== type) {
        ctx.addIssue({ code: 'custom', message: `"${id}" must reference a "${type}"` });
        return;
      }
      if (knownIds && !knownIds.has(id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Dangling reference: no ${type} with ID "${id}"`,
          params: { kind: 'DANGLING_REFERENCE' },
        });
      }
    })
    .transform((id) => id as ContentId);
}
