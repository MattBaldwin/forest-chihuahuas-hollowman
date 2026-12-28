# ADR 0053: Turn to move, strafe in combat, and gaits authored on the body's own skeleton

- Status: accepted; decisions 2 and 8 changed by ADR 0092 (the light goes where the body faces)
- Date: 2026-12-23
- Issue: #231
- Related: ADR 0031 (combat prediction), ADR 0035 (Rapier character controller), #39 (combat
  rules), #198 (pose quality), #206 (combat presentation), #220 (touch controls)

## Context

On the owner's iPhone the character slid sideways instead of turning, and its run read as a
lope. The sim set `Transform.yaw` (body facing) to the camera yaw every tick, so a stick pushed
right made the body side-step at strafe speed with its back to the camera. The run clip came
from a retargeted pack whose stride did not match the body's legs, so feet slid and the body
bounced.

Combat, though, needs the body to face where the player aims: a block covers what the camera
looks at, and a swing must not land sideways.

## Decision

### Facing (sim, `packages/sim/src/movement.ts`)

1. **The body faces where it is going by default (`TURN_TO_MOVE`).** The camera-relative stick
   direction is the wish direction. The body turns toward it at **720°/s** and never snaps. It
   moves along the wish direction at full speed in every direction (no backpedal or strafe
   slowdown). While the body is still turning, speed scales with the cosine of the angle left
   to turn, never below **35 %**, so a reversal pivots for a moment instead of moonwalking. Sprint follows
   the stick, whichever way it points.
2. **Standing still keeps the last facing.** The camera orbits freely.
3. **Strafe mode (`STRAFE`): the body faces the camera's aim**, turning at **1440°/s**, with the
   old camera-relative strafe and backpedal speeds. This applies while **blocking** (block held)
   and during an attack's **wind-up** (light or heavy). An attack therefore turns the body to the
   aim before it strikes.
4. **Hold (`HOLD`): the body keeps its facing** through an attack's active and recovery ticks,
   a dodge, a stagger and defeat. Movement there is camera-relative, as before. A swing that
   has started does not swivel to follow the camera.
5. `facingFor(combatState)` maps the combat state to the mode. The rule is generic: it reads the
   combat state machine, never a content ID.
6. **Strikes aim along the body.** `CombatInput.facing` (optional, additive) carries
   `Transform.yaw`, and `attackYaw` takes it over the look yaw. After the wind-up has turned the
   body to the aim, the two agree.
7. **Contracts unchanged.** `Transform.yaw` still means body facing and `Look.yaw` still means
   camera yaw. Facing is evolved from the previous tick's `Transform.yaw`, which prediction
   already carries. The snapshot shape and the protocol do not change.
8. **Remote flashlight beams follow the body's yaw (no new wire field).** The sim's light cone
   follows `Look.yaw`, and the local beam follows the crosshair. Other clients receive only the
   body's yaw and `pitch`, so a remote beam points where that player faces, as on `main` before
   this change. Replicating the look was tried and does not fit the 32 kbps network budget in the
   night case (`net-budget.test.ts`: every flashlight on, the bots' cameras sweeping, standing
   still too), so it is left out. That case stays in the test (31.8 kbps without the field) and
   holds any later attempt to the same bar. Measured, in kbps per client:

   | Look replication                                                            | kbps      |
   | --------------------------------------------------------------------------- | --------- |
   | None                                                                        | 31.7–31.8 |
   | Sent whenever the light is on (relative to the body, 1/1024 turn)           | 37.1      |
   | Only outside a 5° deadband (the field toggles in and out)                   | 32.6      |
   | Sampled at 5, 2 or 1 Hz, predicted to hold                                  | 32.6–33.7 |
   | Best: relative to the body, 0 within 5°, gated, slope-predicted, 1/256 turn | 32.3      |

   Precision does not matter. The cost is per entity: a player standing still while their camera
   sweeps otherwise costs 1 bit a tick (unchanged), and a changing look makes them a changed entity
   every tick, with a residual for every field. Toggling the field re-sends the whole entity, and a
   held value mispredicts until the acknowledged baseline, about 7 ticks old at 150 ms, catches up.
   #240 tracks replicating the aim within the budget, with ideas for the codec.

9. **No rewind when the authority agrees.** When the acknowledged state matches the prediction
   (within wire rounding, combat included) and the predictor still has its history at that
   sequence, `reconcile` keeps its state instead of rewinding and replaying. Rapier's query
   structure depends on its history, so replaying the same inputs at a wall contact is not
   bit-exact. On `main` this already caused corrections of up to 0.2 m on a steady link when
   paths changed slightly, and a body that now turns makes paths change more. The spawn is
   stored as seq 0, so the first acks also skip the rewind.

### Gaits (client, `apps/client/src/characters/gait.ts`)

