import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { LocalizableText } from '../schema/primitives';
import { ref } from '../schema/refs';

/** A room's id within its building ("kitchen"). */
const RoomId = z.string().regex(/^[a-z][a-z0-9-]*$/);
/** Outside the building, for a doorway. */
export const OUTSIDE = 'outside';

/** A point on the building's floor, metres, in the building's own frame (+z its front). */
const Spot = z.object({ x: z.number().min(-100).max(100), z: z.number().min(-100).max(100) });
/** A point in a room. */
const RoomSpot = Spot.extend({ room: RoomId });

/** What a hiding place is, for its model and its prompt. Extend by appending values. */
export const HIDE_FORMS = ['WARDROBE', 'UNDER_BED', 'CURTAIN'] as const;
export const HideForm = z.enum(HIDE_FORMS);
export type HideForm = z.infer<typeof HideForm>;

/** A room: an axis-aligned box in the building's frame (centre and half sizes), metres. */
const Room = z.object({
  id: RoomId,
  x: z.number().min(-100).max(100),
  z: z.number().min(-100).max(100),
  hx: z.number().positive().max(50),
  hz: z.number().positive().max(50),
});

/** A way between two rooms, or between a room and `outside`, at a point on the floor. */
const Doorway = Spot.extend({ a: z.union([RoomId, z.literal(OUTSIDE)]), b: RoomId });

type BuildingFields = {
  id: string;
  rooms: readonly { id: string; x: number; z: number; hx: number; hz: number }[];
  doorways: readonly { a: string; b: string; x: number; z: number }[];
  hides: readonly { room: string; x: number; z: number }[];
  socket: { room: string; x: number; z: number };
  itemSpots: readonly { room: string; x: number; z: number }[];
  chest: { room: string; x: number; z: number };
};

/** Slack for a point on a room's edge (a doorway), metres. */
const EDGE = 0.6;

/**
 * Rooms are named once; every point lies in the room it names; every room has a hiding place
 * (#485: "in every room at least one"); a doorway leads outside; and every room can be reached.
 */
export function checkBuildings(defs: readonly BuildingFields[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const def of defs) {
    const rooms = new Map<string, BuildingFields['rooms'][number]>();
    def.rooms.forEach((r, i) => {
      if (rooms.has(r.id))
        out.push({ id: def.id, path: ['rooms', i, 'id'], message: 'named twice' });
      rooms.set(r.id, r);
    });
    const inside = (
      room: string,
      p: { x: number; z: number },
      slack: number,
      path: (string | number)[],
    ) => {
      const r = rooms.get(room);
      if (!r) return out.push({ id: def.id, path, message: `no room "${room}"` });
      if (Math.abs(p.x - r.x) > r.hx + slack || Math.abs(p.z - r.z) > r.hz + slack) {
        out.push({ id: def.id, path, message: `not inside room "${room}"` });
      }
      return 0;
    };
    def.hides.forEach((h, i) => inside(h.room, h, 0, ['hides', i]));
    def.itemSpots.forEach((s, i) => inside(s.room, s, 0, ['itemSpots', i]));
    inside(def.socket.room, def.socket, 0, ['socket']);
    inside(def.chest.room, def.chest, 0, ['chest']);
    def.doorways.forEach((d, i) => {
      if (d.a !== OUTSIDE) inside(d.a, d, EDGE, ['doorways', i, 'a']);
      inside(d.b, d, EDGE, ['doorways', i, 'b']);
    });
    for (const [id] of rooms) {
      if (!def.hides.some((h) => h.room === id)) {
        out.push({ id: def.id, path: ['hides'], message: `room "${id}" has no hiding place` });
      }
    }
    if (!def.doorways.some((d) => d.a === OUTSIDE)) {
      out.push({ id: def.id, path: ['doorways'], message: 'no doorway leads outside' });
    }
    // Every room reachable from outside.
    const reached = new Set<string>([OUTSIDE]);
    for (let grew = true; grew;) {
      grew = false;
      for (const d of def.doorways) {
        if (reached.has(d.a) !== reached.has(d.b)) {
          reached.add(d.a);
          reached.add(d.b);
          grew = true;
        }
      }
    }
    for (const [id] of rooms) {
      if (!reached.has(id)) {
        out.push({ id: def.id, path: ['doorways'], message: `room "${id}" cannot be reached` });
      }
    }
  }
  return out;
}

/**
 * A building to explore (#485): rooms, the ways between them, hiding places, one task, a chest,
 * and the enemy that stalks it. Everything is in the building's own frame; the world places it
 * (`x, z, yaw`). Its walls are the world's (the cabin model's colliders, or a test's boxes): the
 * rooms here are what the rules need (who is inside, where the stalker walks, where things lie).
 */
const BuildingType = defineContentType(
  'building',
  z.object({
    name: LocalizableText,
    rooms: z.array(Room).min(1).max(16),
    doorways: z.array(Doorway).min(1).max(32),
    hides: z
      .array(RoomSpot.extend({ form: HideForm, yaw: z.number().min(-7).max(7).default(0) }))
      .min(1)
      .max(32),
    task: ref('building-task'),
    /** Where the task's items are set and its control held. */
    socket: RoomSpot,
    /** Where the task's items may lie (as many as it needs, or more: the roll picks). */
    itemSpots: z.array(RoomSpot).max(32).default([]),
    /** The chest the task unlocks: one roll of `table` a player a day. */
    chest: RoomSpot.extend({
      table: ref('loot-table'),
      /** The odds exactly as the table writes them (no ring or night scaling). */
      fixedOdds: z.boolean().default(true),
      openSeconds: z.number().positive().max(10).default(1.5),
    }),
    /** Who stalks it: an enemy with `stalker` rules. */
    stalker: ref('enemy'),
    /** Outside the door, where the stalker is first heard and where it goes when it leaves. */
    outside: Spot,
    /** Where a player's chihuahuas wait while the player is inside (they would give them away). */
    crewWait: Spot,
  }),
  { check: checkBuildings },
);
export default BuildingType;
export type BuildingDef = ContentOf<typeof BuildingType>;
