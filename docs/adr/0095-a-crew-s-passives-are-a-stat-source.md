# ADR 0095: A crew's passives are a stat source, worked out from the party

- Status: accepted
- Issue: #458 (split from #65)

## Context

Every chihuahua type has a passive in content: stat modifiers for its owner (`ChihuahuaDef.passive`,
#32). The bible says passives apply only while the chihuahua is in the party, and a chihuahua that
is taken (#71) is out of play. The party store (#64) keeps each player's members by `playerId`; the
equipment pipeline (#17) already works a player's stats out from their gear plus extra modifier
sources (`EquipmentDeps.modifierSources`, progression's perks).

Passives must survive late join, reconnect, downed and respawn without ever counting twice, and
leave the tick budget alone with 10 players and full crews.

## Decision

- **A modifier source, not a stored bonus.** The crew (`packages/sim/src/chihuahua/crew.ts`) is one
  more `ModifierSource`: the modifiers of every member of the owner's party that is not `taken`,
  read from content. The owner's stats are always worked out from scratch (base, then gear, then
  every modifier's ADD, then every MULTIPLY: perks, then the crew), so nothing is ever added twice,
  whatever happens to the body.
- **Two members with the same passive each give theirs** (two Light Feet: ×1.04 twice), by a
  content value, `session-preset.chihuahuaEncounters.crew.samePassive` (`EACH`; `ONCE` counts a
  type's passive once), so balance can change it without code. Diversity bonuses are Pack Bond's,
  later.
- **A raised maximum never heals.** Only `STAMINA_MAX` is a maximum a passive can touch today (no
  passive changes health or carrying). The stamina system already keeps what the player has when
  the maximum rises and cuts it to a lowered maximum; tests hold it to that through taking, giving
  back and dismissing in turn.
- **Stats follow the party at once.** The party store calls `onChanged(playerId)` whenever who
  counts changes (recruited, sent home, dismissed, taken, given back); the sim refreshes that
  owner's stats in the same tick, and `EQUIPMENT_CHANGED STATS` goes out only when a figure moved.
  A tick does no passive work: nothing is recomputed while nothing changes.
- **The party is the player's, not the body's.** Keyed by `playerId`, it is kept while down, after
  respawn, while disconnected and across leaving and joining again; `addPlayer` refreshes stats once
  the entity has its player's id.
- **Taken** is an additive `PartyRecord.taken`. A taken member stays in the party and its passive
  does not count. `Sim.setPartyMemberTaken` is for #71, which decides when.
- **Dismissing** is a `PARTY_DISMISS` intent (additive; `PARTY_CHANGED` reason `DISMISSED`). The
  member leaves the party and its passive ends in the same tick. A wild chihuahua of its type
  appears 1.5 m from its owner, at their left, else their right, behind or a diagonal: the first
  spot on walkable ground of the AI's grid (props and walls are solid there), with a clear line
  from its owner, clear of the fire and 0.7 m from any other body. With none clear there is no
  body and the member just goes. It walks off, away from its owner, to a walkable spot
  `crew.dismissWalkMetres` (24) out (the AI's `setHome`). It is then a leaving encounter: gone once out of sight or after 30 s, and it keeps
  away from that owner until tomorrow. `PARTY_SEND_HOME` keeps its meaning (making room; no body).
- **A start can give a crew** (`PlayerStartState.crew`, chihuahua type ids, at most
  `MAX_PARTY_SIZE`), only to a player whose party is empty, so rejoining never doubles it. It is
  for the midway start and the perf room. The perf room now gives every player a full crew.
- **Off in every shipped preset.** Nothing fills a party unless chihuahua encounters are on (a test
  switch) or a start gives a crew; no shipped preset does either, so nobody has passives.

## Consequences

- Any later stat source (Pack Bond, a chihuahua's level) is one more `ModifierSource` and one more
  `onChanged` call; the order inside a source does not matter, because all ADDs come before all
  MULTIPLYs.
- A save system writes `PartyRecord`s as they are; `taken` is absent when false.
