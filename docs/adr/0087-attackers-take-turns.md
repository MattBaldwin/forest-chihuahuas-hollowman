# 0087: Attackers take turns

- Status: accepted
- Issue: #372

## Context

Attackers added up without limit: three Hollowed landed 36 blows in 15 s on someone standing still, five Rattlers 60.
At 100 health that is over in about 5 s, and three wind-ups at once cannot be read on a phone.

## Decision

- **A target has places for its attackers** (`EnemyAi.attackersAtOnce`, 2 unless an enemy says otherwise). Only one
  with a place closes in and strikes. Each target has its own, so in co-op every player has their own two.
- **A place lasts until just before the pause after the attack is over** (`turnHandoverSeconds`, 0.2 s), not only
  through the strike. A light attack's wind-up and strike take a quarter of a second in every 1.25: a limit on those
  alone would hardly ever bind, and three would still land three times the blows.
- **Never more than `blowsAtOnce` of them in wind-up or strike** (see the second amendment), whoever has a place: checked again
  as a strike begins. A flier
  that dives counts and waits for it too, but takes no place.
- **Whoever has gone longest without a place is next,** ties by entity id: they rotate, the same on every run.
- **One struck by its target while it waits goes next,** one place over the limit if need be; its strike still
  waits until fewer than the limit are striking.
- **Those waiting press** (`ai/press.ts`): just outside their reach, facing the target, going round it away from the
  nearest beside them; back when it comes at them, after it when it leaves.
