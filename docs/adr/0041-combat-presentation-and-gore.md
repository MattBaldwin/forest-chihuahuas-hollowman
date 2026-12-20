# ADR 0041: Combat presentation and gore follow the authority's events through one decision function

- Status: accepted
- Issue: #40
- Related: ADR 0021 (lighting), ADR 0029 (context loss), ADR 0030 (software Low preset), ADR 0031
  (combat core), ADR 0034 (capability-checked formats), ADR 0038 (procedural pose layers)

## Context

Combat (#39) decides every hit, block, parry, dodge and defeat in `packages/sim` and reports
them as events (`ENTITY_DAMAGED`, `ATTACK_STARTED`, `ATTACK_PARRIED`, `ENTITY_DEFEATED`) and as
each fighter's `combat.action` in the snapshot. Nothing showed them. The game is 18+ with gore in
scope, but bible Non-Negotiable 8 forbids graphic gore on `TEEN` player characters, through a
content-defined policy and never special-cased in rendering. Enemies (#44) do not exist yet, and
creature gore must be data per enemy.

## Decision

1. **One pure decision function.** `resolveGoreTreatment(rules, settings, event)`
   (`apps/client/src/combat-fx/gore-treatment.ts`) decides blood level, spray, splat, pool, the
   part to sever, sparks, embers and the body treatment (`COLLAPSE`, `FADE`, `CUT_AWAY`) for one
   moment. It is given rules, never an age band or a content id. Every effect asks it first.
   `Reduce gore` caps blood at minimal, forbids dismemberment and fades, for every entity.
   Table tests cover every combination of rules, settings and events, including the required
   test that a downed `TEEN` never gets dismemberment or heavy blood.
2. **Rules are content.** Players follow the `gore-policy` of their appearance's age band
   (`gorePolicyFor`). Creatures follow a new `gore-profile` type with the same four fields,
   plus blood and wound colours and data-driven `sever` rules (hit location → part, damage
   share, killing blow only). Exactly one profile is the `fallback`, used by any fighter that
   names none: every enemy until #44 gives enemies a `goreProfile`. `goreProfileFor(content,
id?)` does the lookup, so no system names `gore-profile.flesh`.
3. **Presentation follows the authority.** `CombatPresenter` subscribes to
   `GameSession.onEvents` (additive) and maps events to treatments and pooled effects. Animation
   is driven by the snapshot's `combat.action` (prediction's for the local player). No protocol,
   snapshot or sim change: the net budget is unchanged.
4. **Pooled and warmed.** Particles (blood, sparks, embers) are instanced, velocity-stretched
   quads in fixed pools; decals (splats, pools) are an instanced ring that follows the ground's
   slope. Textures are procedural RGBA8 with mipmaps (no capability-sensitive format, ADR 0034;
   pixels kept, so a restored context re-uploads them, ADR 0029). A severed piece is cut from
   the character's own skinned mesh (baked into bone space), with a wound cap; at most 8 live.
   The shader warm-up compiles a faded (transparent) body of each frame holding a faded
   flashlight (kept, not disposed, until the scene goes, so its programs stay compiled), a
   severed head, arm and leg, a wound cap and both particle materials, so nothing compiles
   mid-play (checked by e2e).
5. **Body treatments.** `COLLAPSE` plays the death clip and spreads a pool. `FADE` eases the
   body to 22% opacity over 1.1 s after 0.5 s (a downed body stays faintly visible: it can be
   revived). `CUT_AWAY` fades the body and, for the local player, cuts the screen to a dark
   vignette for 1.4 s, then holds it at 55%. A fighter whose action leaves `DEFEATED` is
   restored (unsevered, opaque). A faded body draws depth-only twins of its solid skinned parts
   just before its own surfaces in the see-through pass (after ground decals), so only its
   nearest surface blends: overlapping layers (shoes, a shirt over skin) do not stack into
   solid patches. Cut-out hair cards fade by opacity² with their alpha cut scaled to match.
6. **Impact feel.** Hit-stop (35–110 ms, 120 ms on a parry) freezes both fighters' animation
   only; camera shake is felt only by a player who dealt or took the blow. Both scale with the
   share of health the blow took, and the **Camera shake and hit-stop** setting (Full, Reduced,
   Off) scales them. `prefers-reduced-motion` turns shake off and caps hit-stop at Reduced.
7. **Combat animation on the #198 pipeline.** Attack, heavy attack, block, dodge, stagger,
   defeated and a partial-weight flinch play over locomotion from the same CC0 clips. The guard
   pose holds the forearms forward and out like `ARMS_CLEAR` (0 mm of clipping). Clips that
   leave the feet (the roll, the death fall) are **fitted at load** so the lowest skinned vertex
   rests on the ground at every key (`body-ground.ts`), and foot contact stands aside while they
   play: on foot contact the roll floated up to 0.7 m and the fall sank 0.3 m. The fit costs
   20–70 ms per rig, once, while loading. Pose tests cover every combat clip on both bodies:
   arms ≤ 1.5 cm into the body, soles (or the whole body) within −4/+2 cm of the ground.
8. **Retargeting samples play-once clips without wrapping.** The retarget and fit mixers looped,
   so `setTime(duration)` wrapped to frame 0 and every play-once clip's last key was the standing
   rest pose: a clamped death clip snapped the body upright. They now play once and clamp.
9. **A sparring ground for tests and review.** `?spar=1` (dev and e2e builds only, like
   `?kit=1`) spawns scripted sim combatants round the single player: a duelist, a target and an
   executioner standing over a `TEEN` test player. They are ordinary fighters with fixed buttons;
   the sim decides every outcome. Enemies draw as a hollowed stand-in body until #44/#46. The
   duelist's blows are light (1 damage), so it tests a block without downing a reviewer. Review
   captures (`pnpm --filter @fch/client combat:shots`) play the fight in a small window, then hold
   one instant (`__FCH_HOLD__` stops frame time; the single-player authority is paused) while a
   3200×1800 frame renders on the CPU rasterizer.

## Consequences

- A new creature's gore is a `gore-profile` definition; a new body treatment or effect is a
  change to the decision function and its tests, never to a renderer branch.
- `Reduce gore` and the impact setting apply to every entity with no per-entity code.
- Severed pieces reuse the character's materials without skinning: one more program per body
  material, compiled at warm-up.
- The `TEEN` rule holds at three layers: the content check on the teen policy, the decision
  function's tests, and the presenter test that drives a downed teen through real events.
