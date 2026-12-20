import type { Phase } from '@fch/protocol';

/** Tunable light rules (#32, agent's choice; balance pass). */
export interface LightConfig {
  /** The `light` content id every player carries; none if the content lacks it. */
  readonly playerLight: string;
  /** Light from the sky in each phase (0 = none, 1 = full daylight). */
  readonly ambient: Readonly<Record<Phase, number>>;
  /** A point counts as lit (`isInLight`) at this light level or more. */
  readonly litThreshold: number;
  /** Where `isInLight` samples an entity: this far above its origin (about the chest), metres. */
  readonly sampleHeight: number;
  /**
   * How much of a beam's half-angle fades out at its edge (0 = a hard edge, 1 = fades from the
   * centre line).
   */
  readonly coneSoftness: number;
  /**
   * Shortest time between two switches of one light, seconds. Each switch sends every client a
   * roster update (about 460 bytes), so a client spamming the button cannot flood the room.
   */
  readonly switchCooldownSeconds: number;
}

export const DEFAULT_LIGHT: LightConfig = {
  playerLight: 'light.flashlight',
  // Dusk and dawn still light the forest a little; night is black away from a light.
  ambient: { DAY: 1, DUSK: 0.35, NIGHT: 0, DAWN: 0.35 },
  litThreshold: 0.3,
  sampleHeight: 1,
  coneSoftness: 0.25,
  switchCooldownSeconds: 0.3,
};
