/**
 * A game described as a state to start from (#306): the day and phase, the shared stash, and each
 * player's XP, gear, pack, flashlight charge and starting place. `createSim({ start })` builds the
 * game from it through the normal rules: XP is awarded (levelling up and granting perks), items
 * are given and stacked as a pickup would be, gear is equipped through the EQUIP intent, the
 * stash is filled as a deposit would fill it. Test starts build one from a `start-scenario`;
 * single-player saves (#88) can build one from a saved game.
 *
 * Plain data (JSON-safe), so a worker can be handed one and a save can store one. Every field
 * is optional with a new game as its default, and new fields are only ever added.
 */
import {
  ProgressionType,
  StartScenarioType,
  type ContentRegistry,
  type StartScenarioDef,
} from '@fch/content';
import type { Phase } from '@fch/protocol';
import type { ProgressionRules } from '../progression/rules';

/** Units of an item. */
export interface StartItems {
  readonly itemId: string;
  readonly count: number;
}

/** Where a player starts (see `startSpot`). */
export type StartPlaceSpec =
  | { readonly type: 'CAMP' }
  | { readonly type: 'ZONE'; readonly zone: string }
  | { readonly type: 'LANDMARK'; readonly landmark: string };

export interface PlayerStartState {
  /** Total XP, awarded at once (source `START`). */
  readonly xp?: number;
  /** Item ids to wear, each equipped into the first free slot of its kind. */
  readonly equipped?: readonly string[];
  /** What the player carries, given after the gear is on. */
  readonly inventory?: readonly StartItems[];
  /** The flashlight's charge as a fraction of its capacity (default: full). */
  readonly lightCharge?: number;
  readonly place?: StartPlaceSpec;
  /**
   * Chihuahua type ids already in the player's party (#458), at most `MAX_PARTY_SIZE`, each under
   * its type's name and not yet named. Given only to a player whose party is empty, so rejoining
   * never doubles it.
   */
  readonly crew?: readonly string[];
  /**
   * The names `crew` already answer to, by place (#465): a member given one is named, and no
   * naming prompt opens for it. Absent or short: the rest go under their type's name, not yet named.
   */
  readonly crewNames?: readonly string[];
}

export interface GameStartState {
  readonly day?: number;
  readonly phase?: Phase;
  readonly stash?: readonly StartItems[];
  /** By player id: applied when that player joins. Players not listed start as new. */
  readonly players?: Readonly<Record<string, PlayerStartState>>;
}

/** What a scenario's start includes beyond the defaults. */
export interface ScenarioStartOptions {
  /** The scenario's crew (#465): only a game that asks for a crew (`?crew=on`) gets it, for now. */
  readonly crew?: boolean;
}

/**
 * The start a `start-scenario` describes, for the player `playerId` (single player: the local
 * player). `rules` is the progression the sim runs (its level thresholds give the XP of a level).
 */
export function scenarioStartState(
  def: StartScenarioDef,
  playerId: string,
  rules: Pick<ProgressionRules, 'levels'>,
  { crew = false }: ScenarioStartOptions = {},
): GameStartState {
  const xp = def.player.xp ?? rules.levels[def.player.level - 1]?.xp;
  if (xp === undefined) throw new RangeError(`${def.id}: no level ${def.player.level}`);
  const items = (list: StartScenarioDef['inventory']): StartItems[] =>
    list.map((s) => ({ itemId: s.item, count: s.count }));
  return {
    day: def.day,
    phase: def.phase,
    stash: items(def.stash),
    players: {
      [playerId]: {
        xp,
        equipped: [...def.equipped],
        inventory: items(def.inventory),
        lightCharge: def.flashlightCharge,
        place: def.start,
        ...(crew && def.crew.length > 0
          ? {
              crew: def.crew.map((m) => m.chihuahua),
              crewNames: def.crew.map((m) => m.name),
            }
          : {}),
      },
    },
  };
}

/**
 * The start for scenario `scenarioId` in `content` (with that content's progression), for
 * `playerId`; null for an id that names no scenario (a launch URL can carry anything).
 */
export function startStateForScenario(
  content: ContentRegistry,
  scenarioId: string,
  playerId: string,
  options: ScenarioStartOptions = {},
): GameStartState | null {
  const def = content.get(StartScenarioType, scenarioId);
  const progression = content.all(ProgressionType)[0];
  return def && progression ? scenarioStartState(def, playerId, progression, options) : null;
}
