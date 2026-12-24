# Supervisor playbook (self-improving)

Owner order, 2026-12-24: "Let's add in guardrails so we can not miss it and every round gets better", and "a light version of RSI, so each round of you improves."

The supervisor (and every build lane) runs on instructions, checks and tests. Sessions end and their memory goes with them; this file doesn't. **Each round, the supervisor improves the system it runs on:** this playbook, the lane brief, `docs/design/review-checklist.md`, the owner-view shot list and the automated tests. Each round has to leave the next one better at catching problems before the owner does.

Every supervisor session reads this file at the start, after `CLAUDE.md` and `bible.md`.

## The loop (one round = one preview or decision put in front of the owner)

1. **Before showing the owner anything:** run `owner-view:shots` on the exact build, fill in `review-checklist.md` item by item, and run an independent reviewer agent. That agent gets only the frames and the checklist, never the authors' descriptions, and is asked "what would a picky player notice?". Fix or file everything found. Tell the owner what is known-bad rather than letting them find it.
2. **When the owner reacts:** compare what they found with what review found.
   - Everything they found that review didn't is a **miss**. Record each one in `docs/design/owner-feedback-log.md` the same day.
3. **Retro on each miss** (5 minutes, written): which step should have caught it, and why didn't it? Then change the system:
   - if the property can be measured, write an automated test (preferred);
   - otherwise, add a shot to the owner-view list, a line to the checklist, or a rule to the lessons below or to the lane brief.
4. **Score the round** in the scoreboard below: misses found by the owner, problems caught before the owner, guards added.
5. **Propose, don't impose:** changes to this playbook go through a PR the owner can see. Guards are only ever added or tightened. Loosening or removing one needs the owner's approval. Bible changes need the owner, as always.

The goal is that owner-found misses per round trend to zero. If a round's misses repeat a class already in the ledger, the guard for that class failed: strengthen it, don't just re-add it.

## Lessons (rules learned the hard way; newest first)

- **2026-12-24: Never approve from a contact sheet.** The supervisor passed the forest's campsites from small sheets. The independent reviewer then found white plants, a figure made of tubes and floating props, all plain at native size. Enlarge every prop, every body and every flashlight-lit plant before approving.
- **2026-12-24: "Fixed" means fixed everywhere it was seen.** The supervisor told the owner the blue patches were gone when the lane had checked one spot. Check the original place, a second place and the other time of day before saying so.
- **2026-12-24: Check each blocker against the diff.** Lanes report while a review is still in their queue. Send reviews with priority `next`, ask for a one-line "read", and tick off each blocker against the new diff and captures before calling it done.
- **2026-12-24: Lighting changes are judged on every material.** Greying plants at night left the ground green, and a companion's beam turned trousers white. Check plants, ground, cloth, skin and bark together, lit and unlit.
- **2026-12-24: Compare options before building.** Three crouch poses on one sheet settled the design in minutes. Ask for a sheet first whenever the look is a judgement call.
- **2026-12-24: Know which build a check ran against.** A leftover owner-view server held the end-to-end suite's port, Playwright reused it, and the suite tested an older build: 7 false failures, and 25 passes that proved nothing. The owner-view script now has its own port (5373), and the supervisor's verify refuses to run e2e when a port is taken.
- **2026-12-24: Say only what was checked.** The supervisor told the owner all 9 reviewer findings were confirmed after viewing five frames at reduced size. Confirm each finding at native resolution, or label it as the reviewer's.

- **2026-12-24: Test the guardrail itself.** The first owner-view run drove the keyboard, which touch emulation ignores, so every frame showed the player standing still. Look at the output of any new check before trusting it.
- **2026-12-24: The independent reviewer earns its cost.** In one run it found 9 problems the supervisor hadn't flagged. Its findings are confirmed by looking at the frames, then filed the same day.

- **2026-12-24: Review what the owner sees, not what the author shows.** Lane captures used chosen angles, landscape, night and look-dev. The owner plays in portrait, in daylight, with the touch HUD. Always review from `owner-view:shots`. (Misses #10–14.)
- **2026-12-24: Measure what can be measured.** The proportions passed visual review twice; the skeleton numbers would have failed in one line. Before any visual judgement, check the measurable facts: rig ratios, framing fractions, prop clearance, emitter positions.
- **2026-12-24: Daylight is the hard case.** Night and fog hide problems. Review the day phase first.
- **2026-12-24: A review comment lists items, not impressions.** "Looks good" passed things that a checklist would have failed.
- **2026-12-24: Smoke-testing the preview isn't reviewing it.** "No errors, average brightness 89" said nothing about quality. The preview gate is the full loop step 1.
- **2026-12-23: Process verify results the moment they finish.** A finished verify sat for 3 hours.
- **2026-12-21: Every brief carries the Actions budget, verbatim.** (Owner order after the account suspension.)

## Scoreboard

| Round                             | Date  | Shown to owner                                                                                  | Owner-found misses                                                           | Caught by review first                                                                                                                                                                                                                              | Guards added                                                                                                                                                    |
| --------------------------------- | ----- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R2 (internal; not shown to owner) | 12-24 | First owner-view run on main `43c53ed` (portrait, day and night), with the independent reviewer | —                                                                            | 9 new problems the owner hadn't reported: camera inside the head, tree hides the player, legs glow at night, specks on the trousers, 9 stray bots, unreadable face, garments merge with skin, slipper shoes, broken crouch → #254, #260, #261, #262 | Lesson: keyboard input is dead under touch emulation, so the shot script drives the stick with touch events                                                     |
| R1                                | 12-24 | iPhone preview from `43c53ed` (run, steering, grounded logs)                                    | 6 (portrait camera, HUD overlap, trees, hair, flat day, proportions and arm) | 0 written down (the log mesh, #247, was found before, but not shown as known-bad)                                                                                                                                                                   | owner-view shots, checklist, ledger, this playbook, quality-bar rule 8, the CLAUDE.md done-line; rig-proportion test and framing test commissioned (#257, #254) |
