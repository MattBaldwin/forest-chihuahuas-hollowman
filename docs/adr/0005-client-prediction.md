# ADR 0005: Client-side prediction and reconciliation

- Status: accepted
- Date: 2026-12-19
- Issue: #17

## Context

Movement must feel immediate at 150 ms latency (Non-Negotiable #10). The server stays
authoritative, and the client must not re-implement movement rules.

## Decision

- **`Predictor` (`@fch/sim`):**
  - A private sim containing only the local player, running `MOVEMENT_SYSTEMS` (input, player
    movement, character motor, physics step) against the same static world as the authority.
    A predicted tick is therefore computed by exactly the server's code.
  - New, additive `Sim` APIs, `getPlayerMotion` and `setPlayerMotion`, read and write a
    player's full motion state for rewinds. `setCharacterPosition` now also moves the collider,
    so a move right after a teleport starts from the new position.
- **Reconciliation:**
  - On each snapshot, the predictor resets to the authoritative position, velocity, grounded
    flag and stamina after input `ack`.
  - State the snapshot does not carry comes from the predictor's own history at `ack`: the
    jump-edge buttons, the stamina regen timer and the command in effect.
  - It then replays the unacknowledged inputs.
- **Smoothing (`LocalPrediction`, client):**
  - The drawn position interpolates between the last two predicted ticks.
  - Corrections go into a visual offset that decays exponentially, with time constant
    `SMOOTHING_SECONDS` = 0.1 s.
  - Corrections over `SNAP_DISTANCE` = 2 m snap.
  - The first update only places the player.
- **Input backlog bound (`MAX_INPUT_BACKLOG` = 4, sim input system):**
  - The sim applies one command per tick, and clients send one per tick. A burst (slow frame,
    stall) would otherwise leave a player permanently behind.
  - When more than 4 commands are queued, the oldest are skipped, and their buttons carry into
    the next applied command so presses are not lost. Prediction absorbs the skipped ticks as a
    small correction.
- **What waits for good is let go (`INPUTS_WAITING`, `InputPace`, #460):**
  - Up to 4 commands left by a hitch would never run off, so everything the player did would reach
    the authority up to 200 ms late from then on.
  - When some have waited for a whole second without a break (`WAITING_WINDOW`), the authority tells
    that player how many. What jitter used up even once in that second is not spare and stays.
  - Their client's tick clock then runs 15 % slower until as many ticks have gone by. Prediction and
    authority still apply the same commands, so there is no correction and no press is lost.
  - The authority changes nothing for it: a client that ignores the event only stays late itself.
- **Harness:** `packages/sim/tests/prediction-harness.ts` runs an authoritative sim and a
  predictor over a simulated link (delay, loss, jitter) with a recorded input session, and
  reports every correction and the final error.

## Consequences

- On a steady 200 ms round trip, the predictor needs no corrections beyond f32 rounding
  (< 1 mm). Under loss and jitter, it converges once inputs stop.
- Other players' capsules are not in the predictor's world, so bumping into another player
  shows up as a (smoothed) correction.
- The client loads the sim chunk in multiplayer too, because prediction needs it.
