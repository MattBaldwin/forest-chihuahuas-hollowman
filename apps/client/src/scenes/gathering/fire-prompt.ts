/**
 * What Use offers at the camp fire (#52's control, the playable build #393): feed it from the
 * pack, light it when it is out, or say why it can do neither. Presentation only: the authority
 * decides with `ADD_FUEL` and `RELIGHT_FIRE` and refuses what it won't do. Reads what items do for
 * a fire (`fire.fuelSeconds`, `fire.starter`), never which item it is.
 */
import type { CampfireState, InventoryState } from '@fch/protocol';
import type { PromptTarget } from '../../state/interaction-store';

/** What an item does for a fire, from content (`undefined`: nothing). */
export type FireUse = (itemId: string) => { fuelSeconds?: number; starter?: boolean } | undefined;

/** The fire's name on its tag. */
export const FIRE_NAME = 'Camp fire';

/** Lines for what can't be done (shown when Use is pressed). */
export const FIRE_REFUSALS = {
  FULL: 'The fire can take no more',
  NOTHING_TO_BURN: 'Nothing to burn: bring wood or sticks',
  NOTHING_TO_LIGHT: 'Nothing to light it with',
} as const;

/**
 * The prompt at the fire. Lit, or out with no fuel in it: feed the item that burns longest of
 * those it has room for (one at a time). Like the authority, it counts an item as fitting when at
 * least half of its fuel does; none fitting is FULL. Out with fuel in it: light it with a starter
 * from the pack. A new object each call; callers cache by `fireKey`.
 */
export function firePrompt(
  fire: Pick<CampfireState, 'entityId' | 'lit' | 'fuel' | 'fuelMax'> &
    Partial<Pick<CampfireState, 'burnPerSecond'>>,
  inventory: InventoryState | null,
  fireUse: FireUse,
): PromptTarget {
  const target = { kind: 'CAMPFIRE', id: fire.entityId } as const;
  const name = FIRE_NAME;
  const detail = fireLeft(fire);
  if (!fire.lit && fire.fuel > 0) {
    const starter = slotsOf(inventory).find((id) => fireUse(id)?.starter === true);
    return starter
      ? {
          target,
          verb: 'Light',
          name,
          detail,
          act: { intent: { type: 'RELIGHT_FIRE', itemId: starter } },
        }
      : { target, verb: 'Light', name, detail, act: { refuse: FIRE_REFUSALS.NOTHING_TO_LIGHT } };
  }
  const room = fire.fuelMax - fire.fuel;
  if (room <= 0) return { target, verb: 'Feed', name, detail, act: { refuse: FIRE_REFUSALS.FULL } };
  let best: string | undefined;
  let bestSeconds = 0;
  let anyFuel = false;
  for (const id of slotsOf(inventory)) {
    const s = fireUse(id)?.fuelSeconds ?? 0;
    if (s <= 0) continue;
    anyFuel = true;
    if (room >= s / 2 && s > bestSeconds) {
      best = id;
      bestSeconds = s;
    }
  }
  if (best)
    return {
      target,
      verb: 'Feed',
      name,
      detail,
      act: { intent: { type: 'ADD_FUEL', itemId: best } },
    };
  return {
    target,
    verb: 'Feed',
    name,
    detail,
    act: { refuse: anyFuel ? FIRE_REFUSALS.FULL : FIRE_REFUSALS.NOTHING_TO_BURN },
  };
}

/**
 * How long the fire has, for its tag (the supervisor, #393: "show how much is left"): whole
 * minutes, "going out" in its last one, "out" when it is. In minutes so the tag changes rarely.
 */
export function fireLeft(
  fire: Pick<CampfireState, 'lit' | 'fuel'> & Partial<Pick<CampfireState, 'burnPerSecond'>>,
): string {
  if (!fire.lit) return 'out';
  const seconds = fire.fuel / Math.max(1e-6, fire.burnPerSecond ?? 1);
  if (seconds < 60) return 'going out';
  return `${Math.floor(seconds / 60)} min left`;
}

/** A key that changes whenever the fire's prompt would. */
export function fireKey(p: PromptTarget): string {
  const act = p.act;
  const what = !act
    ? ''
    : 'refuse' in act
      ? act.refuse
      : `${act.intent.type}:${'itemId' in act.intent ? String(act.intent.itemId) : ''}`;
  return `${p.target.id}:${p.verb}:${p.name}:${p.detail ?? ''}:${what}`;
}

function slotsOf(inventory: InventoryState | null): string[] {
  const ids: string[] = [];
  for (const s of inventory?.slots ?? []) if (s && !ids.includes(s.itemId)) ids.push(s.itemId);
  return ids;
}
