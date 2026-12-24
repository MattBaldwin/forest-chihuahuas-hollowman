/** Tunable camp stash numbers (#38; agent's choice, balance may change them). */
export interface StashConfig {
  /** Slots in the shared camp stash. */
  readonly slots: number;
  /** Where it stands, on the ground of the camp clearing (metres from the fire). */
  readonly x: number;
  readonly z: number;
  /** How big it is, for reach (metres from its centre to its edge). */
  readonly radius: number;
  /** Seconds of channel to open it. */
  readonly openSeconds: number;
}

export const DEFAULT_STASH: StashConfig = {
  slots: 30,
  // Beside the fire, clear of the 2 m spawn ring and of the lantern at (1.5, −1.5).
  x: -2.6,
  z: 2.4,
  radius: 0.5,
  openSeconds: 0.25,
};
