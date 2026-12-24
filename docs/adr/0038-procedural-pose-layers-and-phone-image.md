# ADR 0038: Procedural pose layers start from the clip's pose; phones trade frame rate for image

- Status: accepted
- Issue: #198
- Related: ADR 0021 (held flashlight), ADR 0030 (player bodies), ADR 0034 (render formats)

## Context

The owner's iPhone preview showed the characters as unpolished:

- A background bot crouched in a folded tuck about half a metre above the ground.
- Arms and hands clipped into the hips and thighs.
- The hand holding the flashlight flickered.
- The bodies read as off: a small head, a long neck and torso, big hands, and the light held at
  the hip.
- On the phone, edges were jagged, the grain was heavy, and a desktop hint bar ran off both
  sides of the screen.

Root causes, measured on the real GLBs in Node (`tests/fixtures/real-rig.ts`) and in the iPhone
13 emulation of the Pages build:

1. **Crouch:** the old crouch lowered only the `Hips` bone and bent the legs by fixed angles. On
   the feminine skeleton the thighs hang from `Root`, not from `Hips`, so the torso dropped while
   the legs stayed up, and the bent knees lifted the feet 0.22 to 0.36 m off the ground. Idle and
   walk soles also floated 4 to 7 cm.
2. **Clipping:** the stock clips swing the arms through the body. The forearms and hands went 6
   to 14 cm into the hips.
3. **Flicker:** three's `PropertyMixer` writes a bone only when its animated value _changed_
   since the last frame. The idle's finger tracks are constant, and the ring and little fingers
   have none. The grip's curl, applied after the mixer, therefore stacked up every frame, and the
   fingers spun round the barrel. They moved 4 to 16 cm per frame²; the rendered hand flipped 84
   pixels a frame.
4. **Phone image:** dynamic resolution chased 60 fps and dropped the phone to the Medium floor
   (0.6 of the 2× cap, 1.2 pixels per point on a 3× screen). There, thin branches and leaf cards
   break into stair steps. The grain is one random value per drawn pixel, so its cells were 2.5
   screen pixels wide.

## Decision

1. **Procedural pose layers always start from the clip's pose.** `CharacterView` saves every
   bone's animated pose after the mixer runs and restores it before the next mixer update. A
   layer may then write any bone (grip, hold IK, arm clearance) without stacking on last frame's
   result. The cost is one copy of about 60 bones each way, with no allocation.
2. **Feet stay on the ground by construction:**
   - The crouch (replaced by ADR 0062) is derived with two-bone IK that keeps each foot where the
     standing clip plants it (`crouch-clip.ts`, `plant`). It lowers the thighs with the hips on either skeleton.
   - Retargeting gives a bone that hangs outside the hip (`withHip`) the hip's motion.
   - At runtime, `GroundContact` eases the pelvis so the lowest sole meets the terrain under it.
     This applies to local and remote figures alike.
3. **Arms stay out of the body at runtime** (`ArmClearance`). Each body part (torso, thighs) is
   read once as a star-shaped profile round its axis bone. Each frame, an upper arm swings out
   sideways until its forearm, hand and thumb are clear of every profile. The clips also carry
   the arms slightly out (`ARMS_CLEAR`) and forward in the gaits.
4. **Proportions are rig data** (superseded by ADR 0059: `proportions.ts`, `CharacterRig.proportions`), applied once to
   the loaded skeleton before retargeting:
   - a larger head, a shorter neck and torso, a longer upper arm and smaller hands;
   - height kept by the rig scale.

   The meshes and the triangle counts are unchanged. TEEN stays distinct by height and build, and
   the gore policy is untouched.

5. **The flashlight is held at chest height** (`HOLD_TUNING.drop` 0.35 → 0.1). This also keeps
   it clear of the knee in a crouch-walk.
6. **On a touch device, dynamic resolution targets 30 fps** (`TOUCH_TARGET_FPS`). Measured at
   iPhone 13 size (390×664, 3×), the scene's cost grows about linearly with pixels drawn:
   SwiftShader takes 267 ms at scale 0.6, 367 ms at 0.75 and 550 ms at 1.0. That is about 85 ms
   fixed plus 445 ms per megapixel. A 30 fps target therefore holds roughly twice the floor's
   pixels before it steps down. Phones are a preview (no touch controls in v1), and a steady,
   clean image serves the owner better there than 60 fps at 40% resolution. Desktop keeps the
   60 fps target, and no perf budget changed.
7. **Grain opacity scales with drawn/screen pixel ratio** (`grainOpacity`). How strong white
   noise looks scales with its cell size, so the grain looks the same on a 1× monitor, a 2×
   laptop and a phone. It never gets stronger than the look's value. This is a uniform change,
   with no new shader program.
8. **No mouse and keyboard hints on a touch screen.** On desktop the bar wraps instead of
   overflowing.

9. **A contact shadow under every character** (`engine/contact-shadows.ts`, supervisor review).
   On an overcast day no visible light casts shadows, so feet with their soles on the terrain
   still looked as if they hovered.
   - One pooled `InstancedMesh` with one shared material draws a soft blob per caster: one draw
     call, and one shader program compiled at warm-up.
   - The blob is sized from the caster's footprint (`CharacterView.footprint`, from the soles).
   - It fades and widens with the caster's height above the ground, so a jump reads as a jump,
     and fades out with camera distance into the fog.
   - It darkens what is already drawn (`dst × (1 − src)`, alpha untouched), so it takes on the
     ground's own light and fog.
   - It needs no shadow maps and runs on every preset, software Low included. Anything with a
     footprint can use it (players, remote players, bots, and later creatures).

## Consequences

- Any new post-mixer layer can write bones freely. A layer that needs last frame's result must
  keep its own state rather than read it back from the bones.
- `tests/pose-quality.test.ts` loads the real GLBs in Node and checks every grounded gait for
  both bodies, with and without the flashlight. Soles must stay within 4 cm below and 2 cm above
  the ground (5 cm above in a sprint's flight phase). Arms, hands and the flashlight may not go
  more than 1.5 cm into the torso or thighs. Fingers must be still on a still hand. The suite
  runs in under a second. `figures-grounded.spec.ts` checks remote bots in the running game.
- Leaf cards still thin out at low render scales. Sharpening alpha-tested foliage coverage
  (alpha-to-coverage is already on) belongs to the vegetation views and is left to that work.
- `?dynres=<scale>` pins a render scale, so its cost and image can be measured.
