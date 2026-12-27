# 0083: The camp fire burns fuel, and its light makes a safe zone

- Status: accepted
- Issue: #52 (campfire fuel, light radius, safe zone; builds on ADR 0068's light response and #32's
  light sources)

## Context

The camp fire has so far been a light of fixed size that never goes out (`light.campfire`, #32).
#52 gives it fuel that burns down, a light radius that follows the fuel, a safe zone creatures
keep out of, and feeding and relighting. Camp tiers (#53) do not exist yet. The client already
draws the fire itself (`CampfireView`), and no button for feeding exists. The HUD lane owns the
interact prompt.

## Decision

**One light model.** The fire is an entity at the camp's centre with #32's `LightSource`. Its
fuel is that light's fuel, and the light system burns it and puts it out. The campfire module
(`packages/sim/src/camp/campfire.ts`, system `campfire` right after `light`) only sizes the light
from the fuel, keeps the safe zone, and handles the two intents. Every light query sees the fire as
it is: crows' and Snot Meat's AVOID rule, the Hollowed's stun, and the spawner's "not in light".

**Numbers are content.** A `campfire` content type gives:

- per tier: full radius, fuel capacity and burn rate. The tier is a plain input, always 1 until #53;
- the shape of the burn-down: full down to `fullAtShare` of the fuel, then a smoothstep down to
  `emberShare` of the radius. It never jumps;
- how fast it grows back when fed (`growPerSecond`; it never pops to full);
- the light level that bounds the safe zone (`safeLevel`);
- how close a player must be to feed it.

Fuel is an item's `fire.fuelSeconds`; a starter (the torch) is `fire.starter`.

**The safe zone** is where the fire's own light, by #32's falloff, is at least `safeLevel`:
`r · √(1 − √(safeLevel / intensity))`, about 0.74 of the light radius. `fearsFire` on an enemy
definition opts it in. The five Hollowman minions do; the wild chihuahua and the
practice Hollowed (a plain test enemy) don't. For one creature the keep-out is the zone grown by its body radius (`fireBars` is the one
test of it). In the AI runtime:

- A* never expands a cell inside it, unless it is heading out. Smoothing never cuts across it;
- a goal inside it is moved to just outside, and the state is told it was blocked;
- no step, crowd push or spawn lands inside it;
- a creature inside it (the zone grew, or it was lit round it) runs straight out from the centre
  at run speed, whatever it was doing. It keeps whatever it carries, and nothing teleports.
- **The freeze wins.** A creature that is held where it is inside the zone stays frozen there.
  Held means watched (the stalker rule, non-negotiable in the bible) or pinned by a `heldBy`
  status. It didn't enter the firelight; the light grew over it. It walks out the moment it is
  free. This works generically from `watched`, not by name, so Snot Meat and Bark Skins behave
  alike, and with two players either one looking holds it;
- nothing strikes from inside the zone. A creature in there presses no attack button (not even a
  Bark Skin, which strikes while held). A swing it already had under way, wind-up or strike, is
  pulled before that tick's blows are dealt. That is done in the AI runtime; nothing under
  `combat/` changes;
- fliers do the same, level, at flying speed. A crow will not dive on someone inside the zone,
  pulls out of a dive when its target reaches it, and never takes a perch inside it.

**Blocked enemies prowl.** A chaser whose target stands inside goes to the nearest point on the
edge if it could strike from there. If it can't, it comes round the edge to the target's side and
paces back and forth along it at a walk, facing the target. It never runs on the spot. A thief
stands at the edge nearest the cache when the zone covers the cache's near side, and gives up if
the cache is out of reach from there. So a full fire keeps Snot Meat off the stash, and a low or
dead one lets him in.

**Feeding and relighting are the sim's.**

- `ADD_FUEL {itemId}` checks the switch, that the player is alive and within reach of the fire's
  ring, that the item burns, that the fire has room, and that the player holds the item. It then
  takes exactly one through the inventory's all-or-nothing `take` (reason `USED`). Two players
  feeding in the same tick each spend one, and none past full.
- `RELIGHT_FIRE {itemId?}` needs the fire out and still holding fuel, and a starter in the pack,
  and spends the starter once. The torch can be crafted with no station, so a dead fire is never a
  dead end.

**Clients hear it by event, not snapshot.** `CAMPFIRE` events carry the fire's state (fuel,
radius, radius per second, safe radius) on FED, RELIT and WENT_OUT, about once a second while lit
(TICK), and on joining (SYNC, `sim.campfireSync()`). The binary snapshot codec is exhaustive over
`WorldSnapshot`, so a new snapshot field would change the wire format. Events are additive. In
process, `sim.campfire` gives the state and the zone. The client's drawn fire scales its light
radius and strength by the sim fire's, carrying on at the given rate between updates.

**Off by default.** `session-preset.campfire` is false in every preset, and MULTIPLAYER presets
must agree on it. Test-kit builds turn it on with `?campfire=on` (`SimOptions.campfireOn`). Off,
there is no fire entity, no intents and no zone: the game is as before #52.

## Consequences

- With the switch off nothing visible changes. With it on, the drawn fire shrinks, grows and goes
  out with the sim's. Feeding and relighting have no button yet; that prompt is the HUD lane's
  follow-up. #52 stays open until then and until the look is reviewed.
- The edge was measured (Hollowed, full fire, 20 s at night, player held in place, swinging every
  0.6 s). With fists, both sides trade blows up to 1 m inside the edge, and neither reaches from
  1.5 m in. With the splitting maul, from 1.25 m to 2 m inside the player lands every blow and the
  Hollowed lands none. That is a real free-hit band for long weapons. It is measured, not solved;
  balance belongs to #99.
- An attack's own motion (`combatMotion`, and #371's lunges) can still carry a body over the edge
  for a tick, and the next tick walks it out. The same `fireBars` test is exported for #371, so
  whichever of the two merges second can stop a lunge at the fire's edge as it stops at light.
- Tiers (#53) add entries to `campfire.tiers` and pass the camp's tier in. Nothing else changes.
