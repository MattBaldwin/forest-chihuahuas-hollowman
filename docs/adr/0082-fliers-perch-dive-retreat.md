# 0082: Fliers perch, dive and retreat

- Status: accepted
- Issue: #47 (Needle Crows; follows ADR 0068)

## Context

Needle Crows drop from the canopy onto players. Every enemy so far walks: a character-controller
capsule moved by the AI's steering along nav-grid paths. The issue asks for:

- a cheap flying layer (no 3D navmesh);
- perch, dive and retreat;
- weakness to ranged weapons, and shields that block dives;
- a scare-eligible dive event;
- tests of the cycle.

The worldgen tree species already carry canopy perches tagged `crow`, and
`TerrainQueries.perchesNear` finds them. No ranged weapons (#41), shields (#73) or Scare Director
(#76) exist yet.

## Decision

1. **Flight is a content field.** An enemy's optional `flight` block holds:
   - its perch tag, and how far from home it looks for a perch;
   - a hover height (where it waits with no perch in reach);
   - fly, dive and climb speeds;
   - its dive radius, its rest between dives, and its dive timeout.

   Nothing checks a content ID.

2. **A flier has no feet.** `spawnBody` gives it no `CharacterBody` and no physics capsule, so the
   character motor never touches it.
   - The AI runtime's `move()` flies it straight at `Brain.flyTo` at `flySpeed`, over everything.
   - It never goes below the ground.
   - It hangs still while held (a status) or while striking.
   - Struck down, it drops to the ground at 9 m/s.
   - Hits are unchanged, because the combat core uses the sim's `Hitbox`, not physics.
3. **Three states, appended to `AI_STATES`: `PERCH`, `DIVE` and `RETREAT`.** A flier is only ever in
   these: `enter()` maps `FLEE` to `RETREAT` and any walker state to `PERCH`.
   - `PERCH`: it flies to its perch and sits. Once its rest is over, someone it is alert to within
     `diveRadius` across the ground (beneath it) gets a dive. It never dives on someone standing
     in light it shuns.
   - `DIVE`: it drops at the target's face at `diveSpeed`, following them. Level and in reach, it
     stabs once (one light attack through the normal combat path), holds through the stab, then
     climbs. A dive that cannot strike within `diveTimeoutSeconds` gives up.
   - `RETREAT`: it climbs to the nearest free perch other than the one it left, at `climbSpeed`,
     then rests for `diveCooldownSeconds`.
4. **Perches come from the world.** `AiDeps.perches` is wired to `terrain.perchesNear`.
   - `AiView.perchFor` picks the nearest perch with the tag within `perchRadius` of home. It skips
     perches another flier holds and perches in light it shuns.
   - With none (flat test ground, or no trees near), it waits `hoverHeight` above home. If that
     spot is lit, it moves to a dark spot round home.
5. **The dive is announced.** A new public `ENEMY_DIVED` event carries the flier, its target and
   the point it dropped from, with `scare: true`. It is the Scare Director's (#76) hook: a stinger,
   or tension.

## Acceptance criteria that wait for other issues

- **Ranged weapons (#41).** None exist: there are no projectiles, and `THROW` is unused. A crow
  can only be hit in melee during its dive, which is the opening the issue intends. Making it
  "vulnerable to ranged weapons" needs projectiles first. #41 should let a projectile hit a flier
  wherever it is: fliers have a normal `Hitbox` and `Health`, so nothing here stands in the way.
  #47 stays open for this.
- **Shields.** There is no shield item (a cairn shield is planned in #73). Blocking is a combat
  action with any weapon. A dive from directly above counts as inside the block arc, so a raised
  guard blocks the stab (a test checks this). A shield will block it the same way once it exists.
- **The model (#346).** Creature spawning is off in every shipped preset (ADR 0070). With the dev
  switch on, a crow shows as the shared stand-in. That stand-in is a walker, and its feet reach for
  the ground below.

## Consequences

- The protocol, content-schema and `AiView` changes are all additive.
- `AI_STATES` grows by three. Other enemy branches that append to it (#49, #50) need a mechanical
  rebase, whichever merges later.
- A flier costs less than a walker each tick: no path finding, no stuck checks, no separation.
