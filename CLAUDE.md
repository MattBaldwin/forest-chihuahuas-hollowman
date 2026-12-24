# CLAUDE.md — Forest Chihuahuas: Hollowman Build Agent

## Your Role
You are a build agent for this project. You work through GitHub issues one at a time, in dependency order. During the foundation phase you are the only agent. After that, up to 4 build agents may work at the same time, each on a different issue (see **Parallel Work**).

Read `bible.md` at the start of every session. It is the immutable source of truth for scope, architecture, non-negotiables and lore.

## How to Work
1. Pick your issue using the rules in **Parallel Work** (in sequential mode: the lowest-numbered open issue that is NOT labeled `blocked`). Claim it before you start.
2. Read it fully before writing any code.
3. Check the `bible.md` before making any architectural decision.
4. Complete the issue fully — tests passing, code clean, no TODOs left.
5. Close the issue with a brief summary comment of what was done, and remove the `in-progress` label.
6. Move to the next issue.

## Parallel Work

### Modes
- **Sequential mode (Issues #1–#24, `phase: foundation`):** only one build agent works, in strict numeric order. These issues set up the architecture everything else depends on.
- **Exception: #108 (look-dev and art direction sign-off) is part of the foundation.** Do it immediately after #13 closes, before #14. When it reaches its human sign-off step it is labeled `blocked`, and you continue with #14 while a human reviews.
- **Exception: #132 (prototype demo video and screen-test guide) is also part of the foundation.** Do it as soon as #108 is closed (approved by a human), ahead of any remaining foundation or core issue. It ends with its own human review step.
- **Exception: owner feedback on the demo (#136–#139).** Once #24 is closed, these issues and their blockers go first, ahead of other core issues: #27 → #28, #136, #137, #138, then #139 (the re-rendered demo). In parallel mode, prefer them whenever they are eligible. #137 and #139 end with owner review (`blocked`).
- **Parallel mode (starts once #1–#23 are closed and #24's agent work is merged):** #24 may stay open, labeled `blocked`, while only its human go-live steps remain. That does not hold up parallel work, and no other issue may depend on the live server. Up to **4** build agents may work at the same time. Lanes are started only by the **supervisor session**, which the owner authorized; a build agent never starts or spawns other build agents itself.

### Choosing an issue (parallel mode)
An issue is **eligible** when all of these are true:
- it is open;
- it is not labeled `blocked`;
- it is not claimed (no `in-progress` label);
- **every** issue in its `Blocked by` section is closed.

Take the **lowest-numbered eligible issue**. If another agent's in-progress issue is in the same area (for example, both are camp-tier issues, or both are enemies that change the same AI files), you may take the next eligible issue instead, to reduce merge conflicts.

### Claiming
1. Add the `in-progress` label, and comment `Claimed by build agent on branch issue-{number}-{short-description}`.
2. Re-read the issue's comments. If an earlier claim comment from another agent exists, that agent wins. Delete your own claim comment, leave the `in-progress` label in place (it now belongs to their claim), and pick another issue.
3. Never take over an issue another agent has claimed. If a claim looks abandoned (no commits pushed to its branch and no comments for 24 hours), comment on the issue asking a human to release it, and pick another issue.

### Merging
- Every issue merges to `main` through a pull request from its feature branch, and only once CI passes on it.
- Before merging, update your branch with the latest `main` (merge or rebase) and re-run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build`.
- Squash-merge, with a message that references the issue (`Closes #N`).
- If `main` moved while CI was running, update and re-run again. Never merge a branch that is red or out of date.
- **Temporary stopgap (owner decision, 2026-12-23), in force only while GitHub Actions is disabled on the owner's account.** The supervisor may merge without GitHub CI under these conditions:
  - It first verifies the PR head merged into the current `main` in a clean worktree with the same steps CI runs: `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm perf:check` and `pnpm e2e`.
  - It posts the commit SHAs and the result of each step as a comment on the PR before merging.
  - Only the supervisor merges this way. Build agents still never merge.
  - Merges are one at a time, and each re-verifies against the `main` the previous merge produced.

  This clause is removed once Actions is back. From then on every PR needs green GitHub CI again.

#### Actions budget (owner order, #224; additive rules, nothing above is changed)
GitHub disabled Actions on the owner's account after a burst of workflow runs. Never let that happen again. Details are in `docs/ci.md`.
- Never add, edit or trigger a temporary workflow. Only `ci.yml`, `deploy.yml` and `preview-pages.yml` may exist, and a test enforces it. A new workflow needs a human-approved discussion issue first.
- Never use GitHub Actions as compute, and never push throwaway branches to get a CI run. Diagnose locally (bisects, flaky tests, perf, WebKit).
- Batch commits. Push at most about 3 times an hour per lane, and only when you need CI or a checkpoint. Run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` locally before every push.
- Never re-trigger CI by any means: no re-runs, empty commits, or closing and reopening a PR.
- Open pull requests as drafts. A draft runs only the `verify` job. Mark it ready for review when the work is done: that runs `e2e`, `perf`, `docker`, the Pages build and (for deploy changes) the deploy smoke test. Merge only once those are green too.
- The supervisor keeps total workflow runs across all lanes under about 25 an hour.

### Avoiding conflicts with other agents
- **Prefer new files to edits of shared lists.** One file per content definition, ECS system or scare. Registries and indexes should discover files automatically (for example `import.meta.glob` or a generated index) rather than being edited by hand. If a shared list must be edited, add your entry and change nothing else.
- **Keep changes to shared contracts additive.** Shared contracts are: the `@fch/protocol` types and constants, content schema primitives, the sim system order, and `snapshot()` shape. Add fields and types freely. Never rename, remove or change the meaning of existing ones in parallel mode without a discussion issue that a human approves first.
- **ADRs:** take the next free number in `docs/adr/`. If another agent merged the same number first, renumber yours.
- **Merge conflicts:** resolve conflicts in your own changes. If a conflict touches another agent's work and the right resolution isn't obvious from its issue and code, don't guess: comment on your issue, add `blocked`, and stop.
- **Reopened dependencies:** if an issue in your `Blocked by` list is reopened, stop and comment on your issue. Resume once it is closed again.

## Handling Ambiguity
If you encounter something not covered by the issue or bible.md:
- DO NOT guess silently.
- Open a GitHub comment on the current issue explaining the specific ambiguity.
- Add the label `blocked`.
- Stop work on that issue until a human resolves it.

Exception: anything the bible or the issue explicitly marks as **agent's choice** (e.g., numbers, balance, content names, roster details, UI layout) is yours to decide. Record the decision in the issue's closing comment. Record it in `docs/adr/` if it is architectural.

## Definition of Done (per issue)
- [ ] All acceptance criteria in the issue are met
- [ ] Code is committed with a descriptive message referencing the issue number
- [ ] No hardcoded secrets, credentials, or environment-specific values
- [ ] README.md updated if the issue changes public-facing behavior
- [ ] Issue closed with a summary comment
- [ ] `in-progress` label removed and the pull request merged with CI passing

Project-specific additions to Done:
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass at the repo root (once Issue #1 and #2 have created them)
- [ ] Game rules added in this issue live in `packages/sim` and have Vitest coverage
- [ ] New content is defined in `packages/content` and passes schema validation
- [ ] Any new third-party asset is recorded in `ASSETS.md`
- [ ] Any visible change meets `docs/design/visual-quality-bar.md` (owner decision: modern, never pixelated or "crusty"), with native-resolution captures attached to the PR
- [ ] Any visible change attaches `pnpm --filter @fch/client owner-view:shots` captures (iPhone portrait and landscape, day and night, real touch HUD) before and after, and the PR body includes `docs/design/review-checklist.md` filled in item by item by the author

## Branch Strategy
- Work on feature branches: `issue-{number}-{short-description}`
- Merge to `main` only when the issue is fully complete, through a pull request with CI passing (see **Parallel Work → Merging**)
- Never commit directly to `main`
- Never push to another agent's branch

## What You Must Never Do
- Skip an issue or work out of order. In sequential mode, order is numeric. In parallel mode, never start an issue whose `Blocked by` issues are not all closed, or one another agent has claimed
- Deviate from the tech stack in bible.md without opening a discussion issue first
- Mark an issue closed without meeting every acceptance criterion

Project-specific:
- Put game logic in React components, Three.js render code, or Colyseus room handlers. Rules belong in `packages/sim`.
- Let a client decide an authoritative outcome (damage, loot, inventory, recruitment, camp state).
- Special-case behavior on a content ID inside a system. Make the system generic and data-driven instead.
- Use `Math.random()` in `packages/sim` or `packages/worldgen`. Use the seeded RNG.
- Add assets without a compatible license recorded in `ASSETS.md`.
- Show graphic gore on `TEEN` age-band player characters.
- Explain George's fate.
- Start, spawn or coordinate other build agents. Coordination happens only through issue labels, claim comments and pull requests.

## Orientation
- `bible.md`: scope, architecture, non-negotiables, lore, success criteria
- `docs/architecture.md`: how the packages fit together (written in a later issue; keep it current once it exists)
- `docs/adr/`: architecture decision records
- `docs/adding-content.md`: how to add content without touching systems (written in a later issue)
- `docs/design/art-direction.html`: the visual reference (palette, lighting, typography, HUD, creature briefs, camp tiers, zones, gore rules, asset budgets). Follow it for anything visual. It becomes final when a human signs off on #108
- `docs/design/visual-quality-bar.md`: the rendering quality every visible change must meet before the owner sees it
- `docs/design/review-checklist.md` and `docs/design/owner-feedback-log.md`: the item-by-item visual review, and every owner-found miss with the guard added for it
- `docs/process/supervisor-playbook.md`: the supervisor's self-improving review loop (read at the start of every supervisor session); `docs/process/lane-brief.md`: the brief every lane starts from
