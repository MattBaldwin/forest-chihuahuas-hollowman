import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { LocalizableText } from '../schema/primitives';
import { ref } from '../schema/refs';

/**
 * The shape the renderer builds for a container. Extend by appending values (and a model in the
 * client).
 */
export const CONTAINER_FORMS = ['CRATE', 'BACKPACK', 'COOLER'] as const;
export const ContainerForm = z.enum(CONTAINER_FORMS);
export type ContainerForm = z.infer<typeof ContainerForm>;

type ContainerFields = { id: string; parts: readonly string[] };

/** A point-of-interest part can hold at most one kind of container. */
export function checkContainers(defs: readonly ContainerFields[]): RuleViolation[] {
  const owner = new Map<string, string>();
  const out: RuleViolation[] = [];
  for (const def of defs) {
    def.parts.forEach((part, i) => {
      const other = owner.get(part);
      if (other) {
        out.push({ id: def.id, path: ['parts', i], message: `${part} is already ${other}` });
      } else owner.set(part, def.id);
    });
  }
  return out;
}

/**
 * Something lootable that worldgen leaves at points of interest: a crate, a dropped backpack, a
 * cooler. It stands where one of its `parts` is placed, and is searched once per world: its
 * `table` is rolled (as many times as the part's `lootRolls`, at least once) for the ring it is
 * in, and the finds spill out beside it to be picked up.
 */
const ContainerType = defineContentType(
  'container',
  z.object({
    name: LocalizableText,
    /** The prompt's verb ("Search"). */
    verb: LocalizableText.default('Search'),
    form: ContainerForm,
    table: ref('loot-table'),
    /** The point-of-interest parts that are this container. */
    parts: z.array(ref('poi-part')).min(1),
    /** Seconds the search takes. */
    searchSeconds: z.number().positive().max(10).default(1.2),
  }),
  { check: checkContainers },
);
export default ContainerType;
export type ContainerDef = ContentOf<typeof ContainerType>;
