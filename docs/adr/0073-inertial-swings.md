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

## Amendment (2026-12-25): the swings come from recorded motion

A blind review scored the authored keys 5.5 of 10 and judged that tuning them would not reach 8: "the
body is still posed rather than swinging". Point 2 changes; the rest stands.

- **The base is full-body motion** from Quaternius's Universal Animation Library 2 (CC0), taken out by
  `scripts/capture-motion.ts` as each bone's turn in space, the hips' path and the ankles'
  (`characters/captured-motion.json`). `characters/captured-swing.ts` fits it to a body by the way
  bones point, so our skeleton and proportions do not change, and bakes the same `SwingClip` as before.
- **The game's timing is a map from phase to recorded frame.** The recorded leap before the finisher
  is cut: the backhand ends with the arm up and back, which is where the chop begins.
- **The recording travels metres and the sim's body does not.** Each foot steps only in the phases a
  swing names. A step is one function: the sole rises, travels while it is up, and lands; between
  steps it is pinned to the ground, sideways and in height. Where a leg is too short the hips sink.
- **A swing begins in the pose the body holds:** the game's stance for the first, the pose the one
  before chains out of for the next. Otherwise the join has a difference to spread, and drags planted
  feet along with it. Leaving a stand, the legs join twice as fast as the arms.
- **Where the stance stands is solved, not tuned:** the distance the weapon touches at moves one for
  one with the body. Up close the body takes about half a step back and the arm bends along its own
  line. Pulling the fist back instead carries it past the shoulder and flips the arm over (2.4 rad in
  a frame); meeting the target later in the arc does not work either, as the first blow rises over it.
- **The weapon waits for the authority a hand short of the target** and touches on the frame its word
  is there, so contact, flash, pause and first reaction share a frame. Waiting on the target instead
  showed a touch without an effect whenever the word was a frame late.
- **The struck body's legs are solved, not played** (`hit-step.ts`). The sim pushes the body; the feet
  stay where they stood and step after it, one at a time. A stagger is wider steps and lower hips. The
  stock flinch and stagger clips tipped every hit the same way and slid the feet.
- **An upright back needs the feet to follow.** Leaning less means standing closer, so the back foot
  steps up in the backhand; left behind, it pulled the hips down to half a metre.
- **A swing is drawn at the height the sim strikes at** (`strikeHeight`, ADR 0074). The snapshot
  carries a fighter's hit capsule when it is not a player's (`combat.body`, optional, wire version
  4). The swing bends at the waist and the shoulder until the weapon's outer end is at that height.
  Player-sized targets are drawn exactly as before.
- **The finisher drives its target back 1.1 m**, over eight ticks rather than four, so the body can
  step. The light blows stay at 0.12 m: more would push a target at the edge of reach out of the
  chain. They read through the drawing instead: a bigger turn, and a step back and home again.
- **Teammates in the way of the view fade whole**, further from the camera in a fight. This uses the
  see-through programs that a downed player's fade already needs, so it adds none.
- **The finisher's timing** is 200 ms of wind-up (was 250) and chains after 250 ms (was 200). The whole
  chain still takes 1.3 s for the same damage, so damage per second is unchanged. Chaining sooner out
  of the backhand was tried and dropped: the finisher could begin before the backhand's hit was
  confirmed, and the hit then showed on the wrong swing.

## Consequences

- `tests/swing-contact.test.ts` holds the gap between weapon and target at the hit to 5 cm, for each
  swing, on both bodies, near, middling and at the edge of reach.
- `tests/combat-motion.test.ts` holds the motion to numbers on both bodies: the turn a joint gains in
  one frame, the weapon's bearing against the sim's sweep, feet that stand still, and movement within
  two frames of a tap.
- `scripts/combat-clip.ts` records the real game in fixed game time, so a slow machine still gives a
  true recording.
- An attack without a `motion` keeps its stock clip, joined by inertia as well.
- `tests/swing-feet.test.ts` holds a planted sole to under 2 cm of travel in a 30 fps frame, standing, and every
  blend of every swing to touching its target with a foot on the ground.
