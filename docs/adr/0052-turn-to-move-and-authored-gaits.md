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
7. **Contracts unchanged.** `Transform.yaw` still means body facing and `Look.yaw` still means
   camera yaw. Snapshot and protocol shapes are untouched, and facing is evolved from the
   previous tick's `Transform.yaw`, which prediction already carries.

### Prediction (`packages/sim/src/prediction.ts`)

8. **No rewind when the authority agrees.** When the acknowledged state matches the prediction
   (within wire rounding, combat included) and the predictor still has its history at that
   sequence, `reconcile` keeps its state instead of rewinding and replaying. Rapier's query
   structure depends on its history, so replaying the same inputs at a wall contact is not
   bit-exact. On `main` this already caused corrections of up to 0.2 m on a steady link when
   paths changed slightly, and a body that now turns makes paths change more. The spawn is
   stored as seq 0, so the first acks also skip the rewind.

### Gaits (client, `apps/client/src/characters/gait.ts`)

9. **Walk (1.5 m/s), jog (3.6), run (6.4), side-steps (1.25) and backpedal (1.3) are authored
   in code at load, on each body's own skeleton.** No motion-capture file is used. For each
   frame of the cycle, the builder:
   - places each foot from the stride, with the planted foot fixed to the ground at the gait's
     speed and the sole rolling heel → flat → ball;
   - solves the leg with two-bone IK;
   - drops the hips just enough that no planted leg over-reaches (smoothed);
   - adds pelvis tilt and turn, a slight forward lean, arms counter-swinging from the shoulder
     with bent elbows, and loosely curled hands.

   The swing foot lands and leaves already moving back at ground speed, so a planted foot does
   not skid. Each clip is phase-locked: all gaits start at the left heel strike, and the
   leading gait sets the phase and rate of the others. Blending walk into jog, or a step into
   a side-step, therefore never crosses the legs. Ground contact keeps the authored flight
   phase of a jog or run instead of pinning a foot to the ground.

10. **Directional blend.** The client derives `heading` (travel direction relative to the body)
    from the velocity and body yaw, locally and for remote players. It splits the moving weight
    between forward, backpedal and side-steps by cos² and sin², and blends out of idle by the
    speed of the steps that direction takes. With turn-to-move the heading stays near 0; the
    side-steps play in strafe mode. A rig without directional clips ignores the heading, so a
    chihuahua never pays for three copies of its walk.
11. **Budgets.** The meshes and the 14k-triangle budget are unchanged. Idle, crouch and jump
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
- Remote players' flashlight aim (body yaw) and the sim's light queries (`Look.yaw`) can now
  differ while a player runs across the camera. This is left to the flashlight owner (open
  question on #231).
