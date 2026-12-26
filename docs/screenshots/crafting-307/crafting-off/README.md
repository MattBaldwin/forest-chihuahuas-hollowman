# #362: the ordinary inventory with crafting off

## Now: identical to main

With crafting off, the inventory and the camp stash at this head are pixel-identical to main (8ebdd296) in the same eight views: **0 changed pixels in each, largest difference 0**. The restyle is the crafting view's own (`InventoryCrafting.module.css`), and the screen uses it only where the game has crafting.

How it was measured: the same builds as below (production, and the test kit with the one line that turns crafting on removed locally), at the same sizes, DPR and safe-area insets, with the game canvas hidden. The world keeps moving behind the 96%-opaque panel, so with the canvas left in, pixels differed by 1 or 2 levels out of 255 between runs of the same build. `apps/client/tests/inventory-crafting-off.test.tsx` keeps this in the unit tests: with crafting off, the pack and the stash use main's stylesheet and main's text.

## Before the fix (cfbea301, the reviewed head)

The pictures in this folder are of that head, kept as the record of what the review caught.

Each picture shows before (main 0d224500) on the left and after (cfbea301) on the right. The phones are DPR 3 with real safe-area insets (390x844 upright, 844x390 sideways); the desktop is 1440x900 at DPR 1.

- `prod-*`: a plain production build, which is what ships (crafting off, no test kit, so the pack is empty).
- `kit-*`: a debug build with the test kit, so the same 16 items are in both. In the "after" build the one line that turns crafting on for test builds (`create-transport.ts`) was removed locally, so crafting is off there too. Neither build shows a Craft tab.
- `*-stash`: the camp stash (`?kit=1&spawn=stash`, opened with Use), upright and sideways.

Changes seen with crafting off:

- Upright: the pack has 4 columns instead of 5, and the names take two lines. The 4th row is cut at the fold (step-2 fault 5). The header puts weight and slots on two lines, and the stats use 2 columns instead of 3.
- "Game paused" is plain grey text now; before, it was an amber pill.
- Sideways: the type is larger, "Flashlight Batt…" is cut, and the 3rd row is cut at the fold.
- Camp stash (regression): the item pictures are much smaller in both orientations. Upright the names are cut sooner ("Hiking …", "Lucky …"). The art height is `100% - count band - name band`, and in the stash's smaller cells those two bands take most of the height.
- Desktop: nearly unchanged ("Flashlight Bat…" is now cut; the paused pill is grey).
