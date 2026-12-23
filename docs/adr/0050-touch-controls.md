# ADR 0050: Touch controls are an input source behind `PlayerInput`

- Status: accepted
- Date: 2026-12-20
- Issue: #219
- Related: #216 (bible amended to mobile-first), ADR 0031 (combat), ADR 0040 (interaction channel), ADR 0043 (chat and pings)

## Context

The owner plays on an iPhone, and the bible is now mobile-first (#216): touch controls are a v1
requirement. The game already turns keyboard and mouse events into `InputCommand`s in
`PlayerInput`, which the game scene creates and samples once per client tick. Rules live in the
sim (bible Non-Negotiable #2), and clients send only inputs and intents (#3). Several lanes work
in parallel: the camera, the character views, combat presentation, networking and the game scene
belong to other issues and must not be edited here. The owner chose landscape-first (on #219):
landscape is the polished layout, and portrait only has to be playable.

## Decision

1. **Touch is another source of the same input.** `PlayerInput` implements a small `TouchSink`
   interface (additive methods): analogue stick axes and a rim-sprint flag, look drags, and
   action down/up. Touch actions use `PlayerInput`'s existing action names and button bits.
   Presses are latched exactly like keys, so a 30 ms tap still reaches a command. The sim sees
   nothing new: `moveX`/`moveY` were always analogue (`stepMover` scales speed by them), and
   `INPUT_BUTTON` is unchanged.
2. **A bridge, not a dependency.** The active `PlayerInput` registers itself in
   `input/touch/touch-bridge.ts` when it is built and detaches when it is disposed. The React
   overlay (`ui/touch/TouchControls.tsx`, mounted first in `GameHud`) writes to whichever sink is
   attached. Neither the game scene nor the camera changes. The camera turns through the same
   `state.look` the mouse turns.
3. **A pure controller.** `TouchController` routes each finger to one role (stick, look or a
   button) from a fixed pool of finger slots. It takes coordinates, not DOM events, so Vitest
   drives it with simulated multi-touch, and a drag allocates no finger state. Button behaviours
   are data:
   - `PRESS`: down with the finger, like a key;
   - `HOLD`: held while the finger stays down;
   - `TOGGLE`: each touch flips the held state;
   - `TAP_HOLD`: a tap gives the light attack on release, a hold of 320 ms or more gives the heavy
     attack;
   - `CHANNEL`: a tap starts a hands-free channel, and a held finger stops the channel when it
     lifts.
4. **Layout is data per orientation.** `input/touch/touch-layout.ts` declares, for `PORTRAIT`
   and `LANDSCAPE`:
   - the stick zone and the stick's idle position;
   - each button's place: an anchor (attack) plus polar offsets, so the thumb pivots around the
     attack button;
   - the offset that keeps the chat and ping dock clear of the buttons.

   The left-handed setting mirrors the layout. The overlay picks the layout from the viewport's
   aspect. Landscape is primary: the stick is lower left, and every action sits in one arc around
   Attack, lower right, within 240 pt of the corner for the right thumb. In order, from the top
   of the arc: Light, Crouch, Jump, Block, Dodge, Use. Portrait reuses the same model with a
   two-ring cluster; it works but isn't tuned.

5. **Context visibility is data too.** Each button has a visibility rule:
   - `ALWAYS`;
   - `INTERACT`: the #34 prompt or a channel;
   - `COMBAT`: a weapon in the main hand, or a hostile within 12 m;
   - `THREAT`: a hostile within 12 m.

   A hidden button keeps its place, so muscle memory holds.

6. **Aim assist only chooses the command's yaw.** On a touch melee attack, the command's yaw
   turns to the best living `ENEMY` within the weapon's `REACH` + 0.75 m and inside ±50° of the
   view. The sim locks an attack's yaw when it starts, so the swing faces the target. The camera
   follows 35% of the way. The sim still decides every hit. Ranged reticle friction is a hook
   (`setReticleFriction`) that scales look speed, for #41 to install.
7. **Touch shows only for a finger.** `input-mode.ts` starts from `(pointer: coarse)` and
   switches live: a mouse that moves or clicks turns the overlay off, and the next touch turns it
   back on. Desktop is unchanged.
8. **The browser's gestures are off while it is up.** The overlay sets `touch-action: none`,
   turns off user-select and the long-press callout, and cancels the non-passive `touchstart`
   and `touchmove`. iOS pinch is blocked through `gesturestart` and `gesturechange`, and
   double-tap zoom through `dblclick`. Selection and overscroll are off too. It adds
   `viewport-fit=cover` to the viewport meta at runtime (so `env(safe-area-inset-*)` is real),
   rather than editing `index.html`. A new stick stays 64 px inside the safe area, and the
   thumb's landing point always reads as centred.
9. **Settings live apart.** Stick size, control opacity, look sensitivity and the left-handed
   mirror are kept in their own store and `localStorage` key (`fch.touch.v1`), and the
   `TouchSettings` component mounts with one line in any settings screen (today's, or #213's
   restyle). Invert Y stays the shared setting.

## Consequences

- Any future action becomes touchable by adding a `TouchAction` name, a button definition and a
  placement in each orientation. The controller and overlay don't change.
- The sim, protocol, camera, game scene and networking are untouched. Desktop players see no
  change.
- Aim assist reads the authority's last snapshot (20 Hz), so a target can be up to one snapshot
  stale. The cone and margin absorb that.
- Chromium can't emulate `env(safe-area-inset-*)`, so development captures show no notch insets.
  Real-device checks cover them.
