# 0081: Packs, shrieks and weakness to area attacks

- Status: accepted
- Issue: #49 (Rattlers; follows ADR 0068 and ADR 0070)

## Context

Rattlers are twisted toys that hunt in packs. The issue asks for:

- packs that spawn together and swarm;
- a shriek that alerts nearby enemies and raises Dread;
- attraction to noise lures;
- weakness to area attacks;
- a rattling spatial cue heard before they appear.

The bible bans special-casing on content IDs, so each part has to be a generic, data-driven rule
that a later creature can reuse. The Dread meter does not exist yet.

## Decision

1. **Packs are a table-entry field.** An enemy-table entry may set `pack: { min, max }`.
   - When the spawner picks a pack entry, it spawns that many in one run, in a ring 1.2 m round
     the first.
   - Every member passes the same "may stand here" check as the first (`mayStand`): not kept
     clear (`blockedAt`, #46), walkable for it, not watched, and out of light it shuns.
   - A pack never goes past the number of enemies wanted round the players.
   - The same enemy can come alone from another table.
2. **Swarming is an AI field.** `ai.swarm.spread` sets it.
   - On entering CHASE, a swarmer picks its own place on a ring round its target (twice
     `spread`, 2.8 m for Rattlers). The place is within 120° either side of where it comes from,
     spread by entity id with the golden angle.
   - It runs to that place first, then goes straight in. So a pack arrives from all round, not
     in a bunch from the front. A test compares the arc they arrive over against the same toy
     without swarming.
   - **It gives the place up for the rest of the chase**, and goes straight in, as soon as any
     of these holds:
     - it is there (within 1 m);
     - it is already nearer the target than the ring;
     - the place is somewhere it cannot stand (deep water, inside a wall, light it shuns);
     - it has no path there (`blocked`);
     - it has taken the time the run there should take, plus 2 s.
   - So a place across a fence or out in a lake never keeps it from biting, and a target
     running away cannot drag the place along out of reach. A state test pins each rule.
     Integration tests check that a pack against a wall and a pack at a shoreline bite with
     every member within a few seconds, and that a swarmer swings at a fleeing target no later
     than a plain chaser, plus the limit.
   - **A lone Rattler** (a survivor, or a pack of one) chases as any other chaser does, with a
     short, bounded detour to its place. Measured against the same toy without `swarm`, from
     12 m away, it first swings 0.4 s later at a target standing still (2.95 s against 2.55 s),
     0.5 s later at one moving away at 2 m/s, and 0.3 s later at one moving away at 3.6 m/s
     (the player's walk).
   - **Balance note (no change here; #369, for the balance pass #99).** "Swings" above means
     it reaches its attack, not that the blow lands.
     - No melee chaser lands a blow on someone moving steadily away from it at 1.75 m/s or
       more, and a Rattler lands none at 1.5 m/s or more. That holds even though both run
       faster: Hollowed 5.6 m/s, Rattler 5.2 m/s.
     - The player walks at 3.6 m/s and sprints at 6.4 m/s (`movement.ts`), so an ordinary
       walk escapes every melee enemy without spending stamina.
     - The likely cause: the target walks out of the blow's sweep during the wind-up.
3. **The shriek is an AI field and replaces the pack call.** It is set by
   `ai.shriek: { radius, noiseRadius, cooldownSeconds, dread }`. When a shrieker gives chase and
   its cooldown is over, it shrieks instead of calling its pack:
   - it calls its faction (`callPack`) within the shriek's radius;
   - it makes a noise of `noiseRadius`;
   - it emits `ENEMY_SHRIEKED` with the enemies it alerted, the players within the radius
     (`heardBy`) and `dread`.
   - Enemies it alerts do not shriek in turn, because `called` stops the cascade.
   - **Dread is a hook.** `ENEMY_SHRIEKED.dread` is the amount for the Dread meter to add to each
     player in `heardBy`, once the meter exists. No rule reads it yet.
4. **Lures need no new rule.** Perception's `hearing` already multiplies every noise's radius,
   and a lure is a noise with no source. Rattlers have `hearing: 3`, so a lure draws them from
   three times as far as a Hollowed. A test checks this.
5. **Area weakness is a combat rule on the defender.** An enemy's `areaWeakness:
{ minArcDegrees, multiplier }` is stored on `DamageResistance.area`. In `resolveHit`, a blow
   whose swing is at least that wide does `multiplier` times its damage, before armour.
   - "Area attack" means the swing's arc. That is already data on every move.
   - With the Rattler's 80°, the two-hander's swings (90° and 120°) and the club's heavy swing
     (100°) count. Fists (30°), a thrown stone and the club's light swing (70°) do not.
6. **Clients learn which enemy each entity is.** A new public `ENEMIES` event carries
   `{ entity, enemyId }`:
   - one entry is sent on each spawn;
   - the whole list (`sim.enemySync()`) is sent on join, the same pattern as `WILD_CHIHUAHUAS`.
   - A sound emitter's `ENTITY` anchor gains an optional `enemy` filter. The rattle loop
     (`sound-emitter.rattler`, about 40 m) plays only on Rattlers.
   - **Voices.** The client had no limit on entity loops: each one in range is one buffer
     source, gain, filter and HRTF panner. A sound emitter now takes an optional `maxVoices`,
     and only that many of its anchors, the nearest, sound at once. The others fade to silence
     and release their nodes after `STOP_AFTER_SILENT`. Rattlers have `maxVoices: 4`.
     - One full pack (3 to 5) is at most 4 rattle loops.
     - Two packs are still 4: the nearest four.
     - A test puts six Rattlers in range and hears exactly four loops, and the next nearest
       takes the place of one that leaves.
   - The client store is display-only and decides nothing.

## Consequences

- All the protocol, schema and component changes are additive:
  - new events `ENEMY_SHRIEKED` and `ENEMIES`;
  - optional schema fields;
  - a new `DamageResistance.area` field.
- Any later creature can use these fields without a code change. For example, Needle Crows (#47)
  could flock with `pack` and `swarm`.
- Rattlers have no model yet; that waits for #346. Creature spawning stays off in every shipped
  preset (ADR 0070), so a normal game has no Rattlers. With the dev switch (`?creatures=on`) they
  show as the stand-in every enemy without a model uses, and they rattle.
- `ENEMY_SHRIEKED` plays no sound of its own yet. A shriek recording and the Dread rise will be
  added once the Dread meter lands.
