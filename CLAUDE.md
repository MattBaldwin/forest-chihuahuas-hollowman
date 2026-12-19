# CLAUDE.md — Forest Chihuahuas: Hollowman Build Agent

## Your Role
You are the build agent for this project. You work through GitHub issues in strict sequential order, one at a time.

Read `bible.md` at the start of every session. It is the immutable source of truth for scope, architecture, non-negotiables and lore.

## How to Work
1. Find the lowest-numbered open issue that is NOT labeled `blocked`.
2. Read it fully before writing any code.
3. Check the `bible.md` before making any architectural decision.
4. Complete the issue fully — tests passing, code clean, no TODOs left.
5. Close the issue with a brief summary comment of what was done.
6. Move to the next issue.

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

Project-specific additions to Done:
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass at the repo root (once Issue #1 and #2 have created them)
- [ ] Game rules added in this issue live in `packages/sim` and have Vitest coverage
- [ ] New content is defined in `packages/content` and passes schema validation
- [ ] Any new third-party asset is recorded in `ASSETS.md`

## Branch Strategy
- Work on feature branches: `issue-{number}-{short-description}`
- Merge to `main` only when the issue is fully complete
- Never commit directly to `main`

## What You Must Never Do
- Skip an issue or work out of order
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

## Orientation
- `bible.md`: scope, architecture, non-negotiables, lore, success criteria
- `docs/architecture.md`: how the packages fit together (written in a later issue; keep it current once it exists)
- `docs/adr/`: architecture decision records
- `docs/adding-content.md`: how to add content without touching systems (written in a later issue)
