/**
 * Which music state plays (#75), from game state the client already has: the phase, where the
 * listener is relative to the camp fire's light, how close the nearest enemy is, and when the
 * local player last fought. Presentation only: it decides nothing about the game.
 */
import type { MusicState } from '@fch/content';
import type { EntityId, Phase, SimEvent } from '@fch/protocol';

/** Seconds after the last blow that the combat music keeps going. */
export const COMBAT_LINGER_SECONDS = 6;
/** An enemy this close (metres) makes the music tense, even in daylight. */
export const TENSION_ENEMY_METRES = 30;

export interface MusicInput {
  phase: Phase;
  /** The listener stands inside the camp fire's light. */
  inFireLight: boolean;
  /** Metres to the nearest enemy, or Infinity. */
  nearestEnemy: number;
  /** Seconds since the local player was last in a fight, or Infinity. */
  sinceCombat: number;
}

/** The state the game is in, before holds. */
export function musicStateFor(input: MusicInput): MusicState {
  if (input.sinceCombat < COMBAT_LINGER_SECONDS) return 'COMBAT';
  const dark = input.phase !== 'DAY';
  if (input.inFireLight && dark && input.nearestEnemy >= TENSION_ENEMY_METRES) {
    return 'SAFE_AT_FIRE';
  }
  if (input.nearestEnemy < TENSION_ENEMY_METRES) return 'TENSION';
  // Out in the dark (in the light, SAFE_AT_FIRE has already been chosen above).
  if (input.phase === 'NIGHT' || input.phase === 'DUSK') return 'TENSION';
  return 'CALM';
}

/** Combat always cuts in at once; any other change waits out the current state's hold. */
export class MusicDirector {
  state: MusicState | null = null;
  private held = 0;
  private readonly holdSeconds: (state: MusicState) => number;

  constructor(holdSeconds: (state: MusicState) => number) {
    this.holdSeconds = holdSeconds;
  }

  /** Advance by `dt` seconds toward `wanted`; returns the state to play. */
  update(wanted: MusicState, dt: number): MusicState {
    this.held += dt;
    if (this.state === null) {
      this.state = wanted;
      this.held = 0;
    } else if (wanted !== this.state) {
      if (wanted === 'COMBAT' || this.held >= this.holdSeconds(this.state)) {
        this.state = wanted;
        this.held = 0;
      }
    }
    return this.state;
  }
}

/**
 * Whether `event` is the local player fighting: hitting, being hit, parrying, evading or being
 * staggered. Public combat events only (#39); a swing at the air is not a fight.
 */
export function isLocalCombat(event: SimEvent, local: EntityId | null): boolean {
  if (local === null) return false;
  switch (event.type) {
    case 'ENTITY_DAMAGED':
    case 'ATTACK_PARRIED':
    case 'ATTACK_EVADED':
    case 'ENTITY_STAGGERED':
      return event.entityId === local || event.sourceId === local;
    case 'ENTITY_DEFEATED':
      return event.entityId === local || event.sourceId === local;
    default:
      return false;
  }
}
