# Owner feedback ledger

Every problem the owner found that review should have caught, and the guard that now catches it. **Each round of review has to be better than the last:** a complaint is closed only when a guard exists. That guard is an automated test, a shot in `apps/client/scripts/owner-view-shots.ts`, or a line in `docs/design/review-checklist.md`, so the same class of problem can't reach the owner twice.

When the owner reports something:

1. Add a row here, the same day.
2. Ask: _which guard should have caught this, and why didn't it?_ Then add or strengthen one. Prefer an automated test whenever the property can be measured.
3. Link the issue that fixes it.

| #   | Date  | Owner found                                                 | Why review missed it                               | Guard added                                                                                              | Fix             |
| --- | ----- | ----------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | 12-20 | Renders looked pixelated, "crusty old graphics"             | No written bar                                     | `visual-quality-bar.md` rules 1–6                                                                        | #158 and others |
| 2   | 12-21 | Black screen on iPhone                                      | Desktop-only captures                              | iOS WebGL emulation in e2e (`ios-webgl.ts`)                                                              | #215            |
| 3   | 12-21 | No touch controls on a mobile-first game                    | Desktop-first review                               | Touch HUD e2e                                                                                            | #219            |
| 4   | 12-22 | Bodies clipping, hand flicker on the flashlight, odd crouch | Look-dev scenes, not the real game                 | Quality bar rule 7, closeup shots                                                                        | #211/#223       |
| 5   | 12-22 | Inventory icons read as generic iPhone icons                | No style check for UI art                          | Checklist: UI art                                                                                        | #194            |
| 6   | 12-23 | Avatar slides instead of turning; run is a lope             | Gait checked as numbers, not watched               | Gait tests, checklist: motion                                                                            | #231            |
| 7   | 12-24 | Water sound everywhere, with no visible water               | No audio review at all                             | Checklist: audio; positional-emitter test in #242                                                        | #242            |
| 8   | 12-24 | No splashes or ripples in water                             | No interaction review                              | Checklist: world responds                                                                                | #242            |
| 9   | 12-24 | Floating logs                                               | Props never checked against the terrain            | Worldgen grounding test (12 seeds)                                                                       | #243            |
| 10  | 12-24 | Portrait camera frames the sky; HUD overlaps                | Only landscape and night captures                  | Owner-view shots (portrait + landscape, day + night); framing test in #254                               | #254            |
| 11  | 12-24 | Trees read as clip art                                      | Environment never reviewed in daylight, from below | Owner-view `forest-idle`; checklist: environment                                                         | #255            |
| 12  | 12-24 | Hair reads as a striped helmet                              | Night captures hid it                              | Owner-view day shots                                                                                     | #195            |
| 13  | 12-24 | Flat grey day scene                                         | Night captures hid it                              | Owner-view day shots                                                                                     | #232            |
| 14  | 12-24 | Flashlight arm deformed; legs too long; disproportioned     | Never measured the skeleton; trusted the mesh work | Rig-proportion, stance and flashlight-arm tests (#257); checklist: proportions with a silhouette overlay | #257            |
