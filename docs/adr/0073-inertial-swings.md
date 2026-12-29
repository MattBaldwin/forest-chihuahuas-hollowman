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

## Amendment (2026-12-25): the attacker steps in, and wire version 4

- **The opener steps in towards who it is aimed at.** The finisher drives its target 1.1 m away, so
  the next chain's first blow fell short unless the player walked. `AttackMove.stepIn` (content) caps
  the step; the sim carries it out during the wind-up (`combat/step-in.ts`), stops short of the
  target's body, and stands still on the tick the blow lands. The ground ahead is probed, so it never
  leaves a ledge, and it moves through the ordinary character controller, so never through a wall. A
  stick pulled back or sideways wins over it.
- **How far to step travels in the command** (`InputCommand.step`, optional). A client predicts its own
  body in a sim that holds nobody else, and sees others about 100 ms late. A step the authority worked
  out from its own positions would differ from the predicted one and be corrected on nearly every
  attack. As part of the command, both sides compute it from the same numbers: the test's error is
  exactly 0. It gives a cheat nothing worth having: the sim caps it per tick and per move, takes it
  only during a wind-up that has a step, and still decides the hit itself.
- **An aimed press keeps its aim.** Touch aim assist turned the command that carried the press and no
  other, so the swing began towards the target and turned back. It now holds until the blow lands.
- **Why version 4 was needed.** `combat.body` says how big a fighter's hit capsule is. Nothing on the
  wire said so before: an entity carries its kind, but not the content definition its capsule comes
  from, so a swing at a low or tall body could only be drawn at a player's height. It is optional,
  and absent for player-sized bodies. The version still had to move, because the binary codec is
  positional: an older decoder cannot step over a field it does not know.
- **What a version 3 client sees.** It is refused before it is in a room: hosting and joining both
  compare `protocolVersion` and answer `VERSION_MISMATCH` (`game-room.ts`), which the client shows as a
  connection error. If one got further, its snapshot decoder checks the version byte first and ends
  the game with the same error. It never plays a fight it half understands.

## Amendment (2026-12-25): the walk's feet

Planted feet slid 3 to 7 cm a frame at a walk, everywhere in the game. There were three causes:

- **The cycle ran at the leading gait's pace** while two gaits were blended. Now the stride is blended
  too, and the cycle runs at speed divided by that stride, sideways and backwards included.
- **Standing was mixed into a slow walk,** which shortened the stride without anyone knowing. From 0.4 m/s
  up the legs are the walk's own, only slower.
- **A swing shared the legs with the walk.** Half of each always slides, so the legs belong to one or
  the other, and join by inertia when they change hands.

## Amendment (2026-12-25): what stands in the view

- **Small props fade as one piece** (`WholeOccluder`). The round see-through window left half a lantern
  hanging in the air in front of a fight. The lantern post and the crate now go entirely when any part
  of them hides the player or who they are fighting. Trees and buildings keep the window. One
  uniform tells the two apart, so it is the same shader program.
- **A teammate in the way goes dim, not bright.** They shared the glowing rim of a downed player, which
  exists to be noticed.

## Amendment (2026-12-25): bodies take room (#331)

A second blind review failed the set on the walk and the run: the attacker went through the target.

- **Fighters push each other softly** (`combat/bodies.ts`, `systems/soft-bodies.ts`, before the physics
  step). Nobody is a wall: a mover is slowed the deeper it presses, the one pressed gives way by the two
  content weights (`body.weight`, 1 is a player), and a floor on that share means nobody can be pinned.
  It reads positions from the start of the tick, so entity order does not matter. The defeated, the
  downed and anyone in a dodge take no room. Players stay passable to each
  other.
- **The predictor is told who stands near** (`Predictor.setOthers`). It moves each of them on by its last
  velocity for up to 6 ticks. This is the one thing a player's own movement depends on that is not
  theirs, so it can be wrong: corrections stay under 5 cm at 100 ms of latency and 8 cm at 200 ms,
  and are none at 0 (`prediction.test.ts`).
