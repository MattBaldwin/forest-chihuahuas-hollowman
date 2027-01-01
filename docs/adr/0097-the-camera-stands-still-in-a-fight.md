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

## Consequences

- One the player walks straight past is out of the picture until the stick is let go and for about a
  second after, with the arrow at the edge.
- Somebody close behind the player's back is hidden by them. A wider shoulder below 1.2 m is the next
  thing to try.
- The old helpers stay in the code for the comparison (`?fightcam=old`, debug builds). They go, with
  their tests, once it is decided.
