# Test starts: keeping the scenarios current

Test starts (#306) let the owner and the agents play the game at three stages without playing up
to them: **From scratch** (a new game), **Midway** and **Endgame**. One more shows a single moment
instead of a stage: **Failing flashlight** (#380) is a new game at night with a minute of
flashlight left, to see and hear it falter and die. They are under Single Player
→ **Test starts** in builds that have the test kit: dev, the end-to-end build, and the Pages
preview (`VITE_TEST_KIT=on`). A production build doesn't include them
(`apps/client/scripts/check-bundle.mjs` fails the build if it does), and the game server never
reads one from a client.

A scenario is only useful if it shows what exists now. **An issue that adds a system or content a
player builds up over a game also updates the scenarios, in the same pull request.**

## How it fits together

| Piece                    | Where                                                                  | What it does                                                                                                                                                                                                                   |
| ------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `start-scenario` content | `packages/content/src/defs/start-scenario/*.ts`                        | One file per scenario: name, one-line description, menu order, day and phase, where the player starts, level (and XP), gear, pack, stash, flashlight charge.                                                                   |
| Validation               | `packages/content/src/types/start-scenario.ts` (`checkStartScenarios`) | Rejects what the game can't build, at `pnpm content:validate`: a level past the curve, XP outside the level, gear that isn't player gear, more items than slots of a kind, a two-handed weapon with an off-hand item.          |
| The described state      | `packages/sim/src/start/start-state.ts` (`GameStartState`)             | Plain JSON: the game (day, phase, stash) and each player (XP, gear, pack, charge, place). `startStateForScenario` builds one from a scenario. Single-player saves (#88) build one from a save.                                 |
| Applying it              | `createSim({ start })` in `packages/sim/src/sim.ts`                    | The normal rules, never a shortcut: XP is awarded (levels and perks follow), gear is given and put on with the `EQUIP` intent, items stack as pickups do, the stash fills as a deposit would. A state that doesn't fit throws. |
| Where the player stands  | `packages/sim/src/start/start-spot.ts`                                 | A dry, gentle, clear point on a trail (trails run from camp through every ring), in the zone's ring or by the landmark. Tested over many seeds.                                                                                |
| Launch                   | `apps/client/src/net/create-transport.ts` → the sim worker             | The menu (or `?start=midway` in a test build) names the scenario; the worker looks it up and creates the game from it.                                                                                                         |

## When your issue adds something

1. **New content of an existing kind** (a better weapon, armour, a new consumable): if it is
   the best of its kind for that stage, put it in `equipped`, `inventory` or `stash` of
   `midway.ts` and `endgame.ts`. Leave `scratch.ts` alone: it is always exactly a new game.
2. **A new system a player builds up** (crafting #307, party and recruitment, camp tiers, the
   Mark, discoveries, loot #37):
   - Add an **optional** field to the `start-scenario` type, defaulting to "as in a new game".
     Never rename or change an existing field (shared contract; see CLAUDE.md).
   - Add the matching optional field to `GameStartState` (or `PlayerStartState`), and fill it
     in `scenarioStartState`.
   - Apply it in `createSim` through the system's own actions or intents, the way a player would
     get there. If the system has no action for it yet, add one (like the stash's `put`), and
     raise its events as usual.
   - Add a validation rule to `checkStartScenarios` for any combination the system can't build.
   - Set the field in `midway.ts` and `endgame.ts` to what a player at that stage would have.
3. **Tests:** `packages/sim/tests/start-state.test.ts` already checks that scratch matches a new
   game, that every scenario applies whole, and that the player starts on reachable dry ground
   over many seeds. Add an assertion that your field came through the rules, and a rejection
   case to `packages/content/tests/start-scenarios.test.ts` for your validation rule.
4. **A new stage** is a new file in `defs/start-scenario/` with the next `order`. The menu lists
   every scenario in content, so no client change is needed.

**The crew (#465):** `crew` lists each member with the name it already answers to. Those names
pass the party's own name rules at the start, and no naming prompt opens for them. Until the crew
in the world is reviewed, `startStateForScenario(…, { crew: true })` gives the crew only to a game
that asks for one (`?crew=on`), so the menu's starts are unchanged.

Run `pnpm content:index` after adding a file, then `pnpm content:validate`.
