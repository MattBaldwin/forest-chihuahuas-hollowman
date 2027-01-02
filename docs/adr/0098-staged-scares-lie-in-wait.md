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
  scare is a definition: `scare.first-one`, `scare.behind-trunk`, `scare.behind-you` (8 to 10 m
  behind them, it sets off at once) and `scare.in-the-beam` (at night).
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
- **Placed in the room there is (#505).** The playable's place is an ellipse of 66 × 98 m round
  the camp, and the first cut looked 40 to 70 m ahead: on it, no scare was ever put. Now a scare may
  be placed round the player (`spread`: its `ahead` range is then a distance, within so many degrees
  of where they look), and the first one stands 22 to 45 m off within 60°. A place must be one it
  can walk from to its player on the nav grid. After two tries in a row that found no place for one,
  the next scare gets its turn. Passing through the fire's light holds a scare back but no longer
  starts the calm over (on a small place round camp, a walk crosses it again and again). The first
  comes no sooner than 150 s into a game.
- **Seen in the open, it comes anyway (#505).** One standing in the open that its player has seen
  waits 8 s for them to come on, then sets off all the same: off to one side they may never pass
  near it.
- **A waiting enemy answers light by setting off.** While in `WAIT`, light that would stun or turn
  away its kind sets it off instead (`whenLit`); its own answer to light counts again once it runs.
- **Never in view, lit or not.** A place counts as seen if a player looks at it within 60 m even in
  the dark (the spawner's rule). So the beam can find a scare only where the player turns to it:
  "In the beam" stands beside them, 8 to 9 m off and out of their view, where the flashlight lights
  it past the Hollowed's 0.5 once they turn their body that way.
- **Only from inside the picture (#505).** A blow from outside the picture is unfair, not
  frightening. Held upright, the phone shows only about 16° either side of the look. So a scare may
  name a `picture` (half-angle, hold): it sets off only once it has been within that angle of its
  player's look, with a clear line, for the hold without a break. It is checked with observation's
  `sees`, given the angle. Until then it waits, however close they come or however long it has been
  seen. Once set off it runs even if they look away: it was seen. "The first one" stands within 5°
  of the look (the supervisor allowed up to 12°). That keeps it in a 14° picture, measured from 5.5 m
  behind the eyes, all the way to its 12 m as they walk the way they look. One that must be in the
  picture is taken away unseen once they have gone past it (90° off the look), and put ahead again
  10 s later. One taken away unseen does not count as met, so the first one stays the first.
  It keeps its turn for six tries that find no place, not two. It must stand hidden yet in the
  picture, which a small place often has no room for at once, and another Hollowed coming first
  would take its place for good.
- **From 18 m, and open until it has run (#505, measured on the playable's world).** "The first
  one" bursts from up to 18 m once it has been 0.3 s in the picture (it was 12 m: 16 walkers per
  style showed that was where it was lost, the walk having turned away before it came so near).
  Another scare coming first no longer closes it: it stays open on day 1 until it has run once,
  with the normal gap between the two. From day 2 it is closed, run or not. A first scare that
  ran by 300 s: 47 of 64 walkers before, 51 after. On an open road it still finds no place out of
  sight ahead; there "Behind you" comes first. Roadside cover and keeping a passed one showed no
  gain and were left out.
- **Heard first (#505).** `fairMs` sets a floor on the time from the first warning to the first blow.
  "Behind you" is out of sight by nature: its scream, placed in the world where it stands, comes at
  least 1.2 s before any blow, by night too.
- **Rocks and props are cover too (#505), by size, not by name.** Any solid shape (HULL) at least
  1.3 m high, measured from the ground round it, and 0.8 m wide from every side is a candidate. The
  sight check then decides, as it does for trunks. A standing Hollowed's head shows over anything
  under about 1.9 m, so lower cover is never used. The sim has no crouching pose. On the playable's
  place, 24 of 450 shapes pass the filter, 23 of them 1.9 m or more; trunks give 1 of 93.
- **Events (additive).** `SCARE_STARTED` when one is put in wait, and `SCARE_BURST` when it runs.

## Consequences

- Repeats (the supervisor, #505): while fewer than three scares can be chosen, the last one may come
  again, no sooner than 5 minutes after it and from cover at least 25 m from its last. With three
  or more, never the same one twice running.
- The first one is the first of its enemy a new player meets (the supervisor, #505): while a
  first-of-its-kind scare has not sprung, the zone spawner does not bring that enemy, for at most
  4 minutes of the game. Generic: it holds whatever enemy such a scare names.
- On the playable's place (20 seeds, a walker that follows the guide from camp): see the #505
  comment for the table. About one trunk inside its bounds is wide enough for `BEHIND_COVER`, so
  "from behind the trunk" almost never comes there; the place's rocks and props are not counted as
  cover in this cut.
- Not in this cut: false scares, menus (the sim does not know them), the forest's silence before a
  scare (client audio), and the Scare Director's own tension model (#76).
