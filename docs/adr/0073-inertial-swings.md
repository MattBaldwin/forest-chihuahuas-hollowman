# ADR 0073: Authored swings, joined by inertia, on the sim's clock

- Status: proposed (first slice of #310: a one-handed light chain)
- Date: 2026-12-25
- Issue: #310
- Related: ADR 0003 (prediction), ADR 0012 (stop motion and presence)

## Context

An attack was one stock clip, stretched to the attack's length and cross-faded with whatever played
before. Every light looked the same, a second one began by falling back to the idle pose, nothing
was held in the hand, and at the end of a chain a joint turned 0.5 radians in one 60 fps frame.

## Decision

1. **A chain is data.** A moveset lists its lights (`chain`), each with its own sweep, timings, cancel
   windows, a `knockback` and a `motion` name. The sim runs the chain, buffers presses and decides hits.
   `ATTACK_STARTED` says which `move` and `step` began; a client finds the swing in content.
2. **A swing is authored as keys in phase time** (`characters/swing.ts`): 0–1 wind-up and strike, 1–2 follow-through, 2–3
   recovery, 3–4 settle. Phase 1 is contact: the tick the sim lands a hit straight ahead. The keys say where the fist, the weapon, the hips and the feet are, not how
   bones turn, and are solved onto each body's skeleton when it loads. New timings stretch the swing;
   a new body on the same skeleton gets every swing.
3. **Joins use inertia, not cross-fades** (`characters/inertia.ts`). At a switch only the new motion
   plays, plus the old one's offset and speed dying away. A fade averages two poses and softens both.
4. **The arm solve avoids its two singular poses.** A target near full reach is eased (`softReach`), so
   an elbow never locks and snaps. The forearm's roll is solved over the whole swing at once
   (`rollPath`), so it cannot spin when the weapon passes the line of the arm. A round handle may roll
   in the fist; that freedom is what makes the second possible.
5. **The weapon touches what it hits** (`characters/contact.ts`). A swing is authored twice, close in and
   lunging, and baked. At load the distance at which each blend of the two touches a body is measured
   for the weapon held; in play the blend is chosen from that table for the target's distance, and the
   waist turns to it. So one authored pair covers every distance the sim can hit at, for any weapon
   length, and nothing is solved per frame. Which body is about to be hit is asked of the sim's own
   sweep (`combat-fx/swing-aim.ts`); it only steers the drawing.
6. **The drawing starts on the tap and meets the sim at contact** (`characters/swing-layer.ts`). On
   touch the attack is sent when the finger lifts (a hold is the heavy), so the wind-up starts when it
   lands and waits, partly drawn back. The delay of the authority's answer is measured and spent
   drawing back, never on the strike, which always runs at full speed.
7. **Everything a hit shows waits for the drawn weapon** (`combat-fx/combat-presenter.ts`). A hit's
   events are held (0.2 s at most) while the attacker's weapon is on its way, and the weapon holds on
   the target (0.12 s at most) until they come. Flash, blood, sound, pause, camera and the target's
   reaction then share one frame. Only pictures wait: health and the sim never do.
8. **Knockback is the sim's** (`systems/knockback.ts`), from the moveset. It never moves a player, and
   within a chain never pushes a target out of the next blow's reach.
9. **What a hand holds is keyed by the item's asset** (`items/holds`), apart from the item models, whose
   sources are hashed into the item icons.

## Consequences

- `tests/swing-contact.test.ts` holds the gap between weapon and target at the hit to 5 cm, for each
  swing, on both bodies, near, middling and at the edge of reach.
- `tests/combat-motion.test.ts` holds the motion to numbers on both bodies: the turn a joint gains in
  one frame, the weapon's bearing against the sim's sweep, feet that stand still, and movement within
  two frames of a tap.
- `scripts/combat-clip.ts` records the real game in fixed game time, so a slow machine still gives a
  true recording.
- An attack without a `motion` keeps its stock clip, joined by inertia as well.
