# ADR 0075: Vitals HUD and the exhaustion event

- Status: accepted
- Issue: #337 (part of the playable slice, #308)

## Context

A fight could not be read: the client drew neither health nor stamina, nor where a hit came from.
The authority already sends health (`EntityState.combat`) and stamina (`PlayerState.stamina`) in
every snapshot, and every hit as `ENTITY_DAMAGED`. Whether a player is too tired to act
(`Stamina.exhausted`: run dry, so no sprinting, blocking, attacking or dodging until it refills
past `sprintRestartStamina`) is the sim's own bookkeeping. Only the exact `MOTION` carried it, and
that is sent on a resync request, not regularly, so the HUD could not say "too tired" when it
happened.

## Decision

- **A private sim event, `EXHAUSTION_CHANGED { entityId, exhausted }`** (`@fch/protocol`
  `stamina.ts`, additive; `audience` is the player). A new `exhaustion` system, last in the `LATE`
  stage (after everything that spends or refills stamina), emits it when a player's flag flips.
  It only reads. The client keeps it in `gameStore.exhausted`.
- **The newest hit on the local player** is kept in `gameStore.lastHit`: amount, health after,
  blocked, when, and where the attacker stood as it landed (from the client's entity mirror).
- **A pure view model** (`ui/screens/vitals/vitals-model.ts`) decides how these are drawn: the
  amount a hit took (shown for `LOST_MS`), the low state (at or under `LOW_FRACTION`), stamina
  shown only while it moves or the player is too tired, the card fading out at full health, rested
  and out of a fight, and the hit's bearing on screen relative to the look. No rule lives in the
  client: every number is the authority's.
- **Presentation** is DOM and CSS, with no new shaders (Low allows 40 programs and is at 38). The
  card is first in the top-left column; the game code, the XP bar and the chat feed come under it
  (`--hud-vitals-height`). The hit mark is an arc on a ring round the aim point whose lower half
  bends round the player's drawn box (`ringBelow`), above the head upright and under the feet
  sideways, and leaves a gap rather than cross them. Low health adds a dim rim at the screen's
  edges (the middle stays clear) and a heartbeat synthesised by the audio context on the UI bus,
  so no new asset is needed. Reduced motion holds the rim and the heart still.

## Consequences

- #91 (the full HUD: party, Dread, the Mark, Pack Bond) builds on the same card and view model.
- #310's cue on the buttons can read `gameStore.exhausted` too, instead of guessing.
- After a reconnect the client starts with `exhausted: false`; a player who reconnects while
  exhausted is told when it next changes (at most a few seconds).
