# ADR 0035: The day/night phase clock — a sim system on sim time, session presets as content, phase timing by event

- Status: accepted
- Date: 2026-12-20
- Issue: #29
- Related: ADR 0001 (ECS), ADR 0021 (light pool), ADR 0027 (network diet, wire format)

## Context

The core loop is `DAY → DUSK → NIGHT → DAWN → DAY` (bible → Game structure), with phase lengths
set by the session length (Short, Standard, Long) and a longer single-player pace. Until now the
sim hard-coded `phase: 'DAY'`, the client's atmosphere (#27) rendered night regardless, and the HUD
printed `DAY` over a night sky. The phase is a game rule: it must be the server's, deterministic,
data-driven and tested, and the client must only display it. The network bench sits at about
31.8 of its 32 kbps budget, so a per-tick countdown is not affordable.

## Decision

1. **Pace is content.** A new content type, `session-preset`, holds seconds per phase and the
   planned number of days. A collection rule requires exactly one `MULTIPLAYER` preset per
   `SessionLength` and exactly one `SINGLE_PLAYER` preset (with no session length).
   `sessionPresetFor(presets, mode, length)` picks one. Values (agent's choice, tunable in the
   balance pass, all before the final assault):

   | Preset        | Day    | Dusk    | Night   | Dawn | Days | Total   |
   | ------------- | ------ | ------- | ------- | ---- | ---- | ------- |
   | Short         | 5 min  | 1.5 min | 3 min   | 30 s | 6    | 60 min  |
   | Standard      | 7 min  | 2 min   | 4 min   | 30 s | 8    | 108 min |
   | Long          | 9 min  | 2.5 min | 5 min   | 30 s | 10   | 170 min |
   | Single player | 10 min | 2.5 min | 4.5 min | 45 s | 30   | ~8.9 h  |

2. **A pure state machine on sim time.** `PhaseClock` (`packages/sim/src/phase/clock.ts`) holds
   `{ phase, day, startedAtMs, endsAtMs, days }`. It reads only the sim time it is given
   (`tick × TICK_MS`), never a wall clock or RNG, so it is identical for every seed and on every
   machine. A phase ends on the first tick at or after its end time, and the next phase starts at
   the old end time (not at the tick that noticed), so phase lengths never drift. The day counter
   increments when Dawn ends (Night N belongs to day N, which matches the lobby's late-join rule).
   The clock keeps counting past `days`; the final assault decides what happens then.
3. **One new system, first in the tick.** `phase-clock` (stage `INPUT`, order −100) advances the
   clock and emits `PHASE_CHANGED` for each phase that began, so every later system in the same
   tick sees the phase that tick belongs to. It is added to the system list, not inserted between
   existing ones, and it is not one of the `MOVEMENT_SYSTEMS` (prediction does not need it).
   `SimContext` gains `clock` (additive) so later systems (night spawns, Mark convergence, the
   campfire) read the phase without a second clock.
4. **The session length is set at game start.** The sim is created while the lobby is still
   open, so `Sim.setSessionLength(length)` re-paces the clock. It is allowed only before the first
   tick (it throws afterwards). The server calls it when `START_GAME` succeeds. Single player
   ignores the length and always uses its own preset. `SimOptions.sessionLength` sets it at
   creation (default `STANDARD`).
5. **Timing travels by event, not per tick.** The snapshot already carries `phase` as one varint
   per frame (unchanged). The time left is derived on the client from `endsAtMs` and the snapshot's
   tick, so no bytes are added per tick:
   - `PHASE_CHANGED` gains `startedAtMs`, `endsAtMs` and `days` (additive fields).
   - A new `PHASE_SYNC` event carries the whole clock. It is not emitted on the bus: adapters send
     `sim.phaseSync()` on WELCOME (join, reconnect, reload), and the server broadcasts it once at
     game start, since players joined in the lobby before the pace was set.
6. **The server feeds the lobby.** After each tick the room passes `{ day, phase }` to
   `Lobby.setProgress`, so late join closes after Night 2 as the bible requires.
7. **The client only displays it.** The game store keeps `phaseClock` from those events. The HUD
   shows "Night 3" and "2:41 until dawn" (art direction → HUD), and shows the phase name alone
   until the clock and the snapshot agree. The game scene calls `atmosphere.setPhase()` with the
   snapshot's phase: immediately on load, eased over 8 s on change.
8. **A DAY look** (agent's choice, art direction: overcast late-autumn daylight, never bright or
   cheerful). `SKY_PHASES` is now every phase. A `daylight` weight (0 at night, 1 by day) lifts the
   sky dome to a flat grey-blue cloud deck and hides the moon and stars, turns the key light from
   8000 K moonlight to 6800 K cloud-filtered daylight at 2.4× and the sky term to grey over leaf
   litter at 7×, makes the fog 5× brighter but no thinner, pulls its hue halfway to neutral grey,
   and washes out 75% of the fire's amber in it. Dusk, night and dawn are unchanged from #27's
   sign-off. `Atmosphere.ambience` gives each phase's share of the ambience, eased exactly as the
   sky is, for the audio system (#75) to crossfade its beds. The ease is
   never further behind than the sim time since the phase began (`Atmosphere.catchUp`), so a
   client that stalled, runs slowly or joined mid-phase shows the same sky as everyone else.

## Consequences

- Night-only rules (enemy waves, the Hollowman stalking, Mark convergence) read `ctx.clock.state`.
- Balance changes to phase lengths are content edits, covered by the preset tests.
- A client always knows the time left within one snapshot, at zero per-tick cost; the events are a
  few dozen bytes four times a day.
- The DAY look is a first pass that the art direction sign-off can retune through the same pure
  `SKY_PHASE_LOOKS` table and its constants.
