# ADR 0097: The camera stands still in a fight

- Status: accepted for the playable builds; the blind comparison of #484 decides for `main`
- Issue: #484

## Context

The owner: "the camera when fighting the monsters in the forest moves around and makes it harder to
fight the monsters". Five helpers each moved the view in a fight (coming in, turning after the target,
sliding the picture, stepping aside for who stands in front, drawing in for trunks). Measured in the
wood with both thumbs at rest, they added up to 3 to 6 m of travel to the player in eight seconds, up to
120 degrees a second, and a picture that slid by half its width. Nearly all of it came round a dodge.

## Decision

- **The helpers are off, not tuned** (`CameraInput.still`). One distance, one shoulder, one height; one
  move in as the fight begins, one out as it ends. Trunks and leaves fade; the camera does not give way.
- **One turn is left** (`camera/fight-still.ts`): when one they fight, or who strikes at them, comes
  within a tenth of the picture of its edge on the way out, it comes round until all of them stand 15 %
  inside, and no further. If they do not all fit, whoever winds up comes first. At most 60 degrees a second;
  80 for one wholly out of the picture. A drag ends it: for 1.5 s the view is the player's.
- **In a dodge the camera lets the player run ahead** by up to 0.7 m, and comes up to them afterwards. At 60
  degrees a second no turn is quick enough: starting at once it still lost the target for 0.4 s.
- **The view does not come right round while the stick is pushed** for one the player never struck:
  ahead would lead back to them.
- **The target's mark is never lost at the edge**: there it is an arrow out to them (`edgeMark`).
- **Struck down**, the view sinks to the body over 1.5 s, and is no steeper than 40 degrees. The boom
  used to rise by 0.7 rad, which looked down at 63 degrees upright, in half a second.

### Among several (correction)

Since a crew's foes keep to the player (#465) they come from every side and take turns, and "who strikes at
them" was a new one every second: the view went round to each, 1,150 degrees in half a minute with the
hands off it, at up to 81 in one second. So:

- **Anybody within 3 m in the picture is enough for it to stay.** That is so for a player who stands or only
  strikes. The others have the arrow.
- It turns when nobody is in it (the shortest way to somebody), for the one the player strikes at, and, while
  they walk, for one they fight, if that takes nobody who counts as much out of it.
- **One turn is for one foe**, until he is well inside; then it rests for 2.5 s. Only for the same one again, or
  with nobody in the picture, does it turn sooner.
- 80 degrees a second only while the player walks; standing, 60 at most.

This replaces "until all of them stand inside" above: with three round the player they never all do.

## Consequences

- One the player walks straight past is out of the picture until the stick is let go and for about a
  second after, with the arrow at the edge.
- Somebody close behind the player's back is hidden by them. A wider shoulder below 1.2 m is the next
  thing to try.
- The old helpers stay in the code for the comparison (`?fightcam=old`, debug builds). They go, with
  their tests, once it is decided.

## Addition: an arrow for those out of the picture

Since the camera no longer comes round by itself, an enemy can come from behind unseen. The edge arrow of
the one they fight is therefore given to others as well (`camera/foes-behind.ts`): within 10 m and out of
the picture, if the player had them in plain sight within the last 10 s, or if they run at the player or
strike. The nearest two at most, counting the arrow of the one they fight, and never over a card, a button
or a label (then none).

An arrow keeps its enemy, its side and its height (`camera/edge-arrows.ts`). It stands about the player's
shoulders, a second one on that side above it. It gives up its height only when something comes to lie
there, and its side only for an enemy more than 20° past straight behind for 0.2 s, and not within 0.5 s of
the last change. It never jumps: it fades out and in again at the new place. The arrow of the one they
fight is one of these two, so it does not move either when the fight begins or ends.

One the player never saw, and who only stands or stalks, gets none: a surprise stays one. "In plain sight"
means inside the picture and not behind something solid; how dark it is there is not looked at.

Not done: turning the view to somebody the player walks towards without seeing them. The stick would have
to keep its way in the world while the view turns, and after the turn the thumb points down with the enemy
ahead. To be tried by hand first.