- **An attack's own travel ends at striking distance,** and the attacker's pace eases down over the
  wind-up and up again over the recovery, instead of changing in one tick. Legs can follow that.
- **The mark of a hit sits on the body that is hit,** just under the skin where the weapon is nearest.

## Amendment (2026-12-25): one blow flows into the next

- **A chained swing goes on from the last one's contact** in the recording (`SwingClip.follows`), and is
  entered where the body already is. Before, it began at its own start, and the join had 150 degrees to
  make up in a frame. The overhead crosses from the backhand's follow-through to the raise, each bone
  turning the way its parent turns, so the wrist is not wrung.
- **Out of a hit pause the body sets off from rest** and gathers speed over a few frames.
- **On the move the pause belongs to the upper body.** The sim keeps carrying the attacker, and frozen
  legs were dragged along the ground. A walk and a run also blend more slowly into each other.
- **A walking body gets ahead of itself for a blow** (`SwingLayer.lead`). The distance table assumes
  the swing's lunge, and on the move the legs are the walk's, so blows were drawn up to 0.7 m short.
  The drawn body now runs up to 0.6 m ahead of the sim's in time for the blow and falls back after
  it, and the gait steps that much faster. At the very end of the reach up to 0.26 m is still missing.
- **Timings** (the first is 100 ms since the next amendment): wind-ups are 150, 150 and 250 ms (were 200,
  150 and 200): a quick start, a quick second, and a long third. The opener steps in 0.8 m at most (was 1.1) and the other two 0.4 (was 0), so a
  chain that started a little far still lands with the stick. The finisher pushes 0.9 m (was 1.1).

## Amendment (2026-12-25): the hit, the view, the rhythm and the dodge

- **The struck body goes across the attacker's view,** the way the sim sweeps the blow. The push used to
  follow the weapon's trail, which at contact points mostly away from the camera, so it hardly showed. The bend is
  one damped spring that every blow adds speed to (`hit-jolt.ts`), so blows on top of each other never
  jump. From the upright camera the head moves about 27, 43 and 55 px of 844 (was 8, 7 and 30).
- **The fight camera is a critically damped spring** (`third-person-camera.ts`): it leaves from rest, is
  20% closer and further over the shoulder, and is settled before the first contact. What stands in the
  way starts to fade as soon as a fight does, before it crosses the player.
- **Rhythm: wind-ups are 100, 150 and 250 ms.** First contact is 0.23 to 0.27 s after the tap. The second
  stays at 150: at 100 the backhand's stick turned 91 degrees in one frame.
- **The drawing's lag is measured until the blow has landed,** not only while the sim winds up. With a
  100 ms wind-up the authority's answer came after that window, and the strike ran late and too fast.
- **A dodge is solved, not played** (`dodge-step.ts`). The rig has one roll, and it goes forwards. Now the
  legs push off from where they stand, the body leans the way it travels, the foot on that side
  lands first, and the feet come down where the sim will stop the body. The sim's dodge starts at 1.45 times
  its mean speed and ends at 0.55, over the same 2.8 m.
- **A dodge out of a swing breaks it off:** the arms drop the swing's speed and go the short way to where
  the new pose points them. The shortest turn also undoes the arm's roll, which took the stick round over
  the head. In a 60 Hz frame it now turns at most 40 degrees (was 72; `dodge-cut.test.ts`).
- **A resting weapon is turned down when a body is close ahead** (`weapon-tuck.ts`), sooner the faster it closes in,
  so a stick no longer pokes into the enemy the player is pressed against.
- **A runner's hand no longer flips over.** The gait turned the thumb to face forward and up. A
  sprinter's forearm points that way itself for part of the stride, and the hand flipped 80 degrees in a
  frame, twice a stride. It showed as soon as a hand held something (`gait-arms.test.ts`).
