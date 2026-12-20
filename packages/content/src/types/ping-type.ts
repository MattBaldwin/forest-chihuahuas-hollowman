import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { HexColor } from '../schema/appearance';
import { LocalizableText } from '../schema/primitives';

/**
 * The marker glyphs a client can draw. A ping type picks one; adding a ping type needs no code,
 * adding a new glyph does (the client draws it).
 */
export const PING_ICONS = ['WARNING', 'LOOT', 'WAYPOINT'] as const;
export type PingIcon = (typeof PING_ICONS)[number];

/** Longest a ping may last, seconds (a sanity bound for typos, not a design limit). */
export const MAX_PING_LIFETIME_SECONDS = 120;
/** Farthest a ping may reach from its player, metres (a sanity bound). */
export const MAX_PING_RANGE_METERS = 400;

type PingTypeFields = { id: string; order: number; default?: boolean | undefined };

/** Exactly one default type (a `PING` intent without a type), and no two types in one place. */
export function checkPingTypes(defs: readonly PingTypeFields[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  const defaults = defs.filter((d) => d.default === true);
  if (defaults.length !== 1) {
    out.push({ message: `Need exactly one default ping type, found ${defaults.length}` });
  }
  const seen = new Map<number, string>();
  for (const d of defs) {
    const other = seen.get(d.order);
    if (other !== undefined) {
      out.push({ id: d.id, path: ['order'], message: `Same order as ${other}` });
    }
    seen.set(d.order, d.id);
  }
  return out;
}

/**
 * A kind of world marker a player can place for everyone in the game (#87): danger, loot, go
 * here. The server's comms rules read `lifetimeSeconds` and `maxRangeMeters`; clients read the
 * rest to draw it and to list it in the ping picker (in `order`; the first nine get the number
 * keys 1–9).
 */
const PingTypeType = defineContentType(
  'ping-type',
  z.object({
    /** Shown in the picker and under the marker. */
    name: LocalizableText,
    icon: z.enum(PING_ICONS),
    /** The marker's colour. Kept readable against night fog (light, not dark). */
    color: HexColor,
    /** How long the marker stays before it expires. */
    lifetimeSeconds: z.number().positive().max(MAX_PING_LIFETIME_SECONDS),
    /** How far from the player (horizontally) the marker may be placed. */
    maxRangeMeters: z.number().positive().max(MAX_PING_RANGE_METERS),
    /** Position in the picker (and its number key), lowest first. */
    order: z.number().int().min(0),
    /** The type a `PING` intent without a type places. Exactly one type is the default. */
    default: z.boolean().optional(),
  }),
  { check: checkPingTypes },
);
export default PingTypeType;
export type PingTypeDef = ContentOf<typeof PingTypeType>;

/** Ping types in picker order. */
export function pingTypesInOrder<T extends { order: number }>(defs: readonly T[]): T[] {
  return [...defs].sort((a, b) => a.order - b.order);
}
