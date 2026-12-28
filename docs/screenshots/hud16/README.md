# The 16 HUD states (#393): the stack #300, #340, #343 and #397

**The four PRs pass or fail as one stack.** They merge one after another, in order: #300, then #340, then #343, then #397. Each is stacked on the one before it, so each PR's diff is only its own issue. These pictures are of the whole stack together. The README beside each PR's name (`README-300.md`, `README-340.md`, `README-343.md`, `README-397.md`) lists what in the pictures is that PR's work.

## What was shot, and from which commit

- **Heads.** #300 `b91726c4`, #340 `8c6a588c`, #343 `1ad3b497`, #397 `4a5e1dba` (the stack top: it contains the other three; the commit that adds these pictures sits on it and changes no code).
- **The new look.** The stack was joined locally with the owner's playable build, `5643c4bb` (issue-393-playable-build: the new-look forest, creatures on, the always-on frame counter). The joins are local merge commits only and were never pushed.
- **Joins.** Fixes went into #397 during the shoot, so the frames come from four joins. Each is `5643c4bb` merged with the #397 commit named:

| Join       | #397 commit | Frames                                                                              |
| ---------- | ----------- | ----------------------------------------------------------------------------------- |
| `08e44c8c` | `57430572`  | 02 upright, 11 (dawn)                                                               |
| `c32333fb` | `5bc50ebd`  | 01 upright and sideways, 06                                                         |
| `9e756d21` | `249f457b`  | 04, 07, 08, 10 upright and sideways, 12 left and right, 14 upright and sideways, 15 |
| `f2901719` | `a64de20f`  | 12 top right (night)                                                                |

- **What the later #397 commits change, and why the older frames still stand:**
  - `5bc50ebd`: an edge marker keeps clear of the HUD cards (clock, health, top buttons, guide line), and the guide text wraps into balanced lines. Frames 02 and 11 predate it. Neither has a marker on an edge near a card, and both guide lines fit on one line.
  - `249f457b`: an edge marker keeps clear of the local player. Frames 01, 02, 06 and 11 have no marker on an edge near the player.
  - `a64de20f`: a marker that slides onto the bottom edge turns its label up. In 14 upright, the camp fire marker is on the bottom edge with its label above, which was already the case there: the marker did not slide onto that edge. The other frames have no labelled marker on the bottom edge.
  - `4a5e1dba`: a new guide step names its target from its first frame. Before it, the words read "the container" for one drawn frame. No still frame shows that frame.
- **Viewport.** iPhone 13 size at DPR 3: 390x844 upright, 844x390 sideways. Real touch input through CDP, the real touch HUD, quality `medium`, dynamic resolution off.
- **Night frames** use the game's real lights, with no `?stats=1` and no lifted exposure.
- **The bottom strip** "0 fps MEDIUM · scale 1.00" is the owner build's always-on frame counter (#393). It reads 0 because a DPR 3 frame in software rendering (swiftshader) takes over a second. That is also why game time ran on while a frame was drawn: twice a roaming foe killed the idle player before a picture was taken, and those runs were shot again.
- **One capture-only change:** in frame 08, the 20 s timer on the waking card was lengthened inside the capture page. A single DPR 3 frame takes longer than 20 s, so the card would otherwise be gone before it was drawn. The game is not changed.
- Every picture was opened and checked before it was sent.

## The frames