- **By the camp fire** (#52) those waiting skip any spot inside its safe zone. With no room left they do as every
  chaser there does: pace along its edge.
- **Enemies keep 0.6 m between their bodies** (`separationGap`, was 0.3). Two striking side by side leaned into one
  shape on a phone; now they stand about a metre apart or more, except for moments. It holds for every enemy.
  One in the middle of a blow keeps three quarters of that, or its neighbour would push it off whom it strikes.
- **No counter.** `ai/turns.ts` reads who has a place off the enemies every tick. A stunned, staggered, blocked, dead,
  watched or removed one has none, so none can leak. One that does not strike within 2 s gives its place up.

## Amendment (2026-12-28): claws and weapons stop at the skin

Two attackers stand close enough to be looked at, and a review of the films found fingers up to 6 cm inside a body and a
stick out of a struck man's back. Both were aimed at a round trunk; the drawn body is wider, bent over and has arms.

- **The skin is read off the model** (`body-skin.ts`), once as it loads (about 55 ms a body): for each bone, how far
  the skin is from its axis, every 2 cm along and 48 ways round. Asking where a finger meets it is a few sums, and
  allocates nothing. A test against every triangle (`tests/fixtures/skin-depth.ts`) holds it to the real mesh.
- **A hand stops where its first finger touches** (`claw-reach.ts`). The back leans in for what the arm is short of
  (up to 24 cm at a person's size), straightens as somebody walks up to it, and gives way for its own head and upper
  arm. A knee-high Rattler keeps to the leg it chose, and the elbow swings out of that leg before the hand is moved.
- **A stick stops on trunk, head and legs** (`stick-stop.ts`): the wrist gives, then the arm. Arms are swept along:
  stopping behind a hanging one left the stick 26 degrees short of whom it hit. Hanging down, it goes round its
  owner's own legs.
- **A burst is on the body that is hit** (`combat-presenter.ts`): going through several, the stick is already over one's
  head as its hit is shown, and flash and blood were at the stick, up to 55 cm from anybody. They are now brought onto
  the drawn skin nearest to it (`tests/through-many.test.ts`: within 9 cm).
- `tests/claws-on-skin.test.ts`: hand and forearm at most 1.1 cm in, no gap over 2 cm, every clawed kind that brawls,
  both bodies. `tests/lunge-balance.test.ts`: the stick.
- **Known gaps.** A Rattler clawing at a leg that walks away leaves more than 2 cm in 15 of 42 blows (9 at most),
  though flash and palm stay within 12 cm. It may brush the leg with its head or upper arm (1.2 cm). The stick still
  crosses its owner's right thigh for a moment as the arm comes home.

## Amendment (2026-12-28): the hit shows where and when it lands, and nobody freezes

A review of three films, frame by frame, found flashes in the air, dead limbs standing up, a frozen player and a creature
that seemed to bow. Drawing only; the sim's times and reaches are unchanged.

- **The flash is on the drawn skin, within three frames of the touch** (`tests/flash-on-skin.test.ts`). It was measured
  against bones a frame old: three.js refreshes a skinned mesh's inverse bind matrix only in `updateMatrixWorld`, not in
  `updateWorldMatrix`. It is now also hidden by whatever stands before it (0.35 m of grace), so it no longer shines through
  the player's back.
- **The stick gets to everybody the sim has it hit.** `cut-through.ts` carries it round from one to the next, and
  `stick-reach.ts` stretches the arm, then turns the wrist, for what the swing is short of. A target stays the target a
  little past the arc, so the aim does not change its mind in mid-swing.
- **He rises at once from the last blow of a chain**, whichever it is (`tests/rises-again.test.ts`): the clip kept the lunge
  until the rules let him act again, a dozen frames.
- **Claws are drawn back beside the head** (`claw-raise.ts`, `tests/claws-seen-coming.test.ts`), with the back up. The
  recorded swing folds over to draw back a stick. Not for the knee-high Rattler, which claws at a leg from low down.
- **The dead lie down** (`body-ground.ts`, `tests/lies-down.test.ts`), and a severed part tips on to its side, along the
  slope it lies on (`flying-piece.ts`). It stood on its cut end like a stake.

## Amendment (2026-12-28, second): enemies stay solid, and one strikes at a time

An enemy before the player used to fade as a whole. Three rounds of looks were reviewed; none held: "a green glass man",
and the player lost most of their health to somebody barely visible. The bodies also ran into one another.

- **The camera steps aside** (`camera/clear-side.ts`). In a fight it stands two metres over the player's shoulder, which
  is behind whoever attacks from that side. It now goes to the nearest place across the view from which nobody hides the
  player, also for one who is down. It never turns the view, so the stick and whom a blow goes to are untouched. It is the
  camera and not a rule for enemies, because each player in a co-op fight looks from somewhere else.
- **It remembers for 2.5 s who was in the way.** Without that it swung to the other side and back with every blow of two who
  stood left and right: 14 turns in 12 s, now at most one (`tests/clear-side.test.ts`).
- **What is still covered shows through a soft opening** (`characters/opening.ts`, in `ghost-rim.ts`): only over the
  middle of the enemy's own trunk, where it covers the player. Head, arms and outline stay solid. 9 frames to open and
  close, after a tenth of a second, held for a third of one, and **never on one who winds up or strikes**. It is in a shader
  program that was compiled already.
- **One blow at a time at one target** (`EnemyAi.blowsAtOnce`, 1 unless a kind says otherwise). Two still have places; the
  second begins as the first recovers. Of 60 s against a player of 100 health who stands still, before and now:

  | Attackers        | Hits a minute | Down after (s) | Two striking at once |
  | ---------------- | ------------- | -------------- | -------------------- |
  | two Hollowed     | 84 → 82       | 7.4 → 8.5      | 25 % → 0             |
  | three Hollowed   | 102 → 86      | 7.4 → 8.5      | 32 % → 0             |
  | two Bark Skins   | 60 → 56       | 4.3 → 5.2      | 20 % → 0             |
  | three Bark Skins | 66 → 62       | 4.7 → 5.3      | 23 % → 0             |

- **More room.** The gap grows with a body's height, and those with a place at a target are pushed apart harder. Not along the
  fire's edge: there the harder push stopped one who walked for 4.4 s.
- **An attacker keeps head and chest off the player** (`characters/stands-off.ts`): its back straightens by what is
  lacking. Drawing only, so it also holds for a Bark Skin, which does not move while it is watched.
- **One held where it stands strikes only what it reaches** (10 % of slack, not 25): it cannot take the step.
- **What a blow breaks off lets go over several frames** (`tests/broken-off.test.ts`). The raised claw fell 0.73 m in one
  frame when its owner was struck in the wind-up. After a hit pause that began with a new move, the body set off at the speed
  it had been stopped at. Hips and feet caught up in one frame out of a backward step.
- **No head is thrown between two pictures** (`characters/head-pace.ts`). Wind-up, join, reeling step and jolt are each as
  fast as a body can be; two or three on one frame threw the head up to 0.37 m. It now goes no further in a 30th of a
  second than in the recorded blows, whatever they add up to. Feet have the same limit while drawing back (`body-pace.ts`).
  Before that, longer and evener joins were tried: they cured the one fight in the test and did nothing over 96 varied ones.
- **Fist and stick likewise** (`stick-pace.ts`), but for the strike itself: what the last blow was still doing with the stick
  met the next one's drawing back and whirled its end two metres between two pictures.
- **A claw is on the skin on the frame of the damage** (`claw-reach.ts`). It was there three frames early in 281 of 297
  blows and waited: brought to the skin by 85 % of its way, and then held out of the body. It now keeps as far off as it
  covers in the time left; 287 of 297 are within a frame.
- **A stagger starts the predicted chain again** (`packages/sim/src/prediction.ts`), as the authority's own does. The client
  drew the overhead while the backhand counted, for the rest of the chain, after every stagger in one.
- **Two who strike on one tick both land** (ADR 0031), so whoever is struck finishes a blow that is known to land, for
  0.2 s at most, before it reels: the hit used to show with the stick elsewhere.
- **The wrist has a speed too** (`stick-reach.ts`, 6 rad/s). What brings a stick to its target was limited where it
  touches: close to the fist, that turned the end 0.7 m in a frame.
- **Out of a run into a step back the legs take two frames longer** (`locomotion.ts`): the foot in front was behind at once.
- **Whoever stands before a player who lies there goes faint whole** (`in-the-way`), and so does its shade on the ground. A
  head seen through a hole in a jacket read as a fault of the rendering.
- **A severed limb stays down once it touches the ground.** Springing up, it hung there upright for ten frames.

## Amendment (2026-12-28, third): the fall, and the picture held upright

- **One struck down comes down in pieces** (`characters/fall-clip.ts`): knees, hip, shoulder, head, one small bounce, and
  an arm that arrives last. It used to tip over like a board, and a lower leg kicked up once it lay there.
- **The body lies on the ground and its shade under it** (`characters/lies.ts`, `Footprint.long`): the shade is as long as the
  body and turned with it. A round one beside the hips made the body hover.
- **What the hand still holds comes down with it**: the wrist gives until the tip is on the ground. The stick pointed up at
  21 degrees out of the hand of whoever lay there.
- **After a blow the back foot is drawn in and the arm comes home by its own hip**, not over the player it has just hit.
- **A blow at nothing goes through** (`swing-layer.ts`). At a target the drawing waits at the point of contact for the
  tick that decides. With nobody there it waited too, and the stick stood still for a frame in the middle of the sweep.
- **Upright, the view weighs everyone round the player** (`camera/group-look.ts`), not the nearest alone. The picture is
  so narrow that two attackers fit in it only from some directions; it turns towards one of those, at most every 1.2 s and
  never straight back. In the replayed fight with three Bark Skins one stood large before the player in 77 frames of
  121 and now in none; whoever struck was cut off by an edge in 43, now in 13.
- **Whom the player's own blow is for has room before anyone else**, while it lasts. That turns no view: when it did, the
  view swung 48 degrees further round for a single blow.
- **The picture is laid round the drawn body**, not round the place the rules know: in a lunge they are 0.4 m apart.

## Amendment (2026-12-29): a step of air between fighters

From the blind review of `35b1a87b` (median 6.75): the fighters clumped, and the one struck stood behind the player.

- **An enemy steps back from whom it fights** (`givesRoom` in `packages/sim/src/ai/runtime.ts`) until 0.7 m of air is between
  the bodies, or until it would leave its own reach: a blow still lands from there. Never during its wind-up or its
  strike. No reach, no damage and no pause changed.
- **It stands up out of its blow** (`characters/stands-off.ts`) and leaves 0.5 m between the drawn trunks, 0.7 m after a blow.
- **A lunge is a step.** The backhand meets its target with the stick pointing ahead, not sideways: that took the
  body 0.4 m nearer than the other two blows. Ankles are 0.52 m apart at contact, and were 0.84. The back foot comes in
  as the hips leave it, not only as the feet part: a body gone on ahead of both kept one leg long and straight.
- **Sideways the fight camera looks down 18 degrees**, was 12: more of whoever stands past the player shows.
- **A swing is aimed at where a body is drawn** (`combat-fx/swing-aim.ts`): one who bends towards the player is nearer
  than its feet say.
- **The camera also steps out over its shoulder** (`camera/clear-side.ts`), for whom the player strikes and whoever
  they may strike next; up to 1.2 m sideways and 0.75 m upright. It never turns for it.
- **In a chain the next blow goes to one on the side of the last**, unless the stick says otherwise, and a turn that is
  left is drawn over the wind-up. It took one tick.
- **An attacker's shoulders turn 107 degrees from its front at most** (`characters/turn-cap.ts`). The recorded swing
  carries them to 162: it stood with its back to whom it had just struck.
- **Before the stick comes down, passing the target on the way up shows no hit.** A face flashed three pictures early.
- **A severed limb flies flat**, and **the blow that fells the player throws their back first**; the fall folds after it. The two
  worked against each other before, and the player knelt down upright.

## Consequences

- One attacker is exactly as before. Three, four or five land about what two do: more of them cost the player
  room, not blows.
- All numbers are agent's choice, for the balance pass (#99).
- Waiting is part of `CHASE`, so nothing that reads an enemy's state needs to know about it.

With several round the player the view turns at 32 degrees a second at most (it was 57), and not back within
2.2 s: at the old pace the whole forest swept by on an upright phone.