- **The overhead's right foot stays planted** through the blow, then steps back under the body within three
  frames of its end (`finisher-foot.test.ts`). Left where it stood it read, from above, as a knee held up.
- **The view keeps the enemy in the picture** (`fight-framing.ts`, touch only). A sideways dodge took them off an
  upright phone's narrow screen. The look now turns after them, by the least that keeps them well inside, aiming
  for where the dodge is going, and the camera goes back (1.4 of its distance upright). It turns at 120 degrees a second
  at most, about four frames after a standstill. Upright that cannot keep someone 1 m off on the screen, and the enemy
  comes first: there, and only there, it goes up to 200 a second (it was 286). With reduced motion it turns no further
  than the screen needs. A drag hands the view to the player
  until the next dodge or swing. `fight-framing.test.ts` runs the sim's own dodge in eight directions, both
  orientations and both shoulders: the enemy's middle stays on the screen (within 80% of the half width; 88% in one case, upright, 1 m off). Dodging straight through
  someone leaves them between the camera and the player, in view, and does not swing the camera round.
- **A dodge straight at someone goes round their shoulder** (`dodge-past.ts`), on the side the stick leans to, else
  the camera's side, else the free one. The client turns the stick of the one command that starts the dodge, by just
  enough to pass (70 degrees at most, from the stick and from the enemy), as aim assist turns the look. The sim runs an ordinary dodge, so prediction
  stays exact and nothing on the wire changes. There is nothing new to trust: the turned stick is only a direction the
  player could have sent, and the server decides the rest. A stick more than 45 degrees off them is steered to a side
  and never bent, on touch, mouse and gamepad alike. What the view does then is below.
- **Walking into someone leads round them** (amends the bodies section above). Four fifths of the speed a body takes off
  a walk goes sideways, to the side the walk already leans to, so nobody presses up against an enemy and hides them.
  And a walk no longer shoves: the enemy stays put. Only a player who has got nowhere for 0.4 s (ringed in, or in a
  corner) shoulders a way out, by weight as before. An attack does not go round. The rule is the sim's and predicted;
  not shoving also cut the largest correction past three enemies, from 7.6 cm to 0.6 at 200 ms.
- **A dodge's feet each follow one curve**, driven by the way the sim carries the body: from where the foot stood, past
  the body, to where the ground will be, moving with the ground as it lands. Before, they waited in the air for two frames
  and then snapped out by 44 cm. The hips never fold a leg under 70% of its length to reach a foot, and a body already
  bent by a blow leans less, so a dodge out of a finisher ducks (hips at 0.35 m before, 0.59 now). A reeling enemy is
  passed 0.25 m wider.
- **An attack pressed at any time during a dodge comes out of it.** A press is kept 0.25 s and a dodge lasts 0.4, so an
  early tap was lost. One press is kept and the last wins: another attack, a second dodge or a block replaces it. A
  stagger or going down loses it, and its stamina is asked for when it comes out. The rule is the sim's, so it is the
  same for touch, mouse and gamepad. The sim does not know that a menu was opened, so a tap just before one still counts.
- **The stick keeps its way in the world through a dodge** (`held-push.ts`). The view turned after the enemy, "forward"
  turned with it, and a stick held on led the player a full lap round them. Now the game's own turning of the view no
  longer steers, until the stick is let go or moves 22.5 degrees. Turning the view by hand still does. What is sent is
  an ordinary stick.
- **After a dodge round someone the view waits for the player** (two ways were filmed and
  compared; the other, a slow turn after every such dodge, is gone). It stays while they run on, and comes
  round when they let go, pull back, attack or block: one way, at 120 degrees a second at most (75 with reduced
  motion). Let go, it rests with the enemy beside the player and clear of the touch buttons, not behind their head.
- **Enemies that come after the player** (found by filming real ones). The view follows the one the dodge went
  round, not whoever else is near, and comes round to the side they are on afterwards: a step back leaves them in
  front. If they crossed over meanwhile and its way would be more than half a turn, it takes the other. Where 1.1 m,
  a Hollowed's distance, leaves no room to rest beside the player, it stops at the first place where they are in the
  picture and clear of the buttons; it used to go on until they were hidden behind the player's head.
