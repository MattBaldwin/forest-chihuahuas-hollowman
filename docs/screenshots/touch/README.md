# Touch controls captures (#219)

These are captures from the real game, at iPhone 13 native resolution: 844×390 pt at 3× (2532×1170 px) in landscape, and 390×844 pt at 3× (1170×2532 px) in portrait. They use the MEDIUM preset. **Landscape is the primary layout** (owner decision on #219). Portrait is a sanity check: it is playable but not tuned.

Review order:

1. Landscape:
   - `landscape-day.png`, `landscape-night.png`: a thumb on the stick and a second finger holding Attack.
   - `-rest`: no fingers down.
   - `landscape-night-combat.png`: the combat set (Attack, Block, Dodge).
2. Portrait: `portrait-*.png`, the same set.
3. `landscape-recording.mp4`: about 100 s, real time and real touch input, with the same build as the stills. It shows gathering, equipping, moving and looking with two thumbs, light and heavy attacks, holding Block, Dodge, and the flashlight. White dots show where fingers are.
   - **The recording is 844×390, 1 px per point, not 3×.** Headless Chromium's screencast and video recorder only deliver CSS-pixel frames. A 3× screenshot loop runs at about 0.3 fps, which is too choppy to judge. The stills are the native-resolution reference.

Other files:

- `-multiplayer-night`: a hosted game, showing the chat and ping dock clear of the buttons. Attack and Dodge are hidden there: no weapon, no enemy near.
- `crops-*.png`: native-pixel crops, never scaled, from the landscape stills. They show the stick at rest and while dragged, the button cluster in combat, the reticle, the comms dock, the pack and menu buttons (glass, 44 pt, while touch controls are up), and the portrait stick beside its button columns (`crops-portrait-stick-buttons.png`).

How they were made:

- Headless Chromium on SwiftShader, with the iOS float-filtering shim (`tests/e2e/support/ios-webgl.ts`). WebKit isn't used here: the iOS black scene (#215) is a separate fix.
- Touch input is real: multi-touch through `Input.dispatchTouchEvent`, with `hasTouch` and `isMobile` set.

**The combat context is staged.** There are no enemy spawns in the game yet. So the combat still and the recording place a hostile entity in the client's state store, near the player. The entity isn't drawn, and the server doesn't know about it. It exists only so that Block and Dodge show (they appear when an enemy is within 12 m) and aim assist has a target. Everything else on screen is the real game.

**Emulated notch and home indicator.** Chromium has no notch and reports zero safe-area insets. So the capture page:

- draws the iPhone 13 notch and home indicator in black and white;
- applies the iPhone 13 insets where the game reads `env(safe-area-inset-*)`: portrait 47/0/34/0, landscape 0/47/21/47.

That shows where everything sits on the device. Real-device checks still apply.
