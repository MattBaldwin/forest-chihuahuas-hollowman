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
  // In a generated world the stash stands where its camp prop does (`camp-prop.stash`, #280),
  // which a test holds equal to these: they are for worlds without camp props (test arenas).
  x: -2.6,
  z: 2.4,
  radius: 0.5,
  openSeconds: 0.25,
};