| #   | Frame                                    | State                                                                                                                                                                                                                                                                    |
| --- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `01-spawn-guide-walk-upright-day`        | First step, "Walk with the left thumb, drag on the right to look", on two balanced lines. The camp fire tag reads "Camp fire / 12 min left", the time on a line of its own. FEED is lit.                                                                                 |
| 2   | `01-spawn-guide-walk-sideways-day`       | The same step, sideways, on one line.                                                                                                                                                                                                                                    |
| 3   | `02-guide-search-marker-upright-day`     | "Search the supply crate, pick up what falls out". The guide marker reads SUPPLY CRATE 6 m and stands on the crate. The words and the marker name the same thing.                                                                                                        |
| 4   | `04-fire-tag-feed-armed-upright-day`     | Armed at the fire: "The fire dies soon after dark: feed it 3 wood, press Use by it", "Camp fire / 11 min left", the armed arc (FEED, DODGE, ATTACK).                                                                                                                     |
| 5   | `06-fire-out-cold-upright-night`         | The fire has gone out on its own (+837 s, fuel 0): "Fire out: no safety. Add wood, then light it with a torch".                                                                                                                                                          |
| 6   | `07-going-down-upright-day`              | Going down: health 0, "You're down 0:20", "Nobody can reach you…". The touch buttons are gone, apart from the stick and LIGHT.                                                                                                                                           |
| 7   | `08-waking-your-pack-upright-day`        | The waking card, "Your gear is in your pack where you fell. Follow the marker to get it back.", and YOUR PACK 66 m on screen, below the card.                                                                                                                            |
| 8   | `10-fight-attack-upright-day`            | A fight, upright: health 62 with the hit notch, the downed row "Sparring teen 8:31 50 m", the fight cluster (GATHER, JUMP, BLOCK, DODGE, ATTACK), two foes, the downed teen's ring on the bottom edge.                                                                   |
| 9   | `10-fight-attack-sideways-day`           | The same fight, sideways: health 53, the downed row, the hit-direction arrow at the top, the cluster round ATTACK.                                                                                                                                                       |
| 10  | `15-roaming-foe-fight-sideways-day`      | A roaming foe (not the sparring ground) attacks: health 92, BLOCK, DODGE and ATTACK up, and the guide stepped aside (no hint in a fight).                                                                                                                                |
| 11  | `11-pack-beside-foe-sideways-dawn`       | Dawn (0:14 until day), sideways, real lights: YOUR PACK 2 m beside the player, with a foe right there at the pack, the fight cluster up and health 58.                                                                                                                   |
| 12  | `12-edge-marker-right-upright-day`       | Right edge: SUPPLY CRATE 4 m between LIGHT and the top buttons, clear of all of them.                                                                                                                                                                                    |
| 13  | `12-edge-marker-left-upright-day`        | Left edge: the marker sits above the player, clear of the pack (before `249f457b` its label lay across it).                                                                                                                                                              |
| 14  | `12-edge-marker-top-right-upright-night` | The top-right corner, Night 1, real lights: YOUR PACK 27 m slid down the right edge to just under MENU, label below the disc, clear of the top buttons, the clock and LIGHT. The player had been killed and woken at camp during the slow run, hence night and the pack. |
| 15  | `14-night-light-on-upright`              | Night, light on, upright: "At night stay in the fire's light; feed it wood if you have some" on two balanced lines. Health 18, red. **The bottom edge:** CAMP FIRE 47 m, label above the disc.                                                                           |
| 16  | `14-night-light-on-sideways`             | Night, light on, sideways: the same step on one line, YOUR PACK 17 m on screen, CAMP FIRE 16 m on the bottom left, the Cooler tag and SEARCH on Use.                                                                                                                     |

**Edges.** Left (13), right (12), the top-right corner (14) and the bottom (15). There is no still with a disc along the middle of the top edge. At under 1 fps, three tries ran 10 to 20 minutes each and did not catch one before the run ended. The top edge is covered by the e2e `edge-marker-clear.spec.ts`: upright, looking down, the crate's marker must leave by the top edge (asserted), and none of its parts may lie under a card or button or off screen (0 in 60 steps, all four sweeps).

## Fire texts

The guide's fire lines come from content (`packages/content/src/defs/guide-step/06-fire.ts` to `08-fire-out.ts`):

- "The fire dies soon after dark: feed it 3 wood, press Use by it": frame 4.
- "At night stay in the fire's light; feed it wood if you have some": frames 16 and 17.
- "Fire out: no safety. Add wood, then light it with a torch": frame 5.
- "Fire out, embers still warm: add wood now to relight it": not shown. The owner build's sim at `5643c4bb` sends no embers time (`embersLeft`), so the guide goes straight to the cold line.
- "Fire out: no safety or healing. Add wood, light it with a torch": not shown. That is the line for presets where the fire heals; the playable build's fire does not.

The fire's own tag gives its time left on a line of its own on a phone ("Camp fire / 12 min left", frames 1 and 4).

## Faults found while shooting, fixed in #397

| Commit     | Fault                                                                                                                    | Test                                                                                                                                  |
| ---------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `5bc50ebd` | Top edge: YOUR PACK's distance slid under the clock card. A word stood alone on the guide's second line.                 | The edge e2e sweeps again looking down and checks each marker against the cards: 18 overlaps before, 0 of 60 after.                   |
| `249f457b` | Left edge: the label lay across the player's pack.                                                                       | Unit test, player against the left edge: fails before, passes after.                                                                  |
| `a64de20f` | A marker that slid round the corner onto the bottom edge kept its label below the disc, off the screen.                  | The edge e2e checks each disc and label is whole on screen: before, 1 off-screen upright and 4 sideways; after, 0 in all four sweeps. |
| `4a5e1dba` | At dawn, back to the search step, the words read "the container" for one drawn frame before the marker chose the cooler. | Unit test: setting the step alone names the cooler. Fails before, passes after.                                                       |

**The guide line blank for about 90 s before the fire went out** is by design. Logged at DPR 1: from +754 s night foes come within 12 m (down to 1–2 m), and the guide steps aside under "no hint in a fight". It comes back at +845 s, once they are more than 25 m away.