- **A body struck on the move keeps its stride** (`hit-step.ts`): only one that stands has its feet held.
- **Fliers take no room** and are never pushed aside (`CombatProfile.passable`).
- **Nor do chihuahuas** (`passableKind`). With room taken, the dog of a `FOLLOW` trial stopped its
  player at 0.57 m and turned them off its track, and they lost sight of it and so the trial.
- **An attack out of such a dodge goes to the enemy, and so does the stick until the blow lands** (`HeldPush.strike`,
  touch only), so the ordinary step in applies. From the hit on the stick is plain input again, read on the view as it
  is. With the stick held on, the view turns only until all of the enemy is in the picture and clear of the buttons,
  13 degrees at most, and stops at the hit. Room comes from pulling back on either side and sliding the picture, more on
  the buttons' side: from the press on, all of the enemy stays in it, and does not slide away after the hit. It used to turn 127 degrees and go on after the hit, and the run then went up to 41 degrees off the thumb: the
  travel was wrong, not the body, because the stick was still being read as on a view that had not arrived. Let go, the
  view still comes all the way round, at 90 degrees a second, from the push-off of the dodge on. Running on, the
  fighting view ends as the run begins, sooner from an enemy on the buttons' side, who is under them by then.
  `dodge-strike.test.ts` plays 120 such dodges in each orientation through the sim, the touch input and the camera.
- **A blow asked for in a dodge is drawn from its last 0.14 s** (`LocalPrediction`, `INTO_BLOW`): the feet come down
  with the weight already going to the blow, where the body used to stand up first and then swing. The sim starts the
  attack when it always did, and nothing that reads the player's actions takes the drawn wind-up for a blow
  (`FightFraming.watch`).
- **The fighting view comes and goes over about a second** (it was half of one): it moved unprompted, and showed.
- **A carried weapon has weight** (`steady-weapon.ts`): the wrist gives up to 40 degrees, so a jog's arms no longer pump
  it up and down. On the move, a blow's way back is drawn over more frames. Neither touches a strike or the sim.
- **Out of a dodge the body comes on guard** (amends ADR 0053). From halfway through the dodge it turns to the aim
  (`GUARD`, at the ordinary turn rate) and keeps facing it for 0.6 s (`dodgeGuardMs`), stepping sideways or
  backwards at the strafe speed. It used to turn its side to the enemy to walk. Sprinting ends it at once.
- **A move may cover less than its weapon's reach** (`reachLess` in a moveset). The backhand's elbow stays bent, and
  a hit at the end of the reach was drawn up to 26 cm short. It now covers 20 cm less, and its step makes that
  up for anyone standing or closing in. Circling or backing off at the very edge, it misses.

## Amendment (2026-12-25): how far a swing carries, and a camera that does not hurry

- **The finisher closes in up to 1 m** (`stepIn`; the opener 0.8, the second blow 0.4), exactly as far as its target
  is: the blows before drive the target back. Bodies, walls and drops stop it, and now deep water does too
  (`SimContext.deepWaterAt`; a predictor is given the same query, as it has no world).
- **With nobody in reach a swing may step `stepAlone`.** It was 0.5, 0.2 and 0.4 m, to give a blow at the air
  weight. Fifteen taps then carried a player 4 to 7 m, at night out of the firelight. The content has 0 now: whoever
  swings at nobody stands where they are. The field stays for a weapon that wants it.
- **The fighting view comes in when an enemy is within 6 m** (`camera/fight-view.ts`; it leaves at 7.5), over half
  a second instead of a quarter, and never sets off in the first 0.3 s of a swing. Coming in during the first
  wind-up, it hid the wind-up. A creature that is no enemy brings it in only once blows are traded.
