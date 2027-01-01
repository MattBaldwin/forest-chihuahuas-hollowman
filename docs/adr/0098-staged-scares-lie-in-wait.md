# ADR 0098: A staged scare is a real enemy lying in wait

- Status: rough cut, off unless asked for (`SimOptions.scares`, `?scares=on`)
- Issue: #491

## Context

The owner asked for jump scares. The issue asks for real enemies (no new monsters, nothing thrown at
the screen), fair ones (at least 1.2 s by day and 1.0 s at night from seen or heard to the first
possible blow, never put in the picture or nearer than 5 m), paced (90 s calm first, 3 to 6 minutes
apart, never the same twice running, none in a fight, when hurt or at the fire), and written so the
Scare Director (#76) can take them over.

## Decision

- **Content.** A `scare` content type names the enemy, how it waits (`IN_THE_OPEN` or
  `BEHIND_COVER`), where it is put (ahead and aside ranges), what sets it off (`within` metres, or
  light on it), a beat of silence, whether it is a game's first of its kind only, and a weight. A new
  scare is a definition; the first two are `scare.first-one` and `scare.behind-trunk`.
- **One generic AI state, `WAIT`.** The enemy stands still for one player and heeds no taunt, draw or
  keeper. Behind cover it keeps the trunk between itself and the middle of where that player sees from
  (the eyes and the camera places behind them). When set off (in range, lit, or spotted behind cover)
  it turns, holds the beat, screams through the rush voices and runs: an ordinary `CHASE` from then
  on, knowing where the player is. It never runs so soon that its first swing could come sooner than
  the fair time after it was first seen or heard.
- **Pacing and placing, `scare/scares.ts`.** One seeded stream (`rootRng.fork('scares')`). Its whole
  say is `tick`, and it reads the world only through `ScareDeps`, so #76 can replace it. It puts a
  scare only where no player sees any part of the body and outside firelight, and takes back one that
  waited for nothing (240 s, or 90 m behind), and only when nobody sees it. A scare given up unseen
  does not count as the last one.
- **Cover must be wider than the body.** The camera places see round a trunk only as wide as the
  body. Measured: a 0.45 m trunk showed a Hollowed 3 to 10 s before it burst, a 0.6 m one hid it until
  its scream, and a 0.8 m one throughout. A cover counts when its radius is the body's plus 0.2 m;
  the sight check still decides. About 1,000 of the 27,000 trunks and boulders in a generated world
  qualify.
- **Events (additive).** `SCARE_STARTED` when one is put in wait, and `SCARE_BURST` when it runs.

## Consequences

- Repeats (the supervisor, #505): while fewer than three scares can be chosen, the last one may come
  again, no sooner than 5 minutes after it and from cover at least 25 m from its last. With three
  or more, never the same one twice running.
- The first one is the first of its enemy a new player meets (the supervisor, #505): while a
  first-of-its-kind scare has not sprung, the zone spawner does not bring that enemy, for at most
  4 minutes of the game. Generic: it holds whatever enemy such a scare names.
- Not in this cut: false scares, menus (the sim does not know them), the forest's silence before a
  scare (client audio), and the Scare Director's own tension model (#76).
