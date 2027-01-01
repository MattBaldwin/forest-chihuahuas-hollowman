# Project Bible — Forest Chihuahuas: Hollowman

> Source idea: MattBaldwin/ideas#2. This file is the immutable source of truth for the project. It changes only through a human-approved discussion issue.

## What This Is

*Forest Chihuahuas: Hollowman* is a browser-based, third-person, real-time **co-op survival horror game** for 1–10 players. It is the 18+ sequel to *Forest Chihuahuas: The Yard Defender*. Players are stranded at an abandoned campsite in a forest ruled by **the Hollowman**. By day they explore rings of increasingly dangerous forest. They gather, loot, craft, fight and recruit **Forest Chihuahuas**: fierce ancient guardians who join a party of up to 4 and grant powers while they stay. By night players defend a shared camp that grows from a battered tent and a small fire into a haunted cabin with a roaring fireplace. Every upgrade brings a twist that can undo it.

The game is won by defeating the Hollowman in the heart of the forest. It then ends with a peaceful dawn walk out of the forest and a goodbye to the chihuahuas, who stay behind at the forest's edge.

Two modes:
- **Multiplayer co-op:** shareable 6-character game codes, about 2-hour sessions, ephemeral.
- **Single player:** story-driven, about 8–12 hours, 3 save slots.

## What This Is NOT

