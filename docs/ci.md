# CI and the Actions budget

On 2026-12-20 at 22:58 UTC GitHub disabled Actions on the owner's account after a burst of 55
workflow runs in one hour: 21 temporary `bisect-215/*` branches, each with its own workflow, on top
of normal pull-request traffic (#224). **It must not happen again.** This page is the budget every
build agent and the supervisor work to, and how the three workflows keep each push cheap. The
reasoning is in [ADR 0051](adr/0051-ci-budget.md).

## The budget (owner order)

- **Never add, edit or trigger a temporary workflow.** Only `ci.yml`, `deploy.yml` and
  `preview-pages.yml` may exist in `.github/workflows/`. A test (`tools/ci/tests/workflows.test.ts`)
  fails if any other file appears there, or if a workflow's `push` trigger reaches beyond `main`.
  A new workflow needs a discussion issue that a human approves first.
- **Never use GitHub Actions as compute.** Diagnose locally: bisects, flaky-test hunts, perf
  experiments and WebKit checks all run in your own container. No throwaway branches pushed to
  get a CI run.
- **Batch commits. At most about 3 pushes an hour per lane**, and push only when you need CI or a
  checkpoint.
- **The supervisor keeps total workflow runs under about 25 an hour** across all lanes. Count
  runs, not pushes: one push to a PR creates up to three runs (CI, Deploy, Preview).
- **Never re-trigger CI by any means:** no re-runs, empty commits, or closing and reopening a PR.
- **Work in draft pull requests.** A draft runs only the cheap checks. Mark it ready for review
  once the work is done; that runs the full suite once.

## What runs when

| Workflow        | Job                                  | Draft PR | Ready PR                    | Push to `main` |
| --------------- | ------------------------------------ | -------- | --------------------------- | -------------- |
| CI              | `verify`                             | yes      | yes                         | yes            |
| CI              | `e2e`, `webkit`, `perf`, `docker`    | no       | yes, after a green `verify` | yes            |
| Deploy          | `smoke`                              | no       | deploy-relevant paths only  | no             |
| Deploy          | `preflight`, `images` (×2), `deploy` | no       | no                          | yes            |
| Preview (Pages) | `build`                              | no       | client-relevant paths only  | yes            |
| Preview (Pages) | `deploy`                             | no       | no                          | yes            |

- **`verify`** runs lint, typecheck, test and build as steps of one job (one checkout and one
  install instead of four). Each check is its own named step and runs even if an earlier one
  failed, so one push shows every failure. It always runs, so every CI run reports a result.
- **Docs-only pull requests.** When every file a PR changes is under `docs/` or is a Markdown
  file at the repository root, `verify` runs only a Prettier check of the changed files, and the
  heavy jobs are skipped. Markdown that code reads (`ASSETS.md`, `docs/design/chihuahuas.md`) is
  not docs-only. The rule lives in `tools/ci/src/ci-scope.mjs`, with tests.
- **Draft pull requests** skip `e2e`, `webkit`, `perf` and `docker`, the Pages build and the deploy smoke
  test. Marking the PR ready for review (`ready_for_review`) runs them, and so does every later
  push to the ready PR.
- **`main`** always runs the full suite, builds and pushes the images, deploys to Lightsail (once
  its secrets are set), and deploys the Pages preview on every merge.
- Pushing again to a PR cancels its CI, Deploy and Preview runs still in progress.

## Jobs started per push, before and after #224

Counts are jobs that get a runner. A job skipped by its `if` starts no runner. A workflow whose
path filter matches still creates a run, even when all its jobs are skipped.

| Push                           | Before | After | Change |
| ------------------------------ | -----: | ----: | -----: |
| (a) Draft PR, client code only |      8 |     1 |   −88% |
| (b) Ready PR, client code only |      8 |     6 |   −25% |
| (c) Docs-only PR push          |      7 |     1 |   −86% |
| (d) Push to `main` (merge)     |     13 |    11 |   −15% |

- (a) Before: CI's 7 jobs + the Pages build. After: `verify` only.
- (b) Before: the same 8. After: `verify`, `e2e`, `webkit`, `perf`, `docker` and the Pages build.
- (c) Before: CI's 7 jobs. After: `verify`, running only Prettier on the changed files.
- (d) Before: CI 7, Deploy 4 (`preflight`, `images` ×2, `deploy`), Pages 2. After: CI 5 instead
  of 7.
- `webkit` (#215, the iPhone-preset luminance guard in real WebKit) was added after #224, under
  the same gate as the other heavy jobs; the "After" counts include it.

A ready PR's `e2e`, `webkit`, `perf` and `docker` now start after `verify` instead of beside it. That adds
about 4 minutes to its wall time, and a red `verify` saves their ~25 runner-minutes.

## Before you push

Run what CI runs, locally, first:

```sh
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm e2e       # the end-to-end tests
pnpm e2e:webkit  # the WebKit guards (needs `playwright install webkit`)
pnpm perf:check
```

`node tools/ci/src/ci-scope.mjs` prints the scope CI would pick for the current merge commit.

`pnpm e2e` builds and starts its own game server (port 2667) and client build (port 5273), and
stops at once if either port is already taken (#393). Whatever listens there is often a server
left over from an earlier run or from another checkout, and its code would be tested instead of
yours: a whole local gate once ran against a build many hours old. Stop it (the processes
`node apps/server/dist/main.js` and `vite preview --outDir dist-e2e`) and run again. To test
servers you started yourself on purpose, set `E2E_REUSE_SERVER=1`. CI never reuses a server.

## Slow frames in the end-to-end tests (#241)

On CI and in agent containers there is no GPU. WebGL runs on SwiftShader (a CPU rasterizer), and
headless Chromium composites in software, so after every frame it copies the WebGL canvas back to
the CPU. That readback waits until SwiftShader has finished drawing the frame. In a profile of the
sparring fight, the readback (`CommandBufferProxyImpl::WaitForGetOffset` under `GLES2::ReadPixels`,
called from the compositor's commit) took 91–96% of the main thread. The game's own script took
about 10 ms a frame, and combat made no synchronous WebGL call. The cost grows with the canvas
size: a quarter of the pixels gave 2.4× the frame rate. On a loaded machine one frame takes
seconds. A real browser composites on the GPU and makes no such readback.

The specs run in Chromium's own headless mode (`channel: 'chromium'`), not Playwright's default
`chromium-headless-shell` (#352). With the pointer locked, the shell's compositor thread fills with
zero-movement mouse moves (the page sees one a frame, `movementX` 0), takes a whole core, and
frames that start at about 0.45 s reach 3–12 s within a minute. The page's own script stays at a
few milliseconds a frame. Without the lock, or in Chromium's own headless mode, frames hold at
0.45 s. `playwright install chromium` installs both builds.

Every Playwright step that touches the page (a key press, `evaluate`, a poll) waits for the main
thread, so each one can cost a whole frame. Write specs that survive that:

- **Pace by the sim, not the clock.** Wait for events, counters, or the session's tick, which only
  grow. Don't rely on fixed sleeps or a wall-clock budget for game actions.
- **Don't wait for short-lived states.** An attack can start and end between two frames, so
  `combat.action === 'HEAVY_ATTACK'` may never be seen. Count `ATTACK_STARTED` instead.
- **Use fewer round trips.** Prefer one `waitForFunction` (checked every frame, inside the page)
  to an `expect.poll` that makes several `evaluate` calls per check.
- **Use a small viewport when the spec reads no pixels** (`combat-presentation.spec.ts` uses
  640×360).
