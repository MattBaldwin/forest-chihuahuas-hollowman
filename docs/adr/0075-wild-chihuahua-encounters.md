# 0075. Wild chihuahua encounters: a guaranteed first, a growl before a bite, never beaten

- Status: accepted
- Issue: #64 (part a: encounters and wild behaviour; recruitment, naming and the party are part b)

## Context

Chihuahuas are met in the forest before they are recruited (bible → Chihuahuas). Each type's
content already says where and when it may appear (`spawn` rules with zone, weight, phases,
weather and story flags), and each zone says how likely each rarity is
(`chihuahuaRarityWeights`). The owner's playable test (#308) asks that a new player can earn a
first chihuahua inside a 15-minute game from scratch. Owner decisions for this issue: warn before
biting; a bark that carries about 35 m; hurting one makes it flinch and yield, never bleed or
fall.

## Decision

**One module, all data.** `packages/sim/src/chihuahua/encounters.ts` picks and paces encounters.
It reads only content: the chihuahua types, the zones, and the session preset's new
`chihuahuaEncounters` block (timings, distances, the guarantee, the body, warning and bark
numbers). Nothing in it names a chihuahua type.

- **Picking:** first a rarity, by the zone's weights among the rarities that have a type able to
  appear there now; then a type of that rarity, by its spawn rule's weight. Seeded (the sim's
  `chihuahua-encounters` RNG fork). A Vitest test draws 10,000 times for every zone and phase and
  checks every rarity within 3σ of its weight, no type outside its own zone and phases, and nothing
  legendary before ring 4.
- **Pacing:** each player has at most one encounter of their own at a time. It appears 25–45 m
  away, out of every player's sight, on ground it can stand on. Once it leaves (walked away from,
  or yielded), that player's next comes after a 4–6 minute cooldown. Encounters are owned by
  `playerId`, never by an entity id. An owner who is down (or defeated) keeps theirs: it stays
  beside them, but a downed player startles nothing and is given no new one. One mid-recruitment
  must not vanish because its owner fell.
- **The first is guaranteed.** In a new game, from 30 s to 150 s: a common, in ring 1 or 2, whose
  ask a new player can meet there (a trial, which works solo, or an offering made only of wood,
  fibre or stone). If none can be placed out of sight by the deadline, it may appear in sight, and
  at any phase. The guarantee holds until the player recruits one or makes one yield; merely
  meeting one doesn't count. If a first leaves without either, another such comes after
  `first.retrySeconds` (60–90 s) rather than the full cooldown. A test start or a save is already under way, so its first comes at once. Tested over 200 seeds.
- **Off until it is ready.** `chihuahuaEncounters.enabled` is false in every shipped preset (like
  `enemySpawns`, ADR 0070). Test-kit builds turn it on for one game: Test starts → Chihuahuas,
  or `?chihuahuas=on`.

**Behaviour reuses the enemy AI.** A wild chihuahua is an enemy body the AI drives. The preset
names its body (`enemy.wild-chihuahua`), and the type's `baseStats` replace its health, bite,
bite rate, speed, armour and senses (`wildBody`). The content changes are all additive:

- A new temperament, `GUARDED`, holds its ground, turns to watch whatever it notices, and fights
  only a foe that provoked it, for `provokedSeconds`, then walks home.
- **Warn, then bite.** Sprinting within 3.5 m brings `CREATURE_WARNED`, with 1.5 s to back off.
  Still that close when the time runs out, it is provoked (`CREATURE_PROVOKED`). Backing off calms
  it. Part b's wrong offer calls the same warning (`Sim.warnCreature`).
- **A hit provokes at once**, with no warning.
- **Never beaten.** A new `Health.floor` (generic: no blow takes a fighter below it) is set at a
  quarter of its health. There it flees (`fleeBelowHealth`), fights no more, and leaves that
  player's game for the rest of the day. It is never `DEFEATED`, so it is worth no kill XP. Its
  gore profile is `gore-profile.none`: no blood, no wounds, no dismemberment.
- **No quarry for the Hollowed.** `ignoredByEnemies` keeps other enemies from noticing it. A fight
  with something that cannot be beaten would never end.
- **It barks to be found:** `CHIHUAHUA_BARKED` (position, type, radius 35 m) every 8 s while a
  player is within range. The client plays the existing bark recording from there, and the growl
  on a warning. All three events are public and additive.

**Drawn as a chihuahua, with no wire change.** Wild chihuahuas carry the existing `CHIHUAHUA`
entity kind, so the client draws them with the look-dev stand-in (#108: 23 cm at the shoulder),
posed by the combat action (a lunge to bite, a flinch from a blow). Aim assist and creature sounds
look only at `ENEMY`, so they leave chihuahuas alone. The snapshot carries no chihuahua type yet.
The bark event names it, and part b adds what its screens need.

## Consequences

- Part b (recruitment, naming, the party) builds on `Sim.wildChihuahua(eid)`, `Sim.warnCreature`,
  the encounter's owner, and the yield rule (a duel must not knock it out: it cannot be).
- Weather conditions and story flags are always empty until those systems land. Rules that need
  them wait, and are tested to.
- The on-screen bark cue (direction, for players without sound) and the warning cue are client UI
  for part b's screens. Part a ships the events and the sound.
- Every number is agent's choice for the balance pass: they live in the preset and the body
  enemy, not in code.