- **Not PvP.** Co-op only in v1. The design must not make PvP impossible later, but nothing PvP is built.
- **Not a single HTML file**, and not a port of the prequel. No prequel code is reused.
- **Not an app-store install.** The game runs in the browser. It is **mobile-first** (amended by #216): the primary platform is the phone browser (iOS Safari and Chrome on iOS, both WebKit, on iPhone 12 or newer, plus Android Chrome), and desktop browsers (current Chrome, Edge, Firefox, Safari) stay fully supported. Touch controls are a v1 requirement.
- **No accounts, logins, server-side database, payments, ads, or player-identifying analytics** in v1.
- **No voice chat** (text chat and pings only). **No voice acting** in v1: text dialogue plus vocal sounds such as barks, growls and whispers.
- **No sexual content.**
- **Not retro/PS1 and not photoreal.** The art style is stylized dark 3D.
- **No persistence for multiplayer sessions.** A multiplayer game cannot be saved.
- **No modding or user-generated content tooling** in v1. Content is data-driven internally only.
- **No permadeath for chihuahuas.** A taken chihuahua can be recovered through purification.

## Core Architecture Decisions

| Area | Decision | Rationale |
|---|---|---|
| Language | TypeScript, `strict: true`, everywhere | One type system across client, server and simulation; protocol types are shared, not duplicated |
| Repo layout | pnpm workspaces + Turborepo monorepo: `apps/client`, `apps/server`, `packages/{sim,content,protocol,worldgen,shared}`, `tools/`, `tests/e2e/`, `docs/` | Clear boundaries between rendering, simulation, networking, content and UI; cached incremental builds |
| Simulation | `packages/sim` is a **framework-free, render-free, deterministic-per-seed** ECS simulation. It is the only place game rules live | The **same sim** runs inside the Colyseus room (multiplayer) and inside a **Web Worker** (single player, offline-capable). One rule set, testable headlessly |
| ECS | `bitecs` or `miniplex`, chosen in Issue #6 and recorded in `docs/adr/0001-ecs.md` | Data-oriented entities scale to 10 players + 40 chihuahuas + enemies |
| Rendering | Three.js (WebGL2), imperative, + pmndrs `postprocessing` | Mature, performant, full control over the frame loop. A WebGPU renderer is optional behind a flag |
| UI | React DOM overlay above the canvas, for menus, HUD, inventory, lobby and builder only | Fast UI iteration without coupling game logic to React |
| Physics | Rapier (WASM), used by the sim on server and client | Deterministic-enough character controller and colliders, running in both places |
| Networking | Node.js + Colyseus over WebSockets. **Server-authoritative.** Server tick 20 Hz. Client-side prediction + reconciliation for the local player; snapshot interpolation for remote entities | Rooms map 1:1 to game codes; built-in reconnection; clients cannot cheat damage, loot or progress |
| Transport abstraction | The client talks to a `GameTransport` interface with two implementations: `ColyseusTransport` (multiplayer) and `WorkerTransport` (single player) | Single player and multiplayer share every client system |
| Content | All game content (chihuahuas, items, recipes, enemies, zones, camp tiers, twists, structures, scares, dialogue, loot tables) is typed data in `packages/content`, validated with **zod** at build and test time | Adding content never requires changing system code |
| World | Seeded procedural generation in `packages/worldgen`, laid out as 5 concentric zone rings around camp, with hand-authored landmark set-pieces placed by the generator | Replayable; one seed shared by all players in a room; reproducible bugs |
| Randomness | Seeded RNG from `packages/shared`. **`Math.random()` is banned in sim/worldgen** (lint rule) | Reproducibility and debugging |
| Assets | glTF/GLB with Meshopt or Draco compression, KTX2 textures, Opus/OGG audio with AAC fallback. Streamed per zone. Licenses recorded in `ASSETS.md` | Meets the load budget; legal clarity; art can be swapped without code changes |
| Persistence | Single player: IndexedDB (3 slots, versioned save schema). Multiplayer: server memory only | No backend database needed in v1 |
| Audio | Web Audio API with HRTF spatial panning. **Sound direction (owner decision):** realistic, grounded horror sound design built from recorded foley and ambience, processed for dread. Never retro, chiptune or synthesized arcade-style sounds: the prequel's sound is not the reference. See `docs/design/audio-direction.md` | Directional growls and whispers are core to the horror; realistic sound sells the fear |
| Testing | Vitest (sim, content, worldgen, server); Playwright (e2e, including two-client multiplayer) | Rules are tested without rendering |
| Hosting | **AWS Lightsail** (owner decision): a dedicated Ubuntu 24.04 instance (2 GB plan to start, Ohio `us-east-2`) running Docker Compose. Caddy serves the static client with automatic Let's Encrypt HTTPS and proxies WebSocket traffic to the Colyseus server. Domain `hollowman.pumpkinpatchgames.com` (GoDaddy DNS). Deploys from GitHub Actions: images go to GHCR, then an SSH deploy script with health check and automatic rollback. Modeled on Heartpatch's setup (`MattBaldwin/heartpatch`: `infra/`, `docs/DEPLOY.md`). Never shares a server with Heartpatch. A CDN (CloudFront) in front of static assets can be added later without changing the game | One AWS account and bill the owner already runs; proven runbook; fixed monthly cost; no database needed in v1 |
| CI | GitHub Actions: lint, typecheck, unit tests, build, Playwright smoke | Every PR is verified |
| Generated dialogue (amended by #227) | The Hollowman's text-chat infiltration (multiplayer only) uses the Claude API. Only `apps/server` calls it, with a key from the environment (never in the repo or the client). The sim decides when he speaks and how far his story has progressed. The server adapter only writes the words, validates them, and falls back to content-defined lines if the API is slow, failing or not configured. While the feature is on, recent room chat (display names and text, nothing else) is sent to the API. The game's privacy notice says so (owner decision, 2026-12-24: no in-lobby notice), and the host can turn it off. He stays in the fiction: no real-world facts about players, and he goes silent if a player shows real distress | Replies that react to what players actually say, which fixed lines can't do |

### Game structure

- **Loop:** `DAY → DUSK → NIGHT → DAWN → DAY`. Multiplayer Standard targets: Day ~7 min, Dusk ~2 min, Night ~4 min, Dawn ~30 s, about 8 days plus the final assault, about 2 hours in total. Session lengths: Short (~75 min), Standard (~2 h), Long (~3 h). Single player: longer days, 25–35 nights, story chapters.
- **Rarity scale** (shared by chihuahuas and gear): `NORMAL`, `UNCOMMON`, `RARE`, `EPIC`, `LEGENDARY`.
- **Zone rings:**

  | Ring | Zone | Difficulty | Chihuahua rarity | Loot |
  |---|---|---|---|---|
  | 1 | Campground Edge | Easy | Normal | Normal |
  | 2 | Whispering Pines | Medium | Normal–Uncommon | Uncommon |
  | 3 | Drowned Hollow | Hard | Uncommon–Rare | Rare |
  | 4 | The Bone Orchard | Very hard | Rare–Epic | Epic |
  | 5 | Hollowheart (the Hollowman's lair) | Extreme | Epic–Legendary | Legendary |

- **Forest composition (owner decision, amended 2026-12-24):** a rich, vibrant mixed North American forest to explore, not conifers alone and not a fog-bound ruin. Conifers (pine, hemlock, spruce) grow alongside hardwoods (oak, maple, beech, birch) and the occasional dead snag, over layered undergrowth: ferns, saplings, moss, mushrooms, fallen logs and streams. The season is **lush late summer**: deep green canopies, heavy undergrowth and ferns, and a forest floor of moss, old leaf litter and fallen wood. Daytime air is clear, with sunlight falling in shafts through the canopy. **Dread comes from the dark places, the creatures, and the buildings and hollowed campsites players find**, not from blanket fog: deep shade under dense canopy, black thickets, ravines, cave mouths and treelines the eye can't get into. Fog is a local effect only: low mist in hollows and over water, around the Hollowman, and at night. Each zone's species mix and palette is content data. **The forest decays with distance from camp:** Campground Edge is the most alive, and each ring outward is darker, sparser and more withered, until The Bone Orchard is grey and dead, so walking outward reads as walking into the Hollowman's influence. Whispering Pines leans conifer but stays mixed. Canopies and limbs give creatures places to perch and be glimpsed in the branches.
- **Exploration variety.** The forest must **never feel repetitive or boring**. Every ring mixes varied terrain and things to find:
  - **Terrain features:** streams and rivers to cross (wading, stepping stones, fallen-log bridges), gullies and ravines to traverse, ridges, rock outcrops, bogs, deadfall.
  - **Hollowed campsites:** other abandoned campsites whose occupants were completely hollowed. Each is assembled from modular parts, so no two look the same, and each carries environmental storytelling, loot and scare hooks.
  - **Random encounters:** roaming enemies, ambushes at chokepoints (crossings, gully floors) and encounter events, all weighted by zone and paced so they never repeat back to back.

  Generation enforces anti-repetition rules: minimum spacing between same-type points of interest, no repeated variant of a hollowed campsite within a session, and a mix of feature types along any route out of camp.
- **Camp tiers.** Shared camp; every upgrade adds a twist:

  | Tier | Camp | Twist |
  |---|---|---|
  | 1 | Battered tent + small fire | Fuel burns fast; a dead fire leaves the camp open |
  | 2 | Patched tent + stone fire ring | Grave-cairn stones: the Hollowed pull stones back, and each lost stone shrinks the light radius |
  | 3 | Lean-to + supply cache | Snot Meat raids the cache for fuel and loot |
  | 4 | Palisade + watchtower | Blind spots let Bark Skins hide outside; the tower draws Needle Crows |
  | 5 | Haunted ranger cabin + roaring fireplace | Rooms go dark as the hearth burns low; the Hollowman speaks through the walls; sleepers wake as Hollowed if the hearth fails |
  | 6 | Signal beacon | Lighting it declares war: the biggest siege, then the lair opens |

  Side structures (workbench, forge, smokehouse, kennel, wards, traps) follow the same benefit-plus-twist pattern. Environmental modifiers (rain, fog, new moon, wind) stack with twists.
- **Mark:** hostile daytime encounters raise a player's Mark; at night, marked enemies converge on camp. More Mark means a harder night and better rewards.
- **Campfire rule:** the Hollowman and his minions **cannot enter firelight**. The light radius is driven by the fire's fuel and tier. Fighting outside the light at night gives more XP and rarer loot.
  - **The strong kind (owner, #482):** "only really strong monsters can rush into the firelight". A rare, strong kind may break the rule, announced, one at a time and never on the first night: one hard strike, then out again, burning. Common minions never enter, and the Hollowman never does.
- **Chihuahuas:** each has a type, rarity, role (`GUARDIAN`, `STRIKER`, `WARDEN`, `SCOUT`, `KEEPER`), a passive party upgrade, an active ability, a camp job, crafting unlocks, a player-given name, a level/bond, and equipment slots (collar, harness, charm; the number of slots scales with rarity). There are at least 15 types across all rarities. Returning types: Standard, Mohawk, Elder. **Max 4 per player party.** Passives apply only while the chihuahua is in the party. **Pack Bond** gives stacking bonuses for diverse roles and types. A chihuahua that is knocked out and not revived by dawn is **taken** and can reappear as a Hollowed chihuahua that can be purified and recruited again.
- **Players:** customizable humans. About 8 presets plus a builder. Age bands: `TEEN` (13–17), `YOUNG_ADULT`, `ADULT`, `MIDDLE_AGED`, `ELDERLY`. No classes. Slots: head, body, hands, feet, main hand, off hand, trinket ×2. **Male and female body options** (owner decision): every hairstyle, and every other appearance option, is available on either body, with nothing locked or filtered by body. Skin tones cover a broad, inclusive range. The flashlight is **held in the player's hand**, and its beam is clean, with no moving speckles or "dancing" lights inside it.
- **Gear progression:** improvised → crafted → forged → relic, each in any rarity. Items are found or crafted. Recipes depend on camp structures and on the chihuahuas in the party.
- **Combat:** real-time third-person. Light attack, heavy attack, block/parry, dodge, stamina, aimed ranged attacks, throwables (including the marshmallow lure). Light and fire are weapons. XP and levels for players and chihuahuas.
- **Downed and death:** teammates or chihuahuas can revive a downed player, who keeps all their gear and items. If nobody does in time, they respawn at camp at once, and their equipped gear and carried items stay where they fell, in one pack they can go back for. A multiplayer team wipe means everyone respawns at camp at dawn, with the same pack left behind, and Mark carries over. Single player respawns at camp the same way; the save is never deleted. (Owner decision, 2026-12-24, #42: "Team members can revive you and you keep your gear and items, if no one revives you then you respawn back at camp but you've lost your gear." Then: "You can go back for it.")

### Lore and cast

- **Tone:** mature horror and suspense, **rated 18+** (PEGI 18; the top end of ESRB M). Blood and gore are in scope and encouraged where they serve the horror. The chihuahuas' clipped **ALL CAPS** voice is the warm thread in a frightening world ("THE HOLLOW ONE WALKS TONIGHT." / "STAY IN THE LIGHT.").
- **Forest Chihuahuas:** ancient, fierce guardians, not pets. They are **1.4 times real-life chihuahua size** (about 28–35 cm at the shoulder; owner decision, 2026-12-25), so their faces read at play distance on a phone. They are still tiny next to a person: their fierceness comes from glowing eyes, big ears, posture and voice, not from scale. They must be earned: through an offering (marshmallows), a trial, or purification.
- **The Hollowman:** tall and gaunt, with a dark, hollow chest cavity of dead leaves and roots where the heart should be, a face like a split-bark mask, and small cold eyes that are his only point of light. No chest glow: he reads as a silhouette. He must read as **menacing**: towering, stooped and predatory, with over-long limbs and fingers, perfectly still between jerks. He moves in stop-motion jerks and hollows people who stay too long. He cannot enter firelight. He stalks the edge of camp more boldly each night, speaks through the dark (and through the cabin walls), and is fought in Hollowheart.
- **Snot Meat** (minion): greasy thief serving the Hollowman. He steals fuel, marshmallows and stored loot. **He moves only when no player is looking at him**: forward-cone dot-product check plus on-screen test, against every connected player.
- **George:** a ghostly, flickering boy at the treeline and in deep zones. He gives cryptic warnings and hints. His fate is implied (partly hollowed) and **never explained**. He appears one last time in the ending.
- **Minions:** the Hollowed (shamble, then sprint), Bark Skins (look like trees and move when unseen), Rattlers (twisted toys in shrieking packs), Needle Crows (drop from the canopy), Snot Meat, and Hollowed Chihuahuas (can be purified).
- **Ending:** the Hollowman falls → dawn and the forest heals → a playable peaceful walk with the party (all players together in multiplayer) → George's last appearance → goodbye at the forest's edge, where each named chihuahua gets a moment → the players leave and the chihuahuas stay → credits.

### Fear

A per-player **Scare Director** paces scares from a data-driven catalog. It tracks a tension model, cooldowns and recent history, and never plays the same scare back to back. Categories:
- **Audio:** spatial growls, whispers, snapping branches, the player's own character name called from the trees.
- **Jump scares:** something drops in front of the camera with a scream; faces at windows.
- **Environmental:** figures that vanish, toys placed along a path, trees that weren't there before.
- **Stalking:** Bark Skins, Snot Meat, the Hollowman.

A **Dread** meter builds with isolation, darkness and scares, and drives visual and audio distortion. Chihuahuas and fire reduce it. In multiplayer, many scares are local to one player. Comfort options all default to **off**: photosensitivity-safe mode, lower jump-scare volume, reduced gore, subtitles.

## Non-Negotiables

1. **Third-person over-the-shoulder camera** with camera collision and an aim mode. Stylized 3D art direction (amended 2026-12-24): a rich, lush late-summer forest by day, made threatening through deep shade, dark places, creatures and hollowed sites; by night, warm firelight against cold moonlight, flashlight cones and local fog. Film grain and grading stay, but grading doesn't wash the day out to grey.
2. **Game rules live only in `packages/sim`.** No game logic in React components, Three.js render code, or Colyseus room handlers (rooms are thin adapters).
3. **Server-authoritative multiplayer.** Clients send inputs and intents only. The server decides damage, loot, inventory, progression, recruitment and camp state.
4. **Content is data.** Adding a chihuahua, item, enemy, scare, recipe, structure or twist must need only a `packages/content` definition plus assets. If a feature needs a new kind of behavior, add a generic, data-parameterized system, never a special case keyed on a content ID.
5. **Limits:** 1–10 players per room (reject the 11th with a clear message); max 4 chihuahuas per player party. Constants live in `packages/protocol`.
6. **Game codes:** 6 characters from the alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O/1/I/L). Share link format: `/join/{CODE}`. Reconnect window: 3 minutes. Late join: allowed until the end of Night 2 by default, and the host can disable it.
7. **Seeded RNG only** in sim and worldgen. `Math.random` is lint-banned there.
8. **18+ rating with the teen gore rule.** Blood and gore are in scope. **Teen (`TEEN` age band) player characters are never shown with graphic gore or dismemberment.** Their downed and death states use non-graphic treatment (cut-away or fade, light spatter at most). The rule is driven by a content-defined gore policy per age band, not special-cased in rendering. First launch shows an 18+ content warning and age confirmation. No sexual content.
9. **Performance budgets:**
   - 60 fps at 1080p on Medium on an Apple M1 / Intel Iris Xe class laptop.
   - 30 fps or better on Low with 10 players + 40 chihuahuas + enemies.
   - 30 fps on an iPhone 12-class phone on the touch default preset with 10 players + 40 chihuahuas + enemies, using dynamic resolution (#216).
   - Quality presets: Low, Medium, High, Ultra.
10. **Network budget:** 20 Hz tick, under 40 kbps average downstream per client, playable at 150 ms latency.
11. **Load budget:** main menu interactive in under 5 s on broadband; under 20 MB downloaded before the first playable moment; zone assets streamed after that.
12. **Licensing:** every third-party asset is license-compatible and recorded in `ASSETS.md` (source, author, license, URL). Start with CC0 assets and placeholders.
13. **No secrets in the repo.** Configuration comes from environment variables with a documented `.env.example`.
14. **Naming conventions:**
    - Code: `PascalCase` types and classes, `camelCase` functions and variables, `SCREAMING_SNAKE_CASE` constants and enum-like string unions.
    - Content IDs: `kebab-case` (e.g., `chihuahua.mohawk`, `item.crossbow-rusty`).
    - Phases: `DAY`, `DUSK`, `NIGHT`, `DAWN`.
    - Rarities and roles: as listed above.
    - Packages are scoped `@fch/*`.
15. **Lore integrity:** chihuahuas speak in ALL CAPS, short and clipped. Snot Meat keeps the look-to-freeze mechanic. George's fate is never explained. The ending is the farewell at the forest's edge.
16. **Exploration must never feel repetitive or boring.** Varied terrain to cross and traverse (streams, gullies), hollowed campsites built from modular variants, and random encounters are required in every zone ring, and anti-repetition rules are enforced in worldgen and encounter spawning.
17. **Phone first** (#216). Every visible feature is designed and reviewed on a phone first, in the real game at gameplay camera distance (see `docs/design/visual-quality-bar.md`). A WebKit render check runs on every pull request.
18. **Every architectural deviation** from this bible requires a discussion issue that a human approves first.

## Success Criteria

- [ ] A player can open the game URL in a phone or desktop browser and reach the main menu without installing anything.
- [ ] A player on an iPhone can play a full day/night cycle using only touch controls.
- [ ] A player can create a character from a preset or the builder (age from teen to elderly, body, skin, face, hair, clothing) and see it in third person.
- [ ] Teen player characters never show graphic gore when downed or killed; adult characters and enemies do.
- [ ] A player can host a multiplayer game, get a 6-character code and share link, and up to 9 others can join with it. An 11th player is rejected with a clear message.
- [ ] Players in the same room share one camp, fire and stash, and can explore different parts of the forest at the same time.
- [ ] A dropped player can reconnect within 3 minutes and keep their character, party and inventory.
- [ ] The Day → Dusk → Night → Dawn loop runs, and a Standard-length multiplayer session can be beaten in about 2 hours (±20 minutes) by a competent group.
- [ ] Single player supports 3 save slots, autosaves at dawn, and can be resumed after closing the browser.
- [ ] The camp progresses through all 6 tiers (tent and small fire → haunted cabin and fireplace → signal beacon). Each tier adds its twist, and a group that ignores a twist can lose that tier's benefit.
- [ ] The forest has at least 5 zone rings, with difficulty, loot rarity and chihuahua rarity rising with distance from camp.
- [ ] Players can encounter, recruit, name, equip and dismiss chihuahuas, with a limit of 4 per party. At least 15 chihuahua types across all 5 rarities, with distinct roles, passives, actives and camp jobs.
- [ ] A chihuahua's upgrades apply only while it is in the party, and diverse parties get a measurable Pack Bond bonus.
- [ ] Players can find and craft weapons and armor from improvised to relic tier, across all 5 rarities. Some recipes are craftable only with certain chihuahuas in the party.
- [ ] Combat is real time (melee, ranged, block, dodge, stamina), with chihuahuas fighting alongside the player.
- [ ] Enemies angered by day (Mark) show up at camp that night. The fire keeps the Hollowman and minions out, and fighting outside the fire gives more XP and rarer loot.
- [ ] The Scare Director produces audio, jump-scare, environmental and stalking scares at a steady pace, without the same scare repeating back to back. Playtesters describe the game as scary.
- [ ] Snot Meat freezes when any player looks at him and moves when no one does.
- [ ] Defeating the Hollowman triggers the playable dawn walk and the chihuahua goodbye at the forest's edge, in both modes.
- [ ] Meets the stated performance, network and load budgets on the reference hardware (verified with a documented perf test).
- [ ] Adding a new chihuahua, item or scare takes only a content definition and assets, with no system code changes. This is shown in a docs walkthrough.
- [ ] CI runs lint, typecheck, unit tests and a Playwright multiplayer smoke test (two clients join one code) on every PR.
