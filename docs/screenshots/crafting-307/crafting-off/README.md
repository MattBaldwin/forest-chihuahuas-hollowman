# #362: the ordinary inventory with crafting off, before and after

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
