# ADR 0051: An Actions budget: one verify job, heavy jobs on ready PRs only, fixed workflows

- Status: accepted
- Date: 2026-12-21
- Issue: #224
- Related: ADR 0020 (Pages preview), `docs/ci.md`, `docs/DEPLOY.md`

## Context

GitHub disabled Actions on the owner's account at 22:58 UTC on 2026-12-20, after 55 workflow
runs in one hour: 21 temporary `bisect-215/*` branches, each running a WebKit job from a temporary
workflow, on top of normal PR traffic. The repository is public, so minutes are not billed; the
risk is volume (runs and jobs started in a burst). The owner's order: never get Actions disabled
again.

Before this change, one push to a pull request that touched client code started 8 jobs: CI ran 7
(`lint`, `typecheck`, `test`, `build`, `e2e`, `perf`, `docker`) and the Pages preview built and
smoke-tested in Chromium and WebKit. A docs-only push still started CI's 7. Up to 4 build agents
push in parallel, mostly to draft PRs that will be pushed again. Past runs show `lint`,
`typecheck` and `build` take 30–45 s each and `test` about 2 minutes, while `e2e` and `perf` take
8–14 minutes. Branch protection on `main` requires no status checks, so job names can change.

## Decision

1. **One `verify` job** runs lint, typecheck, test and build as named steps in one job: one
   checkout and one install instead of four. Each step runs even if an earlier one failed
   (`!cancelled()`), so one push still shows every failure. It always runs, so every CI run
   reports a result.
2. **Docs-only scope.** `verify` first runs `tools/ci/src/ci-scope.mjs` on the runner's own Node
   (plain JavaScript, no install). On a pull request it diffs the merge commit against its first
   parent (`fetch-depth: 2`, so `HEAD^1..HEAD` is exactly the PR). If every changed file is under
   `docs/` or is root-level Markdown, the scope is docs-only: `verify` runs only Prettier on the
   changed files, and the heavy jobs skip. Markdown that code reads (`ASSETS.md`,
   `docs/design/chihuahuas.md`) is excluded. Any other event, an empty diff or an unreadable diff
   means the full suite. This replaces the issue's proposed workflow-level `paths-ignore`, which
   would create no run at all and so report no result.
3. **Heavy jobs on ready PRs only.** `e2e`, `perf` and `docker` need `verify` and run only for the
   full scope and when the event is not a draft pull request. CI, Deploy and Preview all listen
   for `ready_for_review`, so marking a draft ready runs the full suite once, and every later push
   to the ready PR runs it again. The Pages `build` and the Deploy `smoke` job skip drafts the same
   way. `main` always runs everything and still deploys Pages on every merge.
4. **Deploy on PRs stays path-filtered.** Its existing filter is kept (lockfile and package
   manifests change what goes in the images), widened from `apps/server/src/**` to
   `apps/server/**`, and given `**/Dockerfile*` and `**/*.Dockerfile`.
5. **Fixed workflow set.** `tools/ci/tests/workflows.test.ts` (in `pnpm test`) fails if any file
   other than `ci.yml`, `deploy.yml` and `preview-pages.yml` is in `.github/workflows/`, if a
   `push` trigger reaches beyond `main`, or if the draft and scope guards above are removed.
6. **Rules for agents** are in `docs/ci.md` and CLAUDE.md (Merging): no temporary workflows, no
   throwaway branches for CI compute, at most about 3 pushes an hour per lane, the supervisor
   keeps total runs under about 25 an hour, never re-trigger CI, and work in draft PRs.

Agent's choices: no `preview` label to build a draft's Pages preview (a `labeled` trigger would
create a run for every label added to any PR; marking the PR ready does the same job), and
`docker` stays in the full suite rather than following Deploy's path filter (a change in a shared
package can break the server image).

## Consequences

- Jobs started per push: a draft PR with client changes 8 → 1; a ready PR 8 → 5; a docs-only PR
  7 → 1; a merge to `main` 13 → 10 (table in `docs/ci.md`).
- A path-filtered workflow still creates a run on a draft push, with every job skipped (no
  runner). GitHub has no trigger-level filter on draft state. Pushing fewer times is the remedy
  for run counts.
- On a ready PR, `e2e`, `perf` and `docker` start after `verify` (about 4 minutes later), and a red
  `verify` stops them from running at all.
- A draft PR's CI being green no longer means the full suite passed. Mark it ready and wait for
  the heavy jobs before merging.
- The four separate check names (`lint`, `typecheck`, `test`, `build`) become one, `verify`. If
  branch protection is added later, require `verify`, `e2e`, `perf` and `docker`. A skipped job
  counts as passing there, which is right for docs-only PRs.
