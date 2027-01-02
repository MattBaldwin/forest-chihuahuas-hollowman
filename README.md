# Forest Chihuahuas: Hollowman

[![CI](https://github.com/MattBaldwin/forest-chihuahuas-hollowman/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/MattBaldwin/forest-chihuahuas-hollowman/actions/workflows/ci.yml)

A browser-based, third-person co-op survival horror game for 1–10 players (rated 18+). It is the sequel to _Forest Chihuahuas: The Yard Defender_.

Survive the forest. Build the camp. Earn the chihuahuas. Defeat the Hollowman.

> Status: early foundation work. See [`bible.md`](bible.md) for the project's source of truth and the repository's issues for the build plan.

## Prerequisites

- **Node.js 22 LTS** (`.nvmrc` pins it; run `nvm use`). `engines` accepts Node 22.12+ and 24.
- **pnpm 10** (`corepack enable` picks up the version pinned in `package.json` → `packageManager`).

## Getting started

```sh
corepack enable
pnpm install
pnpm build
pnpm test
```

## Root commands

All commands run through [Turborepo](https://turborepo.com), which caches results per package.

| Command           | What it does                                                       |
| ----------------- | ------------------------------------------------------------------ |
| `pnpm dev`        | Starts every package's dev task (client dev server, game server)   |
| `pnpm build`      | Builds every app and package (client: see **Client build output**) |
| `pnpm lint`       | ESLint in every package, then a Prettier check of the whole repo   |
| `pnpm typecheck`  | `tsc` with `strict: true` in every package, including tests        |
| `pnpm test`       | Vitest unit tests in every package                                 |
| `pnpm e2e`        | Playwright end-to-end tests (builds what it needs; see below)      |
| `pnpm perf:check` | Performance budget gates (render counters, bytes, sim tick)        |
| `pnpm format`     | Rewrites files with Prettier                                       |

Run a command in one package with a filter, for example `pnpm --filter @fch/sim test`.

### Client build output

`apps/client/dist` is the deployable client (#161, ADR 0025):

- Rapier's physics engine is one hashed file, `assets/rapier_wasm3d_bg-<hash>.wasm`, fetched once,
  compiled with `WebAssembly.compileStreaming` and shared with the sim worker. Serve `.wasm` as
  `application/wasm` (Caddy and GitHub Pages do); anything else still works, just without
  streaming compilation.
- Sourcemaps are `hidden` and moved to `apps/client/dist-sourcemaps/`, which is never deployed
  (`FCH_SOURCEMAPS=false` skips them).
- There is no `decoders/` folder any more: the Basis transcoder is a hashed asset and Draco is not
  shipped.
- The build ends with `scripts/check-bundle.mjs`, which fails if the WASM is missing or inlined
  into JS, or if Draco or `.map` files reach `dist`.

## Running the client

`pnpm dev` starts the Vite dev server at http://localhost:5173. Useful URL parameters:

| Parameter                           | Effect                                                                                                    |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `?quality=low\|medium\|high\|ultra` | Graphics preset (default `medium`, `low` without GPU acceleration)                                        |
| `?stats=1`                          | Show the stats overlay (toggle with **F3**)                                                               |
| `?bench=1`                          | Run the 60 s hands-free benchmark                                                                         |
| `?creatures=on`                     | Single player with creature spawning on (#46; off in every shipped game; dev, e2e, preview)               |
| `?chihuahuas=on`                    | Single player with wild chihuahua encounters on (#64; off in every shipped game; same builds)             |
| `?nightwaves=on&creatures=on`       | Single player with Mark and the night's wave on (#51; off in every shipped game; same builds)             |
| `?debug=gl`                         | Graphics diagnostics overlay (GPU, formats, errors, canvas colour)                                        |
| `?kit=1`                            | Single player starts with one of every item (dev, e2e and preview builds only)                            |
| `?kit=1&spawn=resource-node.<name>` | …and starts beside a node of that kind, e.g. `resource-node.fallen-hardwood`                              |
| `?spawn=chihuahua.<name>`           | Single player with a wild chihuahua of that type a few steps ahead, e.g. `chihuahua.standard`             |
| `?phase=night`                      | Single player starts Day 1 at that phase (`day`, `dusk`, `night`, `dawn`; same builds)                    |
| `?kit=1&loot=<seed>`                | …with that loot seed, so containers hold the same finds every run (#341; same builds)                     |
| `?spar=1`                           | Single player on the sparring ground: scripted fighters (dev and e2e builds)                              |
| `?spar=down`                        | …and the executioner downs you instead, under the real death rules (same builds)                          |
| `?start=midway`                     | Single player from a test start (`scratch`, `midway`, `endgame`, `failing-flashlight`; dev, e2e, preview) |

The same builds have **Single Player → Test starts** on the menu: a game from scratch, midway or
at the endgame, built by the sim from a described state (#306; see
[docs/process/start-scenarios.md](docs/process/start-scenarios.md)). A production build leaves it
out, and the game server ignores any start a client sends. Its **Creatures** switch turns creature
spawning on for that game (#46): it is off in the shipped game until the creatures have their
models. Its **Chihuahuas** switch does the same for wild chihuahuas (#64): the first one
turns up near camp at once, drawn as the look-dev stand-in.

Near a wild chihuahua the HUD shows what it asks for (#64): an offering, said on the button with
what is missing, or a trial (DUEL, DEFEND, ENDURE_DARK, FOLLOW) with a progress bar and a pointer
to it. It joins under its type's name at once; a small prompt to name it waits for a calm moment.
The party list sits at the top of the screen. `?kit=1&spawn=chihuahua.standard` puts one within
reach, with marshmallows in the pack.

`?debug=gl` is for a device you cannot attach a debugger to, such as a phone: a screenshot of it
shows the GPU, the extensions that decide the render formats, the formats chosen, GL and shader
errors, console warnings and the average colour of the canvas. With it, `&nopost`, `&nolut`,
`&noshadows` and `&nofog` turn one part of the frame off each, to bisect a broken frame, and
`&floatlut` brings back the 32-bit float colour-grade LUT that was black on iOS (#191). None of
them does anything without `debug=gl`.

The stats overlay shows frame time split into sim, scene, render and UI, GPU time, draw calls,
triangles, shader programs, GPU memory, heap, network rates and the sim's tick, each coloured
against the preset's budget. `?bench=1` (or **Settings → Run benchmark**) needs no input (after the 18+ warning on a first visit) and works
on a phone with no server: it flies a scripted path through the camp and the forest with 10
players and 40 chihuahua stand-ins, then shows a results card with **Copy results**. Budgets,
how to read both, and the CI gates are in [`docs/performance.md`](docs/performance.md).

The game is rated 18+. The first time a browser opens it (also through a `/join/{CODE}` link),
it shows a content warning (horror, graphic violence, blood and gore) and asks the player to
confirm they are 18 or older; declining shows an exit screen. The confirmation is saved in
`localStorage` (`fch.age-confirmed.v1`; where storage is blocked, as in some private windows, the
warning comes back on the next visit), and **Settings → Content warning (18+)** shows it again.
Browser automation confirms it like a player (`acceptContentWarning` in `tests/e2e/support`).

On the main menu, **Your name** sets how other players see you, and **Character** opens the
character builder: choose a **Male** or **Female** body at the top, pick a preset, set every
appearance field (age band, build, height, skin tone, face, hair, facial hair, clothing and
colours) on a turning 3D preview, or **Randomize**. Every option works on either body.
The look is saved in the browser (`localStorage`) and sent when you start single player or join
a game. In a lobby, **Change character** opens the builder without leaving the game (allowed
until the host starts).

Games are played on a world generated from the room's seed (`@fch/worldgen`): five zone rings
around the camp clearing (Campground Edge, Whispering Pines, Drowned Hollow, The Bone Orchard,
Hollowheart), each with streams and rivers, gullies and ravines, ridges, outcrops, bogs and
deadfall. The server sends only the seed; every client generates the same terrain from it.
Each ring has its own night air (fog colour and density, cloud and moonlight, defined with the
zone in `packages/content`), blended as you walk between rings. The graphics presets and what
each one turns on are documented in [`docs/quality-presets.md`](docs/quality-presets.md).
The camp has a flickering campfire with embers; for 30 seconds after it burns out its coals glow,
and as long as they do wood alone lights it again. Every player holds a flashlight in their left
hand, raised to aim the beam (F switches yours); the right one strikes, bare or with a weapon. The
beam points the way its holder faces, and up or down with their look; standing still with the light
on, you turn after your view (#413, ADR 0092). Its battery lasts about 18 minutes switched on;
for its last minute it dims and falters, never more than 3 times a second (with reduced motion it
only dims; other players' beams only dim), and its holder hears it click as it starts to go and as
it dies (#380; Test starts → **Failing
flashlight** shows it in a minute). Lights are drawn under a per-preset light budget (ADR 0021).

### Look-dev scene (dev only)

`pnpm dev`, then open http://localhost:5173/lookdev. It is a tier 1 camp at night for tuning the art
direction (#108): fog, moonlight, fire, flashlight and post-processing, with a tweak panel that
exports the values as JSON. Keys: **F** flashlight, **X** jump-scare aberration burst, **H** hide
the panel. `?shot=wide|fire|hollowman|flashlight` frames the reference shots. With the dev server
running, `pnpm --filter @fch/client lookdev:shots` re-captures them into `docs/screenshots/lookdev/`.
`?zone=<zone>` (e.g. `drowned-hollow`) and `?phase=day|dusk|night|dawn` dress the camp in a ring's
fog, cloud and moonlight and a time of night; `pnpm --filter @fch/client atmosphere:shots`
captures the preset, zone and phase comparisons into `docs/screenshots/atmosphere/`.
`?body=masculine|feminine` picks the body frame, and `?shot=heldClose|heldMid|heldWalk` frames the
held flashlight; `pnpm --filter @fch/client lighting:shots -- after` captures the lighting set
(with draw-call and shader-program counts) into `docs/screenshots/lighting/after/`, and
`pnpm --filter @fch/client flashlight:clip` renders the 1080p held-flashlight walking clip
frame by frame (needs ffmpeg), and `flashlight:falter-clip` the same walk as the light turns low,
then its last 15 s and death (#380; `REDUCED=1` for what reduced motion shows).
`?lineup=front|side|poses` (with `&body=` for `poses`) stands a row of player bodies by the fire to check proportions, grounding and clipping (#198). The scene
is excluded from production builds.

### Prototype demo video (dev only)

`pnpm demo:video` renders the 90-second prototype demo video and a 10-second vertical cut into
`tools/demo-video/out/` (#132). A demo director (`/lookdev?demo=1`) plays a timeline
(`apps/client/src/lookdev/demo/timeline.ts`) on a fixed timestep, and every frame is captured
offline, so it renders correctly on a machine without a GPU. Sound is synthesized and mixed with
ffmpeg, which must be installed. See `tools/demo-video/README.md`.

### Controls (in game)

| Input             | Action                                            |
| ----------------- | ------------------------------------------------- |
| Click             | Lock the pointer for mouse look                   |
| Mouse             | Look (sensitivity and invert-Y in Settings)       |
| Right mouse       | Aim (hold)                                        |
| W A S D           | Move (the body turns to face where it goes)       |
| Shift / Space / C | Sprint / Jump / Crouch                            |
| Left mouse        | Light attack                                      |
| R / Middle mouse  | Heavy attack                                      |
| Q                 | Block (hold); raise it just before a hit to parry |
| X / Left Alt      | Dodge (in the direction you move; back if none)   |
| V                 | Swap camera shoulder                              |
| F                 | Flashlight on/off                                 |
| E                 | Interact: gather, pick up (press again to stop)   |
| I                 | Open or close the inventory                       |
| Enter / T         | Chat (multiplayer): Enter sends, Esc closes       |
| G, then 1–3       | Ping (multiplayer) where the crosshair meets      |
| Esc               | Release the pointer                               |

Your character turns to run whichever way you push, at full speed, and keeps its facing when
you stop while the camera orbits freely. While you block or wind up an attack it faces where the
camera aims and steps sideways or back instead (ADR 0053).

On a phone or tablet the game shows **touch controls** instead (#219): a floating stick under
the left thumb (push past its rim to sprint), drag anywhere else to look, and context buttons
around the right thumb: attack (tap for light, hold for heavy, with melee aim assist), Use,
jump, dodge, block, crouch and flashlight. Using a mouse hides them at once. Stick size,
opacity, look sensitivity and a left-handed mirror are in Settings → Touch controls. The full
layout is in [`docs/controls.md`](docs/controls.md). On a phone held upright the camera frames
the ground ahead from a raised boom, the horizon at about the upper third and you near the centre
above the controls, while the crosshair, and your flashlight when you face that way, still reach
about 18 m ahead; turning
the phone eases between that and the landscape view (#254, #273, ADR 0054 and 0058).

The flashlight runs on batteries: switched on, one battery lasts about 400 seconds, and an empty
flashlight goes off until you **use** a Flashlight Battery from the pack and switch it on again.
The sim decides who stands in light (the night XP bonus reads it); your own beam lights what you
point it at, not you.

### Gathering

Wood piles, fallen logs, stones, reeds, scrap and bone piles are scattered through the forest,
with richer finds further from camp. Look at one and a prompt appears: press **E** (or tap the
prompt on a phone) and hold still while the ring fills. Moving, jumping or being hit stops it.
Some need a tool in hand (a log needs an axe or maul); others go faster with one. What doesn't
fit in the pack drops at your feet, where **E** picks it up again. A used-up node grows back
after a while.

### Combat presentation

Every blow the sim lands is shown from its events: sparks off a block or parry, a short spray of
dark droplets off the struck side (with a few small marks where they land) on a hit, a severed part on a creature's killing blow (by its gore profile), a
pool under a graphic death, and a short hit-stop and camera shake scaled by the damage. Each blow is heard
as what strikes on what is struck, by how hard; music and the forest give way to it for a moment. A
player's blood, dismemberment and downed treatment follow the gore policy of their age band:
**teen characters are never shown with graphic gore** (light spatter at most, and a fade when
downed). Enemies are drawn as a hollowed stand-in until they have their own models.

Two settings on the main menu: **Reduce gore** (minimal blood, no dismemberment and a fade, for
everyone) and **Camera shake and hit-stop** (Full, Reduced or Off). The system's
reduced-motion preference turns shake off and shortens hit-stop.

Single player is you alone. Scripted test bots (other players that roam the forest, wearing the
appearance presets in turn) come only when asked: `?bots=N` (up to 9, in dev, e2e and Pages
preview builds), and always in the benchmark (`?bench=1`: you and 9 bots, in every build, so
its numbers stay comparable). See #261.

`?spar=1` (dev and e2e builds) starts a sparring ground instead, with no roaming bots: a duelist
ahead and to the right who attacks every few seconds (block it with **Q**), a target just
ahead that never fights back (**R** to hit it), and a teen test player downed by an executioner.
With the dev server running, `pnpm --filter @fch/client combat:shots` captures it into
`docs/screenshots/combat/`. See [ADR 0041](docs/adr/0041-combat-presentation-and-gore.md).
`SHOTS=touch` captures it as a phone player sees it: iPhone 13 landscape with the touch controls,
from the follow camera.

### Downed, revive and death

At 0 HP a player goes **down**: they can only crawl, and a countdown shows how long they have.
A teammate who reaches them and holds **Use** revives them, and they keep everything. If nobody
does in time, they wake at camp at once. Their equipped gear and everything they carried stay
where they fell, in **one pack** they can go back for. A marker shows the way to it, and only its
owner can take it until the next dawn, then teammates can too. Hits on a downed player shorten
their countdown. If the whole team is down, morning comes: the clock runs on to dawn and
everyone wakes at camp. Single player wakes at camp after a short countdown. Nothing deletes the
save. Teammates see a marker over anyone who is down, with their name and the seconds left.

The rules and the numbers are content (`death-rules`). See
[ADR 0067](docs/adr/0067-downed-death-and-the-pack-left-behind.md). `?spar=1` holds the downed
for review (ten minutes). `?spar=down` downs you under the real rules, and
`pnpm --filter @fch/client exec tsx scripts/downed-shots.ts <out>` captures the downed screen,
waking at camp and a teammate's view on a phone.

On a small screen, feedback is sized in screen space so it still reads on a phone. A block throws
sparks and a short flash of light, blood droplets keep a minimum size for their blood level, and
a faded (downed) body keeps a cold rim around its silhouette. The tuning is content
(`combat-feedback`). See [ADR 0055](docs/adr/0055-combat-feedback-in-screen-space.md).

### Inventory and equipment

**I** (or the **Inventory** button, top right) opens the pack and the eight equipment slots.
Opening it pauses single player; multiplayer keeps running. Every action is a request to the
sim, so nothing changes on screen until the sim answers; refusals (a full pack, the wrong slot)
show as a short message.

| Input                       | Action                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------- |
| Drag (mouse, pen or finger) | Move, merge or swap in the pack; equip onto a slot; drag gear back to unequip; drop on the ground strip |
| Hover / keyboard focus      | Tooltip: rarity, kind, stats, effects, who can use it, and a comparison with what is equipped           |
| Right-click / Shift+F10     | Actions menu: equip, use, split, drop one, drop all                                                     |
| Double-click                | Equip or use                                                                                            |
| Arrows                      | Move between slots (paper doll on the left, pack grid)                                                  |
| Enter / Space               | Pick up the focused item, then put it down on another slot                                              |
| E / U / S                   | Equip or unequip / use / split the stack in half                                                        |
| X / Shift+X                 | Drop the stack / drop one                                                                               |
| Esc                         | Cancel a move or menu, then close                                                                       |
| Tap (touch screens)         | Item sheet with its details and action buttons                                                          |

### Camp stash

A wooden crate stands beside the campfire: the **camp stash**, one for everyone in the game (30
slots), and the same in single player. Look at it and press **E** (or tap **Use** or the prompt
on a phone) to open it. The inventory screen then shows your pack and the stash side by side
(stacked on a phone held upright). Drag stacks between them, or tap an item and choose **Store**
or **Take**. **T** stores or takes the focused stack, and **Shift+T** moves one. Everyone sees
every change at once. The server applies each one whole or not at all, so two players can never
take the same stack. A full stash, a full pack or being out of reach shows as a short message.
Walking away closes the stash view. The test launch `?kit=1&spawn=stash` starts beside it.
See [ADR 0063](docs/adr/0063-shared-camp-stash.md).

## Running the game server

`pnpm --filter @fch/server dev` starts the Colyseus server with reload on change, on port 2567 by
default. It reads `.env` at the repo root if present. Copy `.env.example` and see it for every
variable: `PORT`, `HOST`, `ALLOWED_ORIGINS`, `LOG_LEVEL`, `SHUTDOWN_TIMEOUT_MS` and
`LOOT_CONTAINERS` (`on` places lootable containers in this server's games; off by default until
their art passes review, #37) and `DOWNED_RULES` (`on` turns on downed, revive, bleed-out and the
death pack in this server's games; off by default until their screens pass review, #42).

- `GET /health` returns `200` with `{ status, service, version, protocolVersion, uptimeSeconds }`.
- Logs are structured JSON lines (pino). SIGTERM and SIGINT shut down gracefully.
- WebSockets and CORS are accepted only from `ALLOWED_ORIGINS`.

Hosting and joining (body `{ displayName, protocolVersion, worldgenVersion, worldContentHash }`):

- `POST /games` creates a game. Returns `{ code, reservation }`, where `code` is a new 6-character
  game code.
- `POST /games/{code}/join` joins by code. The code is case-insensitive, and spaces and dashes are
  ignored.
- The client passes `reservation` to the Colyseus SDK's `consumeSeatReservation` to connect.
- Failures return `{ error: { code, message } }`. The codes are `INVALID_CODE` (404), `ROOM_FULL`
  (409, more than 10 players) and `VERSION_MISMATCH` (426). `VERSION_MISMATCH` covers another wire
  protocol and another world: clients rebuild the world from the room's seed, so their worldgen
  version and the hash of the world content must equal the server's (ADR 0033).

Each game is a private Colyseus room whose id is its code. The room owns one seeded sim and steps it
at 20 Hz. A new room's world is generated on a worldgen worker thread and its colliders are built in
slices, so hosting a game never stalls the rooms already running (ADR 0033). To measure it:
`pnpm --filter @fch/server exec tsx scripts/room-create-bench.ts --rooms=5`.

Production image (build from the repo root):

```sh
docker build -f infra/docker/server.Dockerfile --build-arg GIT_SHA=$(git rev-parse HEAD) -t fch-server .
docker run --rm -p 2567:2567 -e ALLOWED_ORIGINS=https://your-client.example fch-server
curl http://localhost:2567/health
```

The image runs a self-contained bundle (`dist/main.js` and its worldgen worker
`dist/worldgen-worker.js`, built by esbuild) on `node:22-slim`
as the `node` user, with a Docker `HEALTHCHECK` on `/health`. CI builds the image and checks
`/health` on every PR. `/health` reports the deployed commit (`GIT_SHA`) as `version`, or the
package version when none is set.

### Single player

**Single Player** needs no server. The same sim runs in a Web Worker in the browser and talks to
the client with the same protocol messages as multiplayer. Once the page has loaded, it keeps
working with the network disconnected: the worker, the sim, fonts and game assets are loaded in
the background at startup.

### Day and night

A game runs the loop **Day → Dusk → Night → Dawn → Day**. The sim keeps the clock, and the HUD
shows the phase, the day and the time left ("Night 3 · 2:41 until dawn"). The sky, fog and light
ease into each phase over a few seconds. Day is overcast and foggy; the night is dark. Phase
lengths come from the session length the host picks in the lobby, and single player has its own,
longer days (`packages/content/src/defs/session-preset/`, ADR 0036):

| Session       | Day    | Dusk    | Night   | Dawn | Days |
| ------------- | ------ | ------- | ------- | ---- | ---- |
| Short         | 5 min  | 1.5 min | 3 min   | 30 s | 6    |
| Standard      | 7 min  | 2 min   | 4 min   | 30 s | 8    |
| Long          | 9 min  | 2.5 min | 5 min   | 30 s | 10   |
| Single player | 10 min | 2.5 min | 4.5 min | 45 s | 30   |

With the dev server running, `pnpm --filter @fch/client phase:shots` captures every phase into
`docs/screenshots/day-night/` (the game part waits for single player's real clock, about 18 min).

### Health, stamina and hits

The HUD's top-left card shows your health as a bar and a number, with the amount a hit just took
beside it. A cracked heart, a hatched bar and a dim red rim at the screen's edges, with a quiet
heartbeat, mark low health. Stamina shows under the bar only while it is being spent or refilled,
and says "Too tired" when you have run dry. An arc round the aim point shows which way each hit came
from, behind included. At full health, rested and out of a fight, the card fades away. Every value
comes from the authority (ADR 0076).

### XP and levels

Players earn XP for kills (more for tougher enemies, ×1.5 at night outside the firelight), for
reaching a place for the first time, for recruiting chihuahuas and when the camp is upgraded. Each
level, up to 20, adds stats automatically: max stamina every level, then damage or armour, and a
little move speed every fifth level. The HUD shows your level and XP bar bottom left (top left with the
touch controls up), the XP each award gave, and a short card on level-up. The curve and every reward are content
(`packages/content/src/defs/progression/player.ts`, ADR 0039). With the dev server running,
`pnpm --filter @fch/client xp:shots` captures the HUD into `docs/screenshots/xp/`.

### Playing multiplayer locally

1. Start the server: `pnpm --filter @fch/server dev`.
2. Start the client: `pnpm --filter @fch/client dev`.
3. In one browser tab, type a name and choose **Host Game**. The lobby shows the game code, with
   **Copy code** and **Copy link** (`/join/{CODE}`) buttons.
4. In a second tab open the link, or choose **Join Game** and enter the code.
5. In the lobby, each player sees everyone's name, ready state and the host badge. The host picks
   the session length, difficulty and whether late join is allowed. Everyone sees the settings.
6. When at least one player is ready, the host chooses **Start game** and every tab enters the
   game. While late join is on, players can still join a started game until the end of Night 2.

Each tab sees the other player move. Your own character is predicted: it moves the moment you
press a key, using the sim's own movement code, and is reconciled with the newest server update
once per frame (a tab that falls behind replays its inputs once, not once per queued update). Small
differences fade out over about 0.1 s, and large ones snap. Remote players are drawn about 100 ms
behind the server and interpolated between snapshots.

Snapshots are compact binary deltas against what each client last acknowledged, with names and
appearance sent only when they change (ADR 0027). A full game of 10 players and 40 chihuahuas
uses about 30 kbps per client.

The client finds the server through the build-time `VITE_SERVER_URL`. Unset, the dev server uses
port 2567 on the page's host, and a production build uses `/ws` on its own origin, which is how
the deployed site is set up (see [Deployment](#deployment) and `.env.example`). If hosting or joining fails, the menu shows why: invalid code, full
game, late join closed, version mismatch or server unreachable.

**Chat and pings** (multiplayer only; ADR 0043). Chat works in the lobby (a panel) and in game
(Enter or T, or the **Chat** button; a compact log at the bottom right that fades when idle).
Messages are plain text up to 140 characters. **G** opens the ping picker under the crosshair;
**1** danger, **2** loot, **3** go here places a marker where the crosshair meets the ground. On a
touch screen, tap **Ping**, a type, then the ground. Everyone sees the marker with its distance,
even at night and in fog, for 20–30 s. The server enforces every limit: a few messages or pings in
a row, then one every 2 s (chat) or 1.5 s (pings); at most 3 live pings per player, the oldest
replaced; pings only within 120 m. Ping types are content (`packages/content/src/defs/ping-type`).

**The Hollowman in chat** (multiplayer only; ADR 0052). Partway through a game, someone with an
ordinary player name starts chatting. At first he sounds like one more player, reacting to what
you say; over the nights he gets stranger, until his name flickers, his text frays, and he tells
you that you woke him and that he is getting out of the game to find you. He is not in the player
list. The host's lobby setting **The Hollowman listens** (on by default) turns him on or off for
the game; while it is on, recent in-game chat (display names and text, nothing else) is sent to an
AI service, the Claude API, to write his replies, and the lobby says so. He goes silent for the
rest of the game if a player shows real distress ("I'm actually scared, stop"). The server needs
`ANTHROPIC_API_KEY` in its environment for generated replies (`.env.example` lists the
`HOLLOWMAN_*` settings, including the model, `claude-haiku-5-5` by default, and a per-room cap on
model calls). Without a key the game works the same and he speaks his scripted fallback lines.
His stages, tells, names and lines are content (`packages/content/src/defs/infiltrator-*`).
`pnpm --filter @fch/server hollowman:sample` prints a scripted session's transcript using the
fallback lines and a stand-in for the API; `-- --live` calls the real API and grades the
transcripts, which costs money, so run it only with the owner's approval.

**Dropped connections.** If your connection drops, the game shows _Reconnecting…_ and retries on
its own (backoff up to every 5 s). The server keeps your character, idle, for 3 minutes
(`RECONNECT_WINDOW_MS`); other players see it stand still. Reloading the tab also takes your seat
back: the tab keeps a reconnection token in `sessionStorage`. After 3 minutes the character is
removed and the menu says the seat has expired. **Menu** leaves the game for good at once.

**Network simulator (dev and end-to-end test builds only).** Add `?lag=150&jitter=30&loss=0.05`
to the URL to add latency and jitter to the connection:

- `lag` is the round trip in ms.
- `jitter` is extra one-way ms.
- `loss` is the 0–1 drop chance for inputs and snapshots. Other messages are delayed but never
  dropped, like TCP.
- `netsim=wire` (multiplayer) applies them to the raw messages inside the transport, below the
  snapshot decoder, so lost snapshots and acknowledgements reach the delta chain (ADR 0027).
  Without it they apply to decoded messages.

It works for single player too.

## Assets

Optimized assets live in `apps/client/public/assets/<bundle>/<kind>/<name>.<ext>` and are addressed
by asset refs such as `models/lantern`. See [`assets-src/README.md`](assets-src/README.md).

| Command                                     | What it does                                                            |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| `pnpm assets:fetch`                         | Downloads third-party sources listed in `assets-src/sources.json`       |
| `pnpm assets:compose-players`               | Builds the male and female player bodies (shared hair) from the sources |
| `pnpm assets:proportion-players`            | Rebuilds the composed bodies to adult proportions (part of the above)   |
| `pnpm assets:prop-sources`                  | Builds camp props (the stash's crate) from their Poly Haven scans       |
| `pnpm assets:optimize`                      | Meshopt + KTX2 compression from `assets-src/` into the client's assets  |
| `pnpm assets:check`                         | Fails if a shipped asset is missing from [`ASSETS.md`](ASSETS.md) (CI)  |
| `pnpm --filter @fch/client assets:manifest` | Regenerates the asset manifest after adding files                       |
| `pnpm audio:fetch`                          | Downloads the recorded (CC0) source sounds, verified by SHA-256         |
| `pnpm audio:build`                          | Processes them with ffmpeg into `assets/audio/` (Opus + AAC fallback)   |
| `pnpm audio:listen`                         | Writes a listening page that plays every sound, with its credits        |

### Zone streaming and the initial download

Zone assets stream by distance ([ADR 0037](docs/adr/0037-zone-streaming.md), #31). Before the first
playable moment the game needs only `core` and `zone-1` (the camp's ring). As the camera nears
another ring (60 m before it can be seen) that ring's `zone-<ring>` bundle downloads, and its
terrain chunks and points of interest are drawn; 120 m further out than that they are released and
their memory freed (reference counted, so anything still in use stays). Physics is sim-side and
always loaded.

**Measured initial download** (`pnpm perf:check`, everything the page loads until single player's
first frame, gzipped as served): **6.5 MB** (6,518,370 bytes), against the 20 MB budget. Of that,
the `core` bundle is 4.1 MB (player bodies, hair and animations, the lantern, campfire textures),
`zone-1` is empty today (the forest is procedural), and the rest is code, fonts, the physics WASM
and the KTX2 transcoder. The `audio` bundle (10.3 MB on disk, Opus and AAC; a browser downloads one
format, on demand) and the other zones' bundles are not part of it.

Sound is realistic and recorded, never synthesized or retro: see
[`docs/design/audio-direction.md`](docs/design/audio-direction.md). The audio commands need ffmpeg
with libopus.

**In-game audio (#75).** Spatial (HRTF) sound on players and the camp fire, late-autumn
ambience that changes with the zone ring and the time of day, and music that follows the game:
calm, tension out in the dark, combat, and safe at the fire. Sound starts on the first tap, click
or key press (browsers, and iOS Safari above all, require one). Volumes for master, music,
effects, ambience, voices and interface are in **Settings → Sound**. Sounds, zone soundscapes,
music cues and emitters are content (`sound`, `soundscape`, `music-cue`, `sound-emitter`); see
[ADR 0045](docs/adr/0045-spatial-audio.md).

## Repository layout

| Path                | Package         | Purpose                                                           |
| ------------------- | --------------- | ----------------------------------------------------------------- |
| `apps/client`       | `@fch/client`   | Browser client: Three.js renderer and React UI overlay            |
| `apps/server`       | `@fch/server`   | Colyseus game server; a thin adapter between network and sim      |
| `packages/sim`      | `@fch/sim`      | Deterministic, render-free ECS simulation; the only home of rules |
| `packages/content`  | `@fch/content`  | Typed, zod-validated content definitions                          |
| `packages/protocol` | `@fch/protocol` | Shared constants and the client/server message contract           |
| `packages/worldgen` | `@fch/worldgen` | Seeded procedural world generation                                |
| `packages/shared`   | `@fch/shared`   | Seeded RNG and math utilities                                     |
| `tools/`            |                 | Build, content and performance tooling (`tools/perf`)             |
| `tests/e2e/`        | `@fch/e2e`      | Playwright end-to-end tests                                       |
| `docs/`             |                 | Architecture notes, ADRs (`docs/adr/`) and design references      |

Library packages under `packages/` are internal source packages: their `exports` point at
`src/index.ts`, and the apps bundle them (Vite for the client, a Node bundle for the server).
Their `build` task type-checks the source without emitting files.

## End-to-end tests

`tests/e2e` drives real browsers against the real game server. `pnpm e2e` builds and starts the
server on port 2667 and a production build of the client (in `apps/client/dist-e2e`, with
`VITE_DEBUG_HANDLES=true` so the tests can read game state) on port 5273, then runs:

- **Multiplayer smoke test**: player A hosts and reads the code; player B joins through
  `/join/{code}`; both see two players in the lobby; B readies up, A starts; both see each other
  in the world. Each player has a browser of their own: pages of one browser share its GPU
  process, and on CI's software rasterizer one player's frames held up the other's game start
  for many seconds (#175). A pass prints where its time went.
- **Content warning**: first launch through a join link shows the 18+ warning; declining shows
  the exit screen; confirming opens the join flow and survives a reload; Settings shows it again.
- **Full room**: the host plus 9 headless bot connections fill the game; an 11th join gets
  `ROOM_FULL` (from the API and in the browser).

When a browser test fails, it prints for each browser its app and game state, the
`fch:game:*` load marks, long main-thread tasks, console, page errors, WebSocket control messages
and visible text to the job log, and attaches screenshots (`tests/e2e/support/diagnostics.ts`).

Pass Playwright options after the command, e.g. `pnpm e2e --headed` or `pnpm e2e --trace on`.
Change the ports with `E2E_SERVER_PORT` and `E2E_CLIENT_PORT`. Already running servers on those
ports are reused locally (never in CI).

## Continuous integration

`.github/workflows/ci.yml` runs `verify` (lint, typecheck, test and build as steps of one job),
then `e2e` (the end-to-end tests, with traces off; failed tests are re-run with traces on and the
traces uploaded as the `e2e-traces` artifact; the re-run often passes, so the first failure's
diagnostics are in the job log, see [End-to-end tests](#end-to-end-tests)), `perf`
(`pnpm perf:check`: the performance budget gates, results uploaded as the `perf-results`
artifact; see [`docs/performance.md`](docs/performance.md)) and `docker` (builds the server image
and checks `/health`). Every push to `main` runs all of them. To keep within the Actions budget
([`docs/ci.md`](docs/ci.md), ADR 0051), a draft pull request runs only `verify`, a pull request
that changes only docs runs only a Prettier check, and the heavy jobs run once a PR is ready for
review. Only the three workflows in `.github/workflows/` may exist, and a test enforces it.
Dependencies are cached by pnpm and task results by Turborepo (`.turbo/cache`). A pull request
merges only when it is ready for review and every job is green. The preview
build has its own workflow (see [Preview build](#preview-build)).

## Preview build

A public preview of the single-player client: **https://mattbaldwin.github.io/forest-chihuahuas-hollowman/**
(ADR 0020). It is not production (that is the Lightsail deploy below) and has no game server.

- **What works there:** the 18+ content warning, the main menu and single player (the sim runs
  in a Web Worker in the browser), and the look-dev scene at
  [`/lookdev`](https://mattbaldwin.github.io/forest-chihuahuas-hollowman/lookdev) once the warning
  has been confirmed. The menu and the warning fit a phone screen, and the game plays with
  touch controls (#219; a touch screen draws at a 30 fps target to keep its resolution up,
  ADR 0038); the benchmark (`?bench=1`, see [`docs/performance.md`](docs/performance.md))
  is the phone use case. Host, Join
  and `/join/{CODE}` links explain that multiplayer needs the live server.
- **When it updates:** every push to `main` runs `.github/workflows/preview-pages.yml`. It builds
  the client for the sub-path, checks there are no sourcemaps, smoke-tests the exact files
  (`pnpm e2e:pages`), then deploys them. Pull requests that touch the client run the build and
  smoke test only. **Run workflow** on `main` redeploys by hand.
- **One-time setting:** Settings → Pages → Source: **GitHub Actions**.
- **Build settings** (environment variables at build time, nothing hard-coded per environment):
  `FCH_BASE_PATH` (the sub-path, default `/`), `FCH_SOURCEMAPS=false` (default on) and
  `VITE_MULTIPLAYER=off` (default on), `VITE_LOOKDEV=on` (default off outside dev) and
  `VITE_TEST_KIT=on` (lets `?kit=1` start single player with one of every item, to try the
  inventory, `?phase=` start it at another phase, and the menu's Test starts; default off). Every build also writes `404.html`, a copy of
  `index.html`, so static hosts serve the app for deep links.
- **Locally:** `pnpm e2e:pages` builds the preview into `apps/client/dist-pages` under
  `/fch-preview/` (or `FCH_BASE_PATH`) and runs the smoke test against `vite preview --base`:
  the menu, single player's first frame with every request under the base path and none failing,
  the multiplayer message, look-dev behind the warning, no sourcemaps, and the content warning and menu by touch at 390×844
  and 390×664. `PAGES_CAPTURE_DIR=<dir>` saves screenshots.
- **WebKit guard (#215):** `pnpm e2e:webkit` runs the same build in real WebKit at an iPhone
  viewport, at the game's default preset (Medium, as on a phone), and checks the canvas's mean
  luminance by DAY and at NIGHT by the camp. CI runs it on every pull request (the `webkit` job).
  It needs `pnpm exec playwright install webkit`.

## Deployment

The game runs at **https://hollowman.pumpkinpatchgames.com** on a dedicated AWS Lightsail server
(ADR 0011), set up like Heartpatch's:

- Docker Compose runs two containers: **Caddy** (automatic HTTPS from Let's Encrypt, the built
  client, and a proxy for `/health` and `/ws/*` to the game server) and the **game server**,
  which publishes no port. Client and server share one origin; the server only accepts browsers
  from that origin.
- Every push to `main` runs `.github/workflows/deploy.yml`: it builds both images, pushes them to
  GHCR tagged with the commit SHA, and deploys over SSH with `infra/scripts/deploy.sh` (pull,
  switch, health check that `/health` reports the new commit, automatic rollback). Until the
  `LIGHTSAIL_*` repository secrets exist, the deploy step is skipped with a notice.
- Pull requests that touch the deploy setup run `infra/scripts/local-smoke.sh`: the whole
  production stack on the runner (TLS from Caddy's local CA), origin checks, two players joining
  over `wss`, two browsers playing under the site's CSP, and a rollback.

The runbook, from an empty AWS account to a live deploy, with logs, rollback and costs, is
[docs/DEPLOY.md](docs/DEPLOY.md).

## Rules enforced by tooling

- TypeScript `strict: true` everywhere (`tsconfig.base.json`).
- `Math.random` is a lint error in `packages/sim` and `packages/worldgen`; use the seeded RNG from `@fch/shared`.
- Configuration comes from environment variables. See `.env.example`; never commit secrets.
