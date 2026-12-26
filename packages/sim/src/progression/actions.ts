import type { Rarity, StatModifier } from '@fch/content';
import type { ProgressionState, SimEvent, XpSource } from '@fch/protocol';
import type { Components } from '../components';
import type { EventBus } from '../events';
import {
  campUpgradeXp,
  killMultiplier,
  killXp,
  levelForXp,
  perksForLevel,
  poiXp,
  progressionFor,
  recruitmentXp,
  type ProgressionRules,
} from './rules';

/**
 * Whether an entity stands in light. The light model (#32) answers it; until then nothing is lit,
 * so every kill at NIGHT counts as outside the light.
 */
export type LightQuery = (eid: number) => boolean;

export const NO_LIGHT: LightQuery = () => false;

export interface ProgressionDeps {
  readonly c: Components;
  readonly events: EventBus;
  readonly tick: () => number;
  readonly rules: ProgressionRules;
  readonly isInLight: LightQuery;
  /** A player's Mark multiplier for night kills outside firelight (#51); 1 if absent. */
  readonly markMultiplier?: (eid: number) => number;
  /** Called after a player's level changed, so their stats pick up the new perks. */
  readonly levelChanged: (eid: number) => void;
}

/** The authority's player XP and levels (#43). Only players progress. */
export interface ProgressionActions {
  /** Start a player at level 1 with no XP (no event: they are new). */
  init(eid: number): void;
  /** A copy of the player's progression, or undefined if the entity does not progress. */
  get(eid: number): ProgressionState | undefined;
  /** The perks the player's level grants: a modifier source for their stats. */
  perks(eid: number): readonly StatModifier[];
  /**
   * Credit `killer` for defeating `victim` this tick, by the victim's tier, times the night bonus
   * when it is NIGHT and the killer is outside the light. Returns the XP awarded (0 if the killer
   * does not progress or the victim has no tier).
   */
  awardKill(killer: number, victim: number, night: boolean): number;
  /**
   * The player reached point of interest `poiKey` (any stable id from worldgen). XP only the
   * first time for each player. Returns the XP awarded.
   */
  discoverPoi(eid: number, poiKey: string): number;
  /** The player recruited a chihuahua of `rarity`. Returns the XP awarded. */
  awardRecruitment(eid: number, rarity: Rarity): number;
  /** The camp reached `tier`: XP for each player in `eids`. Returns the XP each got. */
  awardCampUpgrade(eids: readonly number[], tier: number): number;
  /**
   * The game starts further along (a test start or a loaded save, #306): award `xp` at once, as
   * source `START`, so the level and its perks follow from the normal rules. Returns the XP.
   */
  awardStart(eid: number, xp: number): number;
  /** The player's whole progression as an `XP_CHANGED` with source `SYNC`, not emitted. */
  sync(eid: number): SimEvent | undefined;
}

export function createProgressionActions(deps: ProgressionDeps): ProgressionActions {
  const { c, events, rules } = deps;
  const { Progression, Player } = c;
  const progresses = (eid: number) => Progression.xp[eid] !== undefined;

  const xpEvent = (
    eid: number,
    source: XpSource,
    gained: number,
    multiplier: number,
    levelsGained: number,
  ): Extract<SimEvent, { type: 'XP_CHANGED' }> => {
    const owner = Player.playerId[eid];
    return {
      type: 'XP_CHANGED',
      tick: deps.tick(),
      ...(owner === undefined ? {} : { audience: owner }),
      entityId: eid,
      source,
      gained,
      multiplier,
      levelsGained,
      progression: progressionFor(rules, Progression.xp[eid] as number),
    };
  };

  /** Add `amount` XP (already multiplied), announce it, and level up if it crossed a threshold. */
  const award = (eid: number, source: XpSource, amount: number, multiplier = 1): number => {
    if (!progresses(eid) || !(amount > 0)) return 0;
    const before = Progression.level[eid] as number;
    const xp = (Progression.xp[eid] as number) + amount;
    const level = levelForXp(rules, xp);
    Progression.xp[eid] = xp;
    Progression.level[eid] = level;
    events.emit(xpEvent(eid, source, amount, multiplier, level - before));
    if (level > before) {
      const playerId = Player.playerId[eid];
      if (playerId !== undefined) {
        events.emit({
          type: 'PLAYER_LEVELED_UP',
          tick: deps.tick(),
          entityId: eid,
          playerId,
          level,
        });
      }
      deps.levelChanged(eid);
    }
    return amount;
  };

  return {
    init(eid) {
      Progression.xp[eid] = 0;
      Progression.level[eid] = 1;
      Progression.discovered[eid] = new Set();
    },
    get(eid) {
      return progresses(eid) ? progressionFor(rules, Progression.xp[eid] as number) : undefined;
    },
    perks(eid) {
      return progresses(eid) ? perksForLevel(rules, Progression.level[eid] as number) : [];
    },
    awardKill(killer, victim, night) {
      const base = killXp(rules, c.CombatProfile.xpTier[victim]);
      if (base === 0 || !progresses(killer)) return 0;
      const dark = night && !deps.isInLight(killer);
      // At night outside firelight, the killer's own Mark pays too (#51).
      const multiplier =
        killMultiplier(rules, { night, inLight: !dark }) *
        (dark ? (deps.markMultiplier?.(killer) ?? 1) : 1);
      return award(killer, 'KILL', Math.round(base * multiplier), multiplier);
    },
    discoverPoi(eid, poiKey) {
      const seen = Progression.discovered[eid];
      if (!seen || seen.has(poiKey)) return 0;
      seen.add(poiKey);
      return award(eid, 'POI_DISCOVERY', poiXp(rules));
    },
    awardRecruitment(eid, rarity) {
      return award(eid, 'RECRUITMENT', recruitmentXp(rules, rarity));
    },
    awardCampUpgrade(eids, tier) {
      const amount = campUpgradeXp(rules, tier);
      for (const eid of [...eids].sort((a, b) => a - b)) award(eid, 'CAMP_UPGRADE', amount);
      return amount;
    },
    awardStart(eid, xp) {
      return award(eid, 'START', xp);
    },
    sync(eid) {
      return progresses(eid) ? xpEvent(eid, 'SYNC', 0, 1, 0) : undefined;
    },
  };
}