- **The third blow goes on from the second the way the recordings do**, round behind the shoulder and over the top.
  Cut together, the stick got there in two frames and then hung for five, pointing back at the camera. The arm is
  led along the same way (`ArcKey`, `captured-swing.ts`): it slows all the way round and leans out to the right, so
  the stick shows from behind. The way starts and ends exactly where the recordings have the weapon. A higher loop
  past the enemy and across the view was tried and lost a blind comparison to the plain cut.
- **The finisher is a lunge** (`lunge-feet.ts`). While the sim carried the body in, the legs were a walk's, and one
  walk cycle swaps the feet. From a stand they are now the swing's own: the back foot stays where it stands in the
  world, up on its toes, the front one lands where the body will need it, and the stance opens by as much as the
  body travels. Further than a leg reaches (over about 0.4 m), the back toe is dragged along the ground.
- **The front sole comes down flat.** The recording leads that blow with the other foot, so ours landed on tiptoe
  (`rFlat`, `lHeel`).
- The second blow drives its target back 0.35 m (was 0.12), so there is a gap to step across.

### No pose appears in one frame

- **A chained blow keeps its own speed when it is joined to the one before it** (`inertia.ts`, `onward`): only the
  difference between the two poses dies away. The join used to cancel the new swing's speed as well, which it then
  made up in two frames. Other joins take longer the further they have to go.
- **A strike spreads its way over its frames** (`SwingSpec.early`). The recorded stick covers most of its way just
  before it lands, so at 30 fps it was drawn back in one picture and on the target in the next. The hit itself
  stays where the sim has it.
- **A blow chained while the weapon is still on its last target goes evenly over its whole way**: round behind the
  body and back is 6 m for the stick's end, in about six frames. Paced by the recording it did 1.6 m of that in one.
  Each clip knows how far weapon, hips and head have come by each frame (`SwingClip.travel`). The smear now also
  shows this way round, and is thinner and paler than a hit's flash.
- **A body struck again goes on from where the last blow has it**: the new steps used to start from a straight stance, so
  hips and torso sprang upright in one frame (`HitStep.left`). The weapon held down beside somebody close comes down
  no faster than a wrist turns, and keeps to one way round (`WeaponTuck`). `struck-again.test.ts` holds both.
- **A hit pause passes over a body whose own blow is about due**; held, it had to rush to be in time.
- Reeling out of a wind-up and coming back to standing may take up to 0.45 s, and two blows at once throw a body no
  faster than one full blow does.
- Hips no longer sink after a foot that is held, and an arm is pushed clear of the body at a limited speed.
- **Hips and feet keep a body's pace** (`body-pace.ts`), the last word on the pose outside a strike: a stagger that
  ends, or a return to standing, is spread over frames instead of done in one.
- **A blow chained out of the freeze on contact sets off from rest** (`SETS_OFF`): its first frame is a small step.

### The picture makes room for the ones they fight

An upright phone sees 38 degrees across, less what the thumbs cover. `fight-room.ts` works out where the player, the
nearest enemy and a second one near by stand on the screen, and asks for a slide of the picture sideways and up (a
lens shift, so the look does not turn) and for a little more distance: 5.4 m at most upright, 3.9 m sideways, so that
the player keeps about 70% of their usual height. The room is made quickly in a leap and given back gently.

**The player comes first.** The middle of their body stays between a quarter and three quarters of the width and between
30% and 72% of the height, but for ten 30 fps frames at most around a leap; whoever does not fit goes to the edge, or
has their legs behind the buttons. The picture tips by 0.6 degrees in a frame at most and changes direction once in a
dodge at most, the ground 12 m ahead stays below the top 8%, and one dodge turns the view by less than 120 degrees.
`dodge-strike.test.ts` holds all of these.

It cannot show somebody well behind a player who runs on with the stick held: 3 to 4.5 m back they are level with the
camera. Turning the view for them was filmed and turned down: it hides where the player runs.

### Creatures have blows of their own

