import { DEFAULT_STAT_RULES, type StatRules } from './stats';

/** Tunable equipment numbers (agent's choice; balance may change them). */
export interface EquipmentConfig {
  /**
   * How each stat combines, and its value with nothing equipped. When not overridden, the
   * `STAMINA_MAX` base follows the movement config's `staminaMax`.
   */
  readonly statRules: StatRules;
}

export const DEFAULT_EQUIPMENT: EquipmentConfig = {
  statRules: DEFAULT_STAT_RULES,
};
