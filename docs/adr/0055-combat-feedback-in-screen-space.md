# ADR 0055: Combat feedback sized in screen space, a block flash, and a rim on faded bodies

- Status: accepted
- Date: 2026-12-24
- Issue: #251
- Related: #40 (combat presentation), #137 (owner review), #219 (touch controls), bible
  Non-Negotiable 8 (teen gore rule)

## Context

The #40 re-capture on an iPhone 13 in landscape (PR #250) showed that combat feedback could not
be read at phone scale from the gameplay camera. The block spark was invisible, blood on a hit
was a few pixels, and the downed teen's 22% fade almost vanished. Every effect was sized in
world metres. At 844×390 CSS px and the follow camera's 3–5 m, a 3 cm droplet covers about two
CSS pixels.

## Decision

1. **A new content type, `combat-feedback`, holds the tuning.** There is exactly one definition
   (`combat-feedback.default`), and the presenter reads it through `combatFeedbackFor`. Nothing
   in it is keyed to a content id or an age band. It holds presentation only. The sim still
   decides every block, hit and defeat.
2. **Screen-space floors.** A pooled particle can carry `minPx`, its smallest width on the
   screen in CSS px. Each frame its quad grows to `minPx × distance × 2·tan(fov/2) / viewHeight`
   wherever its world size would draw smaller. The presenter gets the view height from the
   renderer's resize events (`setViewport`).
   - Sparks have one floor (`sparkMinPx`).
   - Blood droplets and the wound's mist have a floor per **blood level** (`bloodMinPx`,
     `mistMinPx`). The level still comes from `resolveGoreTreatment`, so a teen's `MINIMAL`
     spatter gets the smallest floor. The floor never adds droplets. A content check rejects a
     lower level with a bigger floor than a higher one.
3. **A block flash.** A blocked blow or a parry spawns one additive glow, sized on the screen
   (`blockFlash.px`) and lasting `blockFlash.seconds`. It is bright enough (`strength` above 1,
   not tone-mapped) for the bloom to pick it up, so it reads as a short light.
   - It is not a real `PointLight`. The light budget (ADR 0021, #28) pools a fixed number of
     point lights that the campfire, lanterns and torches compete for. On the software tier
     there is only one. A flash taking a slot would dim the camp for a frame, or would add a
     light and change every lit shader.
   - The glow uses the sparks' program with another map, so no new shader compiles.
   - It draws without a depth test, over the two fighters, because it lasts a fraction of a
     second and must not be clipped by their bodies.
4. **A block always reads.** `resolveGoreTreatment` used to show nothing for a blow that did no
   damage, including one the block absorbed entirely (light blows against armour). A blocked
   blow now always throws sparks and the flash.
5. **A block nudge (hit-pause and camera nudge).** #40 already had hit-stop and shake. A block
   that let through only a scratch was barely felt. `impactFeel` now takes a floor
   (`blockNudge`: a shake strength and a hit-stop in ms). The floor applies to a blocked blow
   when the local player is the blocker or the attacker.
   - The impact-effects setting still scales the floor or turns it off.
   - Reduced motion still removes the shake and shortens the hit-stop.
   - The art direction does not rule out shake or hit-pause. Chromatic aberration is the only
     camera effect it restricts.
6. **A rim on faded bodies.** While a character is faded (downed or dying with `FADE` or
   `CUT_AWAY`), its lit materials add a fresnel term before the colour is written:
   `rim = (1 − |N·V|)^power`, which grows in with the fade.
   - The rim adds `color × strength` and lifts the edge's alpha toward 1 by `opacity`.
   - The colour is the art direction's moonlight, the "cold rim" token.
   - The silhouette survives at the 22% floor without making the body solid.
   - The patch (`characters/ghost-rim.ts`) wraps the material's compile hook and program key
     only while it is faded. Standing again, the exact original hooks are restored. Three's
     default program key is the hook's source text, so a wrapper left in place would key a
     standing body to a new program that compiles mid-play.
   - The faded variant is the one the shader warm-up already compiles, because it fades its
     stand-ins.
7. **Hit blood that reads from the attacker's camera, at adult blood levels only.** Bigger floors
   didn't help: 7 px droplets merged into a blob, and a bigger mist sat behind the body. The
   spray left the struck body's far side, away from the attacker's camera, in a dark red
   (`#6e0d0d`) that vanished against firelit ground. Two data fields on `gore-profile` change
   that. The presenter applies both only at `LIGHT` and `FULL` blood:
   - `sprayColor`: droplets and mist in the air use the palette's blood (`#9b1616`, art
     direction). Ground marks and pools keep `bloodColor`, the darker red, as if drying.
   - `entrySplash`: that share of the droplets (a third for flesh) leaves back out of the entry,
     toward the attacker's side, up and out along the swing, so it clears the silhouette. The
     rest keep the exit cone. Each droplet takes the same random draws either way, so a spray
     with no splash is unchanged.
   - **Shown as that colour on the screen.** Every pixel goes through the post stack: exposure,
     AgX, then the grade LUT in sRGB. A material's `toneMapped: false` does nothing there.
     AgX turns `#9b1616` into a dusty rose (about `#a9332b`, rosier still after the old 30%
     "air" desaturation). `engine/look/screen-color.ts` models the chain and solves for the
     scene colour that lands on the palette's red. AgX's gamut compression keeps about
     `#9b2921` as the nearest it can show. The scene passes it to the presenter as
     `screenColor`, asked once per colour.
   - **Drops, not petals.** Adult blood has its own pool (`blood-drops`): the same program as
     the old droplets, with a nearly hard-edged dot.
     - Mostly small round drops and a fifth streaks, with stretch cut and tied to speed. The
       mix is content (`combat-feedback.adultDrops`): drops per droplet (3), and each drop's
       own floor. Most get a fine 1.5-2 px and about one in six the level's `bloodMinPx`, so the
       size spread survives the floor instead of becoming confetti. Streaks are at least 3.2
       times as long as wide (pools take an optional `aspect`). Each drop's shade is 0.65-1 of
       the colour, so overlapping drops don't merge.
     - Each starts from its own point near the wound, 12-60 ms after the blow (pools take an
       optional `delay`), so the hit flash comes first.
     - Speeds are spread about 3x, and drops live 0.35-0.6 s, so they arc and fall.
     - One small mist puff.
   - `MINIMAL` blood (a teen player's, or `Reduce gore` for anyone) never takes this path and
     ignores both fields. Its spray is exactly main's. A test checks that a teen's droplets,
     colours and ground marks are identical to before, and that nothing lands in adult blood's
     pool.
8. **A hit flash.** A blow that lands (not blocked, some damage) spawns a small pale flash at the
   wound (`hitFlash`: smaller, quicker and paler than the block flash). It is the same pool and
   program as the block flash. It is not gore, so every age band gets it. "I hit" then reads on
   any background, without depending on the blood.

## Consequences

- Effects stay readable from a phone in landscape to a desktop monitor without per-device
  tuning. On a large screen the floors rarely apply, because the world size already exceeds
  them.
- The flash and rim are cheap: one extra instanced quad pool of 8, and a few ALU ops on faded
  bodies only. `perf:check` budgets are unchanged.
- Review captures now come from the real touch HUD, with the default follow camera and the fight
  driven through the on-screen buttons (`SHOTS=touch pnpm --filter @fch/client combat:shots`).
  This is how a phone player sees it.
- Tuning is in `packages/content/src/defs/combat-feedback/default.ts`. Changing a value needs
  no code change.
