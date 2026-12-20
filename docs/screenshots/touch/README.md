# Touch controls captures (#219)

These are captures from the real game, at iPhone 13 native resolution: 390×844 pt at 3× (1170×2532 px), portrait and landscape. They use the MEDIUM preset, day and night.

How they were made:

- Headless Chromium on SwiftShader, with the iOS float-filtering shim (`tests/e2e/support/ios-webgl.ts`). WebKit isn't used here: the iOS black scene (#215) is a separate fix.
- Touch input is real: multi-touch via `Input.dispatchTouchEvent`, with `hasTouch` and `isMobile` set.
- `<orientation>-<phase>.png` has a thumb on the stick and a second finger holding Attack. `-rest` has no fingers down. `-multiplayer-night` is a hosted game, showing the chat and ping dock beside the buttons (attack and dodge are hidden there: no weapon, no enemy near).
- `crops-*.png` are native-pixel crops (not scaled) of the stick at rest and while dragged, the button cluster, the reticle and the comms dock.

**Emulated notch and home indicator.** Chromium has no notch and reports zero safe-area insets. So the capture page draws the iPhone 13 notch and home indicator in black and white, and applies the iPhone 13 insets (portrait 47/0/34/0, landscape 0/47/21/47) where the game reads `env(safe-area-inset-*)`. That shows where everything sits on the device. Real-device checks still apply.
