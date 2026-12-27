# Fluid animation: blending and interruption

How the chihuahuas (#63) move without pops, written so other characters can follow it. The code is in
`apps/client/src/chihuahuas/`: `blend.ts`, `chihuahua-view.ts` and `follow-through.ts`.

## Why animations pop

- **Interrupted fades.** Three's `crossFadeTo` and `fadeOut` each schedule their own ramp from a fixed
  start weight. Interrupt one halfway and the next ramp starts from the wrong weight, so the pose
  jumps. While weights don't add up to 1, the mixer also fills the rest with the bind pose.
- **Rewinding a visible clip.** `reset()` on a clip that is still showing jumps it to frame 0.
- **Changing gait out of step.** Two gaits at different points of the stride cross their legs.

## The method

1. **Own the weights.** Every clip's action always plays, with `timeScale` 0. Each frame, choose one
   target clip and ease all weights toward it, then set them and call `mixer.update(0)`. The weights
   sum to 1 by construction, and an interruption is only a new target: whatever was showing blends on
   from where it is.
2. **Own the clocks.** Set each action's `time` yourself. Clamp one-shots just before their end.
3. **Two copies of every one-shot.** A second swing starts on whichever copy shows least, and blends
   from the first. The mixer caches one action per clip object, so clone the clip.
4. **One stride phase (0..1) for all gaits.** `time = stride * duration` for each gait, and the phase
   advances by `speed / clip speed`. Feet stay in step across changes and match the ground. Measure
   the clip's speed from its planted foot. If the rate has to go far from 1, add another gait.
5. **Hysteresis on gait edges** (8%), so a speed near an edge doesn't dither.
6. **Layers.** Split each clip by bone into legs and upper body, and give each its own blend. Acting on
   the move changes only the upper layer, so the legs never miss a step.
7. **Fast in, slower out.** Settle times: 0.1 s into an act, 0.2 s between gaits, 0.22 s back. Start
   the way back slightly before the clip's last frame.
8. **Secondary motion as springs on top**, never baked. Put the bones back to the clip's pose before
   the mixer runs (it skips tracks whose value didn't change), and apply the springs after. Step them
   at a fixed 120 Hz.

## Attacks

Anticipation, strike, settle: 0.22 s down, about 0.1 s out, 0.05 s at full stretch, then back. A longer
hold at full stretch reads as a hang. Rules stay in `packages/sim`: play the clip at the rate that
puts its strike on the sim's hit, and never delay the hit for the animation.

## How to test it

- **Pops:** step at 960 Hz while interrupting everything with everything, and bound the largest turn
  of any joint in one step. At that rate real motion is tiny and only a jump is large. At 60 Hz the
  test can't tell a jump from a fast swing. Then break the blend on purpose and check that it fails.
- **Feet:** move the root at the clip's speed and measure how far a planted foot drifts.
- **By eye:** a recording at phone distance, and strips of evenly spaced frames per transition.

## Applying it to the players

`character-view.ts` was left alone in #63. `BlendLayer` knows nothing about chihuahuas and can be
reused as it is. The upper-body split must follow the player rig's own bone names, and held items
should stay attached to the hand bone, which the upper layer drives.
