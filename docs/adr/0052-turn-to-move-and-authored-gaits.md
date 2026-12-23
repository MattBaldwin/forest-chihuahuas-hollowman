# ADR 0052: Turn to move, strafe in combat, and gaits authored on the body's own skeleton

- Status: accepted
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
7. **Contracts keep their meaning.** `Transform.yaw` still means body facing and `Look.yaw`
   still means camera yaw. Facing is evolved from the previous tick's `Transform.yaw`, which
   prediction already carries.
8. **Where a player looks is replicated while their light is on (additive).** Turn-to-move lets
   the body face away from the camera, and a flashlight beam must show what the sim lights (the
   sim's light cone follows `Look.yaw`): players read the threat from other players' beams.
   `PlayerState.lookYaw` (optional) carries `Look.yaw` while the player's light is on; with it
   off, nobody needs it and it costs nothing. On the wire it is a new shape bit (`SHAPE.LOOK`)
   with one appended angle field (`F.LOOK_YAW`), per ADR 0027's extension rule. The field is the
   look relative to the body's wire yaw, at 1/1024 turn (0.35°), so it stays near 0, and cheap,
   while the camera is behind the player. `PROTOCOL_VERSION` goes from 3 to 4. Remote beams aim
   along `lookYaw` (falling back to the body's yaw) and `pitch`; the local beam already follows
   the crosshair. Nothing existing is renamed, removed or rescaled.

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
cadence: at the sim's 6.4 m/s sprint, a step is about 2 m. Each clip is phase-locked: all gaits start at the left heel strike, and the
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
- #206 (combat presentation) plays a full-body block layer. While it is up, it covers the
  side-step blend. A lower-body mask there would let the feet step.
- A flashlight held while running across or toward the camera points where the player looks,
  so the arm reaches sideways or back. That is the honest picture of what the sim lights.
- Clients on protocol 3 cannot join a protocol 4 server (the usual version check).
- At night, with every flashlight on, a player who looks away from where they go costs a few
  more bits a tick. The network budget test (lights off) is unchanged at under 32 kbps.