They used the player's fists: 150 ms from the first movement to the damage. Now (`moveset.claws` and its small and
great sisters), wind-up / active / recovery and the wait between blows, in ms:

|           | Light           | Heavy           | Wait           | One light blow to the next |
| --------- | --------------- | --------------- | -------------- | -------------------------- |
| Hollowed  | 500 / 100 / 350 | 650 / 100 / 600 | 200 (was 700)  | 1150 (was 1150)            |
| Rattler   | 350 / 100 / 250 | 550 / 100 / 400 | 450 (was 700)  | 1150 (was 1150)            |
| Bark Skin | 600 / 100 / 400 | 900 / 100 / 600 | 700 (was 1200) | 1800 (was 1650)            |

`ATTACK_STARTED` also carries the blow's reach (optional), so the drawn claws meet the body as the damage shows.

### The second blow stands over its feet

The recorded backhand is a leap: at the hit both feet were behind the hips, 28 cm off the middle between them, and the
one who struck looked to be falling on their face. Now it is a lunge like the first. The front foot steps in as the
chain takes the blow up and is down before the hit, the back one leaves soon after, and the hips are 9 cm further back. A foot
that stands keeps its toe's place in the world, whatever else moves the pose (`lunge-feet.ts`): it slid 3 to 10 cm a
frame. Its heel lifts over the foot's own length: rolled to the front, a foot that points aside brought the leg no
nearer, and the hips dropped 13 cm in a frame. `tests/lunge-balance.test.ts`: at the hit the hips are within 20 cm of between the feet, and a standing sole
moves less than 5 cm a frame, the hips up or down less than 8.5.

## Consequences

- `tests/swing-turns.test.ts` holds the largest turn of the weapon, hand and hips in one 60 Hz frame,
  for every weapon: 46 degrees outside the strike, 72 in it, 36 for the hips.
- `packages/sim/tests/soft-bodies.test.ts` holds the push: nobody passes through a standing body, and
  nobody is trapped, over many seeds.

- `tests/swing-contact.test.ts` holds the gap between weapon and target at the hit to 5 cm, for each
  swing, on both bodies, near, middling and at the edge of reach, and to 13 cm on the move.
- `tests/combat-motion.test.ts` holds the motion to numbers on both bodies: the turn a joint gains in
  one frame, the weapon's bearing against the sim's sweep, feet that stand still, and movement within
  two frames of a tap.
- `scripts/combat-clip.ts` records the real game in fixed game time, so a slow machine still gives a
  true recording.
- An attack without a `motion` keeps its stock clip, joined by inertia as well.
- `tests/swing-feet.test.ts` holds a planted sole to under 2 cm of travel in a 30 fps frame, standing, and every
  blend of every swing to touching its target with a foot on the ground.
- `tests/lunge-feet.test.ts` holds the finisher's feet: never past each other, the back one standing still up to
  0.3 m of travel and on the ground at 1 m, the front one flat.
- `packages/sim/tests/step-in.test.ts` holds two chains in a row from a standstill to six hits out of
  six, with no prediction error, and the step to its cap, ledges and walls.
- `tests/walk-feet.test.ts` holds a carrying foot to under 2 cm of travel in a 30 fps frame, from a
  creep to a sprint, attacking and not, on both bodies. Slowing into a blow, a toe whose heel has left the
  ground may give up to 4 cm, for three frames at most. A heel landing out of a full sprint gives 2.4 cm.
- `tests/fight-pose-jumps.test.ts` plays six whole fights, one tapped as fast as a thumb can, and holds every
  hand, head, chest and the stick's end to the furthest step of the fastest recorded blow in one 30 fps frame; hands that are not striking to three quarters of it.
  Outside a strike hips, head and feet have tighter limits of their own: 13.5, 24 and 30 cm.
  A body that stands and reels from a blow moves feet and head by 20 and 21 cm at most.
