/** Tunable inventory numbers (agent's choice; balance may change them). */
export interface InventoryConfig {
  /** Slots in each player's personal inventory. */
  readonly playerSlots: number;
}

export const DEFAULT_INVENTORY: InventoryConfig = {
  playerSlots: 20,
};
