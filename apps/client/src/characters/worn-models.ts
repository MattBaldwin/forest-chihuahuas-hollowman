import { VISIBLE_EQUIPMENT_SLOTS, type VisibleEquipment } from '@fch/protocol';
import { type ContentRegistry, ItemType } from '@fch/content';

/** What a body wears, as opposed to what its hands hold (`HeldItem`). */
const WORN_SLOTS = VISIBLE_EQUIPMENT_SLOTS.filter(
  (slot) => slot !== 'MAIN_HAND' && slot !== 'OFF_HAND',
);

/** The models of all that an entity wears (#155), by the names its items' content gives them. */
export function wornModels(
  content: Pick<ContentRegistry, 'get'>,
  equipment: VisibleEquipment | undefined,
): string[] {
  if (!equipment) return [];
  return WORN_SLOTS.flatMap((slot) => {
    const id = equipment[slot];
    return (id && content.get(ItemType, id)?.asset) || [];
  });
}
