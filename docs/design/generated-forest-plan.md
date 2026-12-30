# From one clearing to the generated forest (#344 to #345)

A proposal, 2026-12-29. Nothing here is decided. Figures marked _measured_ come from the seed `test-scene` or from the trial; the rest is an estimate and says so.

## What changes

The trial is a clearing with a closed ring of hedge, drawn over the generated world by a stamp. In the real world there is no ring, no hedge and no stamp: the look draws what the generator already placed. That also ends the fence at the edge, because nothing ends there.

| The trial has                   | The generated world already has                    | Missing                                              |
| ------------------------------- | -------------------------------------------------- | ---------------------------------------------------- |
| 460 trees, 211 a hectare        | 25,745 trees, 106 a hectare in ring 1 (_measured_) | Trees drawn in pieces of the map as the player walks |
| One trail                       | 4 trails out of camp                               | The painted path along them                          |
| 7 dark places                   | 14 thickets, 6 of them in ring 1                   | The shader takes a fixed 7: feed it the nearest 7    |
| Tower, campsite, chairs         | 40 sites and 5 landmarks, built from parts         | Models in the new look for their parts               |
| Its own ground, up to 41 cm off | One height map, 4 m grid                           | The look has to use it (step 3)                      |
| `steer.ts`, `stamp.json`        | Every trunk is solid where it stands               | Nothing: both can go                                 |

**The weak point is destinations** (_measured_). Along the trial's trail the next thing to walk towards (tower, campsite, chairs, a figure, camp) is 11 m away in the middle case and never more than 29 m. Along the generated trails the nearest site is 65 m away in ring 1, at worst 136 m, and 69 m and 178 m in ring 2. Without more small things to walk towards, the generated forest will look like the weak views of the trial, however good the trees are.

## What really has to come first

1. **Merge what is open:** #419, #425 and the smaller uploads on it, #411, #327. Then the fewer-programs change: Low stands at 39 of 40, and the generated world brings water, which the trial never drew.
2. **`Place`, one interface** for what the look needs to know: trails, clearings, dark places, things worth walking to, height, bounds. The trial's `layout.ts` becomes one source of it, `WorldData` the other. Ten modules read `layout.ts` or `WOOD` directly today. This is the largest piece and everything else waits for it.
3. **One ground:** in the generated world the drawn ground is the simulation's height map with a few centimetres of relief on top, no hills of its own. Name tags, markers and feet are then right without a correction.
4. **Colour and mood per zone as data**, as uniforms and not as shader code, so five zones cost no extra program.

Not needed for #345: menus, character builder, look-dev pages, camp upgrades, `art-direction.html`. They stay in #344 or get issues of their own.

## What can run in parallel

| Work                                                                                                           | Touches                              | Can start             |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------ | --------------------- |
| Small destinations beside the trails, gaps in the trees towards sites and landmarks. Raises `WORLDGEN_VERSION` | `packages/worldgen`, content         | Now                   |
| Models in the new look for the parts of 11 kinds of site and 5 landmarks                                       | One new file each                    | Now                   |
| Zone colours and withering as content fields (additive)                                                        | `packages/content`                   | Now; wired up after 2 |
| `Place`, then ground, then trees and plants in pieces of the map                                               | `scenes/look-trial`, `game-scene.ts` | After 1; one lane     |
| Night away from camp: moonlit patches against black                                                            | `material.ts`, `uniforms.ts`         | After 2, same lane    |

## Order of the visible steps

1. Ring 1 around the camp, single player, behind a switch, next to the trial. First blind review here.
2. Ring 1 as a whole, with the new destinations. Multiplayer needs nothing special: every client builds the same world.
3. Rings 2 to 5: other mixes and colours, sparser and more withered outward.
4. The new look becomes the default; hedge, stamp and `steer.ts` are deleted.

## Cost

|                      | Medium                                                                                                                                                  | Low                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Triangles            | No higher than today's 715 k: the limiter holds it. Half as many trees leave more for near ground                                                       | Same, 290 k. Several crates in view are the risk (#433) |
| Shader programs      | 43 to 44 after the fewer-programs change, without #327; water comes on top                                                                              | 36 without #327, limit 40: **the tightest budget**      |
| Upload while walking | At most 400 kB a picture from the forest. New pieces of the map come through the same allowance                                                         | Same                                                    |
| Processor            | Choosing models costs 1.4 ms a frame on the build machine for one clearing. It must only ever look at the pieces within reach, or it grows with the map | Same                                                    |
| Memory               | Not known. To be measured at step 1, before anything is built on it                                                                                     | Same; limit 128 MB                                      |

Frame time on a phone is the open question for all of it. Step 1 should go to a real phone before step 2 starts.

## Needs a decision

- **#345 waits for all of #344 today.** Proposal: a new issue for steps 1 to 4 of "What really has to come first" blocks #345, and the rest of #344 runs beside it.
- **#345 asks for all five rings at once.** Proposal: ring 1 first, reviewed on its own.

## Models needed for the sites

Sizes are those of today's placeholders (width × height × depth), and they stay: what blocks the player is made from the same data. The triangle limits are proposals. For comparison, the trial's red tent has 14,000 up close, 3,000 from 12 m and 800 from 20 m.

| Class                      | Up close | From 12 m | From 20 m and as shadow |
| -------------------------- | -------- | --------- | ----------------------- |
| **S**, under 1 m           | 700      | -         | 100                     |
| **M**, 1 to 2.5 m          | 2,000    | -         | 250                     |
| **L**, 2.5 to 5 m          | 6,000    | 1,500     | 400                     |
| **XL**, buildings, tower   | 9,000    | 2,500     | 800                     |
| A whole site, all together | 20,000   | 6,000     | 3,000                   |

All of them use the trial's materials for wood, cloth and stone, and add no shader program. A model with less detail keeps the outline, the hems and whatever shows through an opening.

**Needed for ring 1, in this order:**

- **L, shelters:** station wagon (2.1 × 1.7 × 4.8 m), camper van (2.5 × 2.3 × 5.1), pickup (3.1 × 1.7 × 4.7), dome tent, collapsed (3.1 × 1.4 × 2.9), A-frame tent, torn (2.7 × 1.5 × 2.7), tarp shelter (4.2 × 2.0 × 3.9), stick lean-to (2.9 × 1.8 × 1.9), trail shelter, collapsed (4.4 × 2.5 × 3.6), picnic shelter roof (4.4 × 3.7 × 3.6), picnic table, collapsed (4.1 × 1.5 × 3.2), box blind (1.6 × 4.6 × 1.6), ladder deer stand (1.2 × 4.7 × 1.2).
- **XL:** old ranger station (7.0 × 6.0 × 5.6).
- **M:** clothesline, cold fire pit, cooler, picnic table, spilled backpack, trail marker post, hammock, carved warning, note on post, journal on stump, scratched tree face, toys in a row, "Dana says".
- **S:** wind chime, dead lantern, teddy bear, camp chair, dropped pack, hidden tin, supply crate, cracked mirror, logbook, torn map, "voice in the trees".
- **People lane:** empty husk, seated figure, sleeper, scattered remains.

The trial already has a red tent, tarp, camp chairs, cooler, crate, backpack, boots, clothesline, lantern and tower that can serve as a base.

**For rings 2 to 5, later:** wall tents, mess tarp, flagpole and boots (scout camp); fire lookout tower; sunken cabin (2 kinds); root cellar (2 kinds) and wheelbarrow; headstones and iron fence; church nave, pews and bell; bone cairn and antler totem; drowned mill, farmhouse, Hollowman's lair.
