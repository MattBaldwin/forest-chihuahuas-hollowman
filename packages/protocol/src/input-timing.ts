import type { EntityId } from './snapshot';

declare module './messages' {
  interface SimEventPayloads {
    /**
     * This many of the player's commands have waited their turn for a whole second without a break
     * (#460): a hitch left them there, and everything the player does arrives as many ticks late.
     * Their client lets as many ticks go by (`InputPace`); the authority itself changes nothing.
     * Private: `audience` is the player.
     */
    INPUTS_WAITING: { entityId: EntityId; ticks: number };
  }
}
