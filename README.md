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

| Command          | What it does                                                     |
| ---------------- | ---------------------------------------------------------------- |
| `pnpm dev`       | Starts every package's dev task (client dev server, game server) |
| `pnpm build`     | Builds every app and package                                     |
| `pnpm lint`      | ESLint in every package, then a Prettier check of the whole repo |
| `pnpm typecheck` | `tsc` with `strict: true` in every package, including tests      |
| `pnpm test`      | Vitest unit tests in every package                               |
| `pnpm format`    | Rewrites files with Prettier                                     |

Run a command in one package with a filter, for example `pnpm --filter @fch/sim test`.

## Running the client

`pnpm dev` starts the Vite dev server at http://localhost:5173. Useful URL parameters:

| Parameter                           | Effect                                      |
| ----------------------------------- | ------------------------------------------- |
| `?quality=low\|medium\|high\|ultra` | Graphics preset (default `medium`)          |
| `?stats=1`                          | Show the stats overlay (toggle with **F3**) |

### Look-dev scene (dev only)

`pnpm dev`, then open http://localhost:5173/lookdev. It is a tier 1 camp at night for tuning the art
direction (#108): fog, moonlight, fire, flashlight and post-processing, with a tweak panel that
exports the values as JSON. Keys: **F** flashlight, **X** jump-scare aberration burst, **H** hide
the panel. `?shot=wide|fire|hollowman|flashlight` frames the reference shots. With the dev server
running, `pnpm --filter @fch/client lookdev:shots` re-captures them into `docs/screenshots/lookdev/`.
The scene is excluded from production builds.

### Controls (in game)

| Input             | Action                                      |
| ----------------- | ------------------------------------------- |
| Click             | Lock the pointer for mouse look             |
| Mouse             | Look (sensitivity and invert-Y in Settings) |
| Right mouse       | Aim (hold)                                  |
| W A S D           | Move                                        |
| Shift / Space / C | Sprint / Jump / Crouch                      |
| V                 | Swap camera shoulder                        |
| Esc               | Release the pointer                         |

## Assets

Optimized assets live in `apps/client/public/assets/<bundle>/<kind>/<name>.<ext>` and are addressed
by asset refs such as `models/lantern`. See [`assets-src/README.md`](assets-src/README.md).

| Command                                     | What it does                                                           |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| `pnpm assets:fetch`                         | Downloads third-party sources listed in `assets-src/sources.json`      |
| `pnpm assets:optimize`                      | Meshopt + KTX2 compression from `assets-src/` into the client's assets |
| `pnpm assets:check`                         | Fails if a shipped asset is missing from [`ASSETS.md`](ASSETS.md) (CI) |
| `pnpm --filter @fch/client assets:manifest` | Regenerates the asset manifest after adding files                      |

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
| `tools/`            |                 | Build and content tooling                                         |
| `tests/e2e/`        |                 | Playwright end-to-end tests                                       |
| `docs/`             |                 | Architecture notes, ADRs (`docs/adr/`) and design references      |

Library packages under `packages/` are internal source packages: their `exports` point at
`src/index.ts`, and the apps bundle them (Vite for the client, a Node bundle for the server).
Their `build` task type-checks the source without emitting files.

## Continuous integration

`.github/workflows/ci.yml` runs `lint`, `typecheck`, `test` and `build` as separate jobs on every
push to `main` and every pull request. Dependencies are cached by pnpm and task results by
Turborepo (`.turbo/cache`). A pull request merges only when every job is green.

## Rules enforced by tooling

- TypeScript `strict: true` everywhere (`tsconfig.base.json`).
- `Math.random` is a lint error in `packages/sim` and `packages/worldgen`; use the seeded RNG from `@fch/shared`.
- Configuration comes from environment variables. See `.env.example`; never commit secrets.
