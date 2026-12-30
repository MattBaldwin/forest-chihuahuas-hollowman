import { MAX_PARTY_SIZE, NAME_MAX_LENGTH, PHASES, PLAYER_EQUIPMENT_SLOTS } from '@fch/protocol';
import { z } from 'zod';
import {
  defineContentType,
  type ContentOf,
  type ContentRegistry,
  type RuleViolation,
} from '../registry';
import { LocalizableText } from '../schema/primitives';
import { ref } from '../schema/refs';
import ItemType, { isPlayerEquipSlot } from './item';
import ProgressionType from './progression';

/**
 * Where the player starts: at camp (as a new game does), or on a footpath in a zone ring or by a
 * landmark. The sim picks the exact spot in the generated world, always dry ground on a trail
 * (trails run from camp out through every ring, so the spot can be walked to and from).
 */
export const StartPlace = z.discriminatedUnion('type', [
  z.object({ type: z.literal('CAMP') }),
  z.object({ type: z.literal('ZONE'), zone: ref('zone') }),
  /** On the trail nearest the landmark. A world the landmark wasn't placed in starts at camp. */
  z.object({ type: z.literal('LANDMARK'), landmark: ref('landmark') }),
]);
export type StartPlace = z.infer<typeof StartPlace>;

/** Units of one item. The sim stacks them by the item's stack size, as any pickup does. */
export const StartStack = z.object({
  item: ref('item'),
  count: z.number().int().min(1).max(999),
});
export type StartStack = z.infer<typeof StartStack>;

/**
 * A described point in a single-player playthrough to start a test game from (#306): from
 * scratch, midway or in the endgame. The sim builds the game from it through the normal rules:
 * XP levels the player up and grants perks, items stack and equip as a pickup and a tap on
 * EQUIP would. Every field is optional with today's new game as its default, so a system that
 * lands later (party, camp tier, Mark, discoveries) adds its own optional field and the existing
 * scenarios keep their meaning (see `docs/process/start-scenarios.md`).
 */
/**
 * A test start (#306): a game further along, built by the sim from this description through the
 * normal rules (`createSim({ start })`). Every field defaults to a new game. Issues that add a
 * system add an optional field here and fill it in the scenarios: docs/process/start-scenarios.md.
 */
const StartScenarioType = defineContentType(
  'start-scenario',
  z.object({
    name: LocalizableText,
    /** One line for the menu: what this start lets the tester try. */
    description: LocalizableText,
    /** Menu order, lowest first. */
    order: z.number().int().default(0),
    /** The day the game starts on (1-based) and the phase it starts in. */
    day: z.number().int().min(1).max(99).default(1),
    phase: z.enum(PHASES).default('DAY'),
    start: StartPlace.default({ type: 'CAMP' }),
    player: z
      .object({
        /** The player's level. */
        level: z.number().int().min(1).default(1),
        /** Total XP; defaults to the least XP for `level`. Must be within `level`'s range. */
        xp: z.number().int().min(0).optional(),
      })
      .default({ level: 1 }),
    /** Gear the player wears, one item per slot (two trinkets). */
    equipped: z.array(ref('item')).max(PLAYER_EQUIPMENT_SLOTS.length).default([]),
    /** What the player carries. */
    inventory: z.array(StartStack).default([]),
    /** What the shared camp stash holds. */
    stash: z.array(StartStack).default([]),
    /** The flashlight's charge, as a fraction of its capacity. */
    flashlightCharge: z.number().min(0).max(1).default(1),
    /**
     * The player's crew (#465), each with the name it already answers to (no naming prompt). Given
     * only to a game that asks for a crew (`?crew=on`) until the crew in the world is reviewed.
     */
    crew: z
      .array(
        z.object({
          chihuahua: ref('chihuahua'),
          name: z.string().min(1).max(NAME_MAX_LENGTH),
        }),
      )
      .max(MAX_PARTY_SIZE)
      .default([]),
  }),
  { check: checkStartScenarios },
);
export default StartScenarioType;
export type StartScenarioDef = ContentOf<typeof StartScenarioType>;

/** How many player slots take each kind of gear (`TRINKET_1`, `TRINKET_2` → two trinkets). */
function slotsPerKind(): Map<string, number> {
  const out = new Map<string, number>();
  for (const slot of PLAYER_EQUIPMENT_SLOTS) {
    const kind = slot.replace(/_\d+$/, '');
    out.set(kind, (out.get(kind) ?? 0) + 1);
  }
  return out;
}

/** The fields the rule reads (a `StartScenarioDef` satisfies this). */
interface ScenarioFields {
  readonly id: string;
  readonly description: LocalizableText;
  readonly player: { readonly level: number; readonly xp?: number | undefined };
  readonly equipped: readonly string[];
  readonly crew?: readonly { readonly name: string }[];
}

/**
 * What one scenario can't get wrong at run time: its level and XP agree with the progression
 * curve, every equipped item is player gear, and the gear fits the slots (one per slot, two
 * trinkets, nothing in the off hand beside a two-handed weapon), and no two of its crew share a
 * name (a party never does).
 */
export function checkStartScenarios(
  defs: readonly ScenarioFields[],
  content: ContentRegistry,
): RuleViolation[] {
  const out: RuleViolation[] = [];
  const curve = content.all(ProgressionType)[0]?.levels ?? [{ xp: 0 }];
  const kinds = slotsPerKind();
  for (const def of defs) {
    const description = typeof def.description === 'string' ? def.description : '';
    if (description.includes('\n')) {
      out.push({ id: def.id, path: ['description'], message: 'the description is one line' });
    }
    const { level, xp } = def.player;
    const floor = curve[level - 1]?.xp;
    if (floor === undefined) {
      out.push({
        id: def.id,
        path: ['player', 'level'],
        message: `level ${level} is past the progression's last level (${curve.length})`,
      });
    } else if (xp !== undefined) {
      const next = curve[level]?.xp;
      if (xp < floor || (next !== undefined && xp >= next)) {
        out.push({
          id: def.id,
          path: ['player', 'xp'],
          message: `${xp} XP is not level ${level} (${floor}${next === undefined ? '+' : `–${next - 1}`} XP)`,
        });
      }
    }
    const used = new Map<string, number>();
    let twoHanded = false;
    def.equipped.forEach((itemId, i) => {
      const item = content.get(ItemType, itemId);
      if (!item) return; // a dangling reference is reported by the schema
      const slot = item.equipSlot;
      if (slot === undefined || !isPlayerEquipSlot(slot) || item.usableBy === 'CHIHUAHUA') {
        out.push({ id: def.id, path: ['equipped', i], message: `${itemId} is not player gear` });
        return;
      }
      const n = (used.get(slot) ?? 0) + 1;
      used.set(slot, n);
      if (n > (kinds.get(slot) ?? 0)) {
        out.push({ id: def.id, path: ['equipped', i], message: `too many ${slot} items` });
      }
      if (item.twoHanded) twoHanded = true;
    });
    if (twoHanded && used.has('OFF_HAND')) {
      out.push({
        id: def.id,
        path: ['equipped'],
        message: 'a two-handed weapon leaves no hand for an OFF_HAND item',
      });
    }
    const names = new Set<string>();
    (def.crew ?? []).forEach((m, i) => {
      const name = m.name.toLocaleLowerCase('en');
      if (names.has(name)) {
        out.push({
          id: def.id,
          path: ['crew', i, 'name'],
          message: `two of the crew are ${m.name}`,
        });
      }
      names.add(name);
    });
  }
  return out;
}
