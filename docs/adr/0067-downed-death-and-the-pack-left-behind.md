# ADR 0067: Downed is the combat DEFEATED action plus a bleed-out; death leaves one pack entity

- Status: accepted
- Date: 2026-12-25
- Issue: #42
- Related: ADR 0040 (interaction channel), ADR 0063 (shared camp stash), the combat ADRs of #40
  and #251 (DEFEATED and its gore-policy presentation)

## Context

At 0 HP a player must go down rather than die. Teammates revive them with a channelled
interaction, and revived players keep everything. The owner decided what happens if nobody comes
(2026-12-24, on #42): "if no one revives you then you respawn back at camp but you've lost your
gear", then "You can go back for it." A multiplayer team wipe respawns everyone at camp at dawn.
Single player respawns at camp the same way, and the save is never deleted.

Before this issue, combat already ended a fighter in the `DEFEATED` action. The client draws it
by gore policy (COLLAPSE for adults, FADE or CUT_AWAY for TEEN), prediction adopts it, and the
interaction runtime refuses actors in it.

## Decision

- **Downed reuses `DEFEATED`.** A downed player's combat action is `DEFEATED`, so the existing
  presentation, gore policy and prediction apply unchanged. What downed adds lives in a new
  `DownedRules` (`packages/sim/src/downed/`), driven by a `downed` GAMEPLAY system (order 20,
  after `combat-hits`):
  - the bleed-out end tick;
  - a crawl, through the existing move modifier (`downedMoveFactor` 0.2 of walk speed, so it is
    predicted like any other movement);
  - hits that shorten the bleed-out (`combat-hits` now strikes `DEFEATED` targets only when they
    are downed players).
- **The rules are content.** A singleton `death-rules` type sets:
  - the bleed-out times (with a teammate, and alone);
  - the seconds a hit takes off;
  - the wipe beat and the revive channel time;
  - the health shares after a revive and after a respawn;
  - `loss` (`DROPPED` or `LOST`), `shareAtDawn`, and an optional respawn kit.

  The sim reads the one definition. A sim option can replace it (the sparring ground holds the
  downed still for review).

- **Revive is an interaction provider** (`DOWNED_PLAYER`) on the #34 channel runtime, so reach,
  facing, channelling and interruption come for free. The revived player keeps their inventory
  and equipment untouched.
- **Death leaves one pack, a sim entity** of the new snapshot kind `PACK`. It has only `Kind` and
  `Transform`, so the snapshot carries where it lies. Its contents and owner travel in the public
  `PACK_CHANGED` event:
  - `DROPPED` when made, `SHARED` at dawn, `TAKEN` when taken, and `SYNC` for a player who
    arrives later.
  - The `PACK` interaction provider refuses `NOT_YOURS` until it is shared.
  - Taking a pack puts its items into the taker's inventory. Overflow goes to the ground as
    ordinary world items.
  - Equipment comes off with the new `LEFT_BEHIND` reason, and the respawn kit is subtracted, so
    nothing is duplicated.
  - The pack lands at the nearest reachable spot: rings out to 40 m, on ground with at most
    0.3 m of water.
  - It never despawns, and a second death leaves a second pack.
- **Respawn at camp** places the player on the camp ring by join slot, at the content health
  share and full stamina, out of `DEFEATED`. The client snaps to it, since the jump is past the
  2 m snap distance.
- **The team wipe**:
  - When every connected player is down (multiplayer only), a short content beat (3 s) runs,
    and is called off if anyone gets up or reconnects.
  - Then the phase clock skips to the next DAWN, emitting each `PHASE_CHANGED` on the way, so
    dawn's rules fire. Everyone respawns, and each leaves a pack.
  - Single player is never a wipe: it uses the alone bleed-out and respawns at once.
- **Downed rides in the roster.** `PlayerState.downed` (`bleedOutEndsTick`, `alone`) is a roster
  field: it changes only when someone goes down or gets up, never per tick. The client counts
  down from the authoritative tick.
- **The client draws only:**
  - the downed screen (the stakes, said plainly, with the countdown);
  - markers for downed teammates and for packs the player may take, drawn by the ping marker
    layer so they read at night and off screen;
  - the Revive and Take prompts;
  - the pack's mesh.

- **A beaten player is let be** (#394, `ai/mercy.ts`, numbers in `death-rules`). Someone who did nothing
  was put down again and again until dawn, by those waiting where they woke.
  - `winnersLeave`: those after a player who goes down turn and leave, by day and by night, if nobody
    else is standing for them to go for. Out of sight and 25 m from every player, they are gone. Only
    those that came for the players leave (the night's wave, the forest's own spawns); one that keeps a
    place goes back to it.
  - `peaceSeconds` (45): after a respawn enemies neither see nor hear the player, and whoever comes
    within 8 m of them turns off. It ends when the player strikes one.
  - One struck on its way out turns and fights.

## Consequences

- Every protocol and content change is additive:
  - a new event set;
  - the `PACK` entity kind;
  - the `DOWNED_PLAYER` and `PACK` interaction targets and the `NOT_YOURS` refusal;
  - the `LEFT_BEHIND` change reasons;
  - the optional `PlayerState.downed`;
  - one new system in the order.
- There is no save system yet. "Kept in the save" holds for the life of the sim. When saves
  land, packs must be saved with them.
- The chihuahua revive is a second reviver kind on the same `revive` path, not wired up here.
- A downed player can't act or interact. Damage while down only shortens the bleed-out; nothing
  can finish a downed player sooner than the timer allows.
