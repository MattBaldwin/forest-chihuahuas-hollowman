# Motion bar

**Owner decision (Matt, 2026-12-25):** "The combat should be fluid and not choppy, we really need to work on the animations to make it feel fluid and fun."

This is the standard for everything that moves: players, enemies (#46) and chihuahuas (#63). `docs/design/visual-quality-bar.md` says how well a frame is rendered; this page says how well the frames follow each other. How the player's combat meets it is in `docs/adr/0073-inertial-swings.md`.

## How it is judged

- **From recordings, never stills.** `apps/client/scripts/combat-clip.ts` plays the real game in fixed game time, so a slow machine still gives a true recording. Every change comes with a portrait, a landscape and a side recording, and a strip of consecutive frames.
- **On a phone's screen first**, upright and sideways, with the touch controls showing.
- **By someone who didn't make it.** Scores use the table in the visual quality bar: nothing under 7, median 8.
- **A frame below is a 30 fps frame** unless it says otherwise.

## The rules

1. **It answers at once.** A tap moves the body clearly within 2 frames. The player's own motion never waits for the server.
2. **It never stops dead.** No held pose between two moves of a chain, and no return to idle in the middle. The only stillness is the pause of a hit.
3. **It never pops.** A switch keeps the speed the body had and lets the difference die away. Two clips are not averaged: that softens both. Outside a strike, nothing turns more than 46 degrees in a 60 Hz frame.
4. **Feet that carry weight stay put.** Under 2 cm of travel a frame, standing, walking, attacking and being hit. To get somewhere else, a foot lifts and steps.
5. **Legs belong to one motion at a time.** Moving, they walk and the upper body attacks. Half a walk and half a lunge always slides.
6. **The whole body does the work.** A blow starts in the feet and hips and reaches the hand last. Start from recorded motion where a licence allows it: tuned poses scored 5.5.
7. **What touches is seen to touch.** The weapon meets the body it hits, at the height the sim strikes at, within 5 cm.
8. **A hit is one moment.** Contact, flash, sound, pause, camera and the target's first reaction share a frame, and grow with the weapon's weight.
9. **The one struck shows it.** The body gives along the blow, across the screen rather than into it, then steps to catch itself. From two directions it looks different, and each blow of a chain moves it further. From the upright camera the head moves about 25 px of 844 for a light blow and 55 for a finisher.
10. **The end can be cut.** Movement, a block, a dodge or the next attack can take over once the blow has landed and its follow-through has read. A body left low starts to rise at once. A dodge leans the way it travels, whichever way that is.
11. **The view helps.** The camera settles before the first hit and holds through the chain. A dodge never loses the enemy: the view turns after them, and gives way to the player's thumb. Anything between it and the fight fades whole and dark, so it doesn't draw the eye.
12. **Comfort settings win.** Hit pause, shake and flash follow the player's settings.

## Whose decision it is

- **The sim decides, the drawing follows.** Damage, reach, timings, knockback and steps are rules in `packages/sim` with numbers in `packages/content`. The client bends the drawing to meet them and never changes a result.
- **Motion the player predicts must be predictable.** It can only depend on the player's own command, their own state, the ground, and the bodies near them, which the client is told about and moves on itself. Corrections from the last stay under 8 cm at 200 ms of latency.
- **Key motion to the skeleton, not to a mesh**, so new bodies, outfits and ages get it without extra work. New weapons get theirs from their class.

## What holds it

| Rule | Test                                                                     |
| ---- | ------------------------------------------------------------------------ |
| 1, 3 | `apps/client/tests/combat-motion.test.ts`, `gait-arms.test.ts`           |
| 2, 3 | `apps/client/tests/swing-turns.test.ts`                                  |
| 4, 5 | `apps/client/tests/swing-feet.test.ts`, `walk-feet.test.ts`              |
| 7    | `apps/client/tests/swing-contact.test.ts`                                |
| 8    | `apps/client/tests/combat-presenter.test.ts`                             |
| 10   | `packages/sim` combat tests, `dodge-step.test.ts`, `dodge-cut.test.ts`   |
| 11   | `camera-occlusion.test.ts`, `ghost-rim.test.ts`, `fight-framing.test.ts` |

A new creature adds its own body to these tests, or a test like them. Rules without a test are judged from the recording.

## Budgets

- No shader program may compile during play, and Low has almost none to spare. A new look for a moving thing is a uniform on an existing program.
- Nothing is allocated per frame (`frame-allocations.test.ts`). Solve a motion when it loads, and only blend it in play.