10. **Walk (1.5 m/s), jog (3.6), run (6.4), side-steps (1.25) and backpedal (1.3) are authored
    in code at load, on each body's own skeleton.** No motion-capture file is used. For each
    frame of the cycle, the builder:

- places each foot from the stride, with the planted foot fixed to the ground at the gait's
  speed and the sole rolling heel → flat → ball;
- solves the leg with two-bone IK;
- drops the hips just enough that no planted leg over-reaches (smoothed);
- adds pelvis tilt and turn, a slight forward lean, arms counter-swinging from the shoulder
  with bent elbows, and loosely curled hands.

The swing foot lands and leaves moving back with the ground (90 % of ground speed), so a
planted foot does not skid.
A jog and a run land the foot near under the hips on a soft knee, not reaching out ahead (an
over-stride reads as a lope): the heel lands about 20 cm ahead of the hip joint, with the
knee bent 20–26°. The run's cadence is 192 steps a minute with a 24 % duty factor, and its
hips rise and fall 6–7 cm. In the last 15 % of a run's stance the hips do not drop to keep
the peeling toe planted far behind: a sprinter's hips stay level. A test pins these numbers
for both bodies (`measure()` in `gait.ts`). The stride's length follows from speed and
cadence: at the sim's 6.4 m/s sprint, a step is about 2 m.

A jog's and a run's swing leg is authored in joint space, not as an ankle path: an ankle
kept low drags a nearly straight leg through and reads as gliding. From toe-off the thigh
comes forward at once while the knee folds, so the heel comes up behind (heel recovery:
peak knee flexion about 109° running, 79° jogging). The folded knee then drives forward and
up (peak hip flexion about 60° running, 41° jogging) before the shin unfolds to land on the
soft knee above. At the other foot's landing the swing leg makes the runner's figure-4:
thigh near vertical, shin folded back. In flight the thighs scissor, about 60° apart at
mid-flight on the run, 65–70° on the jog. Near toe-off and the landing the leg hands over to
the ankle path, so it still leaves and lands moving with the ground. The same test pins the
peak knee and hip flexion and the thighs' split in flight on both bodies. With the leg
folded and driven, the lower foot is up to 19 cm (run) or 9 cm (jog) off the ground
mid-flight; the body's own rise is bounded separately, by the hips' range. The foot's
levers come from the body's own skeleton and shoe mesh, not constants: the ball of the foot
is two thirds of the way from the ankle to the toe tip, the furthest-forward vertex of the
shoe (the lowest front vertex, used before, lies anywhere on a flat forefoot and moved when
the shoes were refined in #223). A landing foot stays up a little longer on the way down and
drops the last few centimetres once it is moving back with the ground, as a runner's foot
retracts before the strike. Each clip is phase-locked: all gaits start at the left heel strike, and the
leading gait sets the phase and rate of the others. Blending walk into jog, or a step into
a side-step, therefore never crosses the legs. Ground contact keeps the authored flight
phase of a jog or run instead of pinning a foot to the ground.

11. **Directional blend.** The client derives `heading` (travel direction relative to the body)
    from the velocity and body yaw, locally and for remote players. It splits the moving weight
    between forward, backpedal and side-steps by cos² and sin², and blends out of idle by the
    speed of the steps that direction takes. With turn-to-move the heading stays near 0; the
    side-steps play in strafe mode. A rig without directional clips ignores the heading, so a
    chihuahua never pays for three copies of its walk.
12. **Budgets.** The meshes and the 14k-triangle budget are unchanged. Idle, crouch and jump
    still come from the Quaternius pack (CC0). The authored gaits are this project's own
    (`ASSETS.md`).

## Consequences

- Locomotion now reads as turning and running, on both body frames, and a test pins it:
  planted soles move less than 3 cm per frame at every gait (`apps/client/tests/gait.test.ts`).
- Tuning a gait is a data change in `GAITS` (cadence, duty factor, lean, arm swing, …), not a
  new asset.
- A player in strafe mode can blend up to three gait clips at once. That costs a little more
  mixer time, only while blocking or winding up.
- #206's block (#40) is a guard pose over the upper body only (`ClipSource.upperBody`): its
  clip drops the rig's `lowerBody` tracks (hips and legs), locomotion keeps its full weight, and
  the block's weight is scaled to w / (1 − w) so the mixer's per-bone average gives the torso
  and arms the guard's share. The feet side-step and backpedal under a held guard instead of
  standing still and sliding; the guard is the same as standing (`pose-quality.test.ts`).
  Attacks, the dodge and the hit reactions stay full-body.
- Your own flashlight, held while running across or toward the camera, points where you look, so
  the arm reaches sideways or back. That is the honest picture of what the sim lights. Other
  players' beams point where their bodies face until #240.

## Amendment (2026-12-25, #310)

A dodge holds the facing only until it is halfway. From there the body turns to the aim (`GUARD`) and stays on
guard for `dodgeGuardMs` after it. See ADR 0073.
