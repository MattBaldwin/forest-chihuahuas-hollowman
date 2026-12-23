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