- **An arm stops at the body it strikes** (`arm-stop.ts`): wrist and forearm go no further than the skin, by the elbow.
  Swings are drawn to reach, and one who lunges right up to its target went through it.
- **A blow leaves a mark on how one stands** (`on-guard.ts`): the foot that gave way stays back for about two seconds.
  One struck on the run loses a step: the stride catches, the knees give, the next steps hurry.
- **Block is a guard** (`guard-pose.ts`, `guard-shock.ts`): the weapon across the body, the left palm behind it, one
  foot back. The clip is worked out at load from where the hands belong, because the joint angles it had before (#40)
  left the arms hanging once the standing pose under them changed (#279). A caught blow drives the guard down against
  the chest, and its flash is on the weapon. Pinned by `guard.test.ts`.
- (Replaced, ADR 0087: enemies stay solid and the camera steps aside.) **An enemy between the camera and the player fades to 50%**, with a bright edge on the whole body while its blow is on
  the way, and none otherwise. (A material faded a second time kept reading the rim it was first given, so the legs
  glowed by themselves. Each material now has one uniform for good.)
- **Claws land where the flash is** (`claw-reach.ts`): on the frame of the hit the palm is on the skin of the trunk or leg
  it struck, and the flash is drawn there. The struck player is drawn up to a third of a metre ahead of the sim, so an
  attacker aims at where both will be, and its body goes up to 0.65 m further where the lunge alone would fall short.
  This is drawing only: the sim's reach is unchanged. Every claw motion strikes with the right hand.
- **In a sprint the framing never slides the player under the buttons.** The slide that makes room for an enemy fades out
  within a few frames of the sprint, so the player is clear of them 0.7 s after it starts (`tests/sprint-clear.test.ts`).
- **Who sprints away from someone out of the picture is not in a fight, for the camera.** After half a second the view
  comes down again, until the sprint ends. From above, a conifer on the way filled the picture for twice as long.
- **One sphere decides whether a body is in the picture** (`body-sphere.ts`): it follows the hips and reaches as far
  as the skin can with every joint straight. three measures each part's sphere once, in its first pose; in a lunge at
  the edge of the picture a body went and left its hair.
- **An enemy in the way shows its edge until its arm is back,** and the edge comes and goes over a few frames.
- **One swing through several bodies hurts each as the weapon gets to it** (`combat-presenter.ts`). The sim is through
  them in a tenth of a second and decides as before; the drawn weapon stops only at the one it is aimed at. With others
  on the side it comes from, its strike takes up to 65 ms longer. Once a hit is known, the swing keeps its target.
- **A swing keeps its place when its blow turns out to land sooner or later** (as the body turns to its target). By the time
  alone it stood still, then went from upright to a deep lunge in one frame. A late blow still gets 65 ms to swing through.
- **A contact shadow is as wide as the body,** not as the stride, and a stride with both feet off the ground is not a jump.
- **An attacker's extra step stops chest to chest** (`room-ahead.ts`): one who strikes back leans well ahead of the place
  the step is measured to.
- **A knee-high attacker stops at the shin,** not at the middle: it bites from beside the leg, not from inside the body.
  Someone walking off is not stopped at. Once the blow has landed, an attacker carries its extra step no further.
- **Nobody who steps in pulls a blow about.** A swing is blended between a close one and a long lunge by how far off the
  target is. An enemy 30 cm nearer in two frames drew the player's hips back 30 cm in one; the blend has a top speed now.
  An attacker whose room goes after its blow has landed leans back slowly, a blow that starts out of a reeling body takes
  up to half a second to join, and a body struck in a swing at nobody gives way at half the pace. With these the pose
  tests hold the limits they had before enemies stepped through their swings.
- **A weapon drawn short of a body, or past it, leaves its puff on the side it is nearest to**, not on the side that
  faces the attacker.
- **Known gap:** an enemy that walks past during the swing ends up beside the player, further round than the body twists.
  The weapon passes them a frame or two before the hit is known, and the puff comes up behind it.
- **No foot slides out of a blow** (`foot-plant.ts`). The shove, the interrupted swing, the step to catch itself and the
  run it sets off on all move a struck body's legs, and dragged a standing foot up to 43 cm in a frame. Last of all, over
  where the ground has put the body, a foot that would slide stays and then takes a real, lifted step, never both at
  once. It begins as the authority says the blow landed, which is before it is drawn. `tests/foot-plant.test.ts` allows
  3 cm a frame, for Hollowed, Rattlers and the player.
- `tests/fight-room.test.ts` holds an enemy beside or behind, and a second in front, inside the picture and clear of
  the buttons, and the picture to no jump as one is lost from the fight. `tests/dodge-strike.test.ts` does so in play.
- `packages/sim/tests/enemy-blows.test.ts` dodges each clawed creature's blows a quarter of a second after they
  start, four ways, unhurt. `tests/enemy-claws.test.ts` holds claws and flash to the body on the damage's frame.

## Amendment (2026-12-28): the player clear of every button, and the attackers' heads in the picture

- **The player comes first** (`camera/fight-room.ts`). The picture slides so that the nearest attacker stays clear of the
  thumbs; it also pushed the player under the buttons. Now it never slides them there: `Thumbs` says where the column of
  buttons begins and how high it reaches, and where the lower ones do. Then the camera goes back, within its usual limit,
  until both fit; what still does not fit is the attacker's loss.
- **Except in a leap, a dodge and the blow after it.** With the strict rule the attacker left the picture in mid-dodge.
- **Down for a tall one's head.** Held sideways, the top edge cut a 2.6 m attacker off at the shoulders, where the wind-up
  is. The picture goes down as far as the taller of the nearest two needs, by the height in content, but never so far that
  the player's shoes leave it. It comes back slowly (1.5 1/s), as they stoop and rise with every blow.
- **Held by** `tests/fight-room.test.ts`: the real buttons of `TOUCH_LAYOUTS`, upright, upright in a browser and sideways,
  and the tallest kind in content. A new layout needs new numbers in `THUMBS`, and the test says so.
- **Known gap:** a second attacker behind the player and near the lens can still lose their head sideways.

## Amendment: the view follows a blow softly

The touch aim assist (#219) turned the view 35 % of the way to its target in the one picture of the
press. In reviewed films that was a jump of up to 13.5 degrees, at every blow of a chain. The assist
now only says how far (`PlayerInput.takeLean`), and `FightFraming.lean` turns the view that far over
0.35 s, at the first blow of a chain only, and not while it comes round after a dodge. The blow still
goes to its target at once. `view-never-jumps.test.ts` plays varied fights and limits how far, and how
much faster than in the last picture, the view turns.

## Amendment: a player's bare fists

Played with nothing in hand, a fight looked like pointing a flashlight at somebody until they died: the
blows from the feet were drawn for weapons only, and the light was in the hand that strikes.

- **The light is in the left hand, always,** armed or not. The right one strikes.
- **A player without a weapon has a moveset of its own** (`moveset.fists`, `bareHandsMoveset` in the
  combat config): a straight, a hook, an uppercut, and an overhand as the heavy. `moveset.unarmed` stays
  as it was, for creatures. Hits for a Hollowed of 50 health: 13 with the fists, 9 with a stick; of 35: 9
  and 6. `packages/sim/tests/fists.test.ts` holds those, and that the stamina lasts for them.
- **The rock and the stick's heavy blow are drawn from the feet too.** The rock's light blow has a second
  step with the same numbers, so that a chain is not one picture over and over. The stick's heavy sweeps
  from right to left, as it is drawn: that changes the order in which it reaches several, nothing else.
- `tests/every-blow-drawn.test.ts` plays every blow of every item in content that a player can get, and
  fails if one is drawn by the stock clips. `tests/fists.test.ts` holds the knuckles to the skin in the
  picture of the hit, and has them off it again within a tenth of a second.
