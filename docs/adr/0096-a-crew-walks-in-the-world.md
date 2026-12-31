# ADR 0096: A crew walks in the world as bodies kept in step with the party

- Status: accepted
- Issue: #465 (the rules half of #66)

## Context

A party member is a record (`PartyRecord`, #64) with passives (#458) but no body: the player never
sees their crew. #465 gives every member who is not taken a body beside its owner, which follows
them, fights beside them and obeys commands. The body must appear and leave with its owner (join,
respawn, reconnect, leave), go in the tick it is dismissed, come when it is recruited, and never be
two. The enemy AI framework (#44) already gives a body perception, navigation and steering, and
it is faction-generic: anything of another faction is hostile, and hits between one faction are
skipped.

## Decision

- **Bodies are derived from the parties, every tick.** `packages/sim/src/chihuahua/companions.ts`
  is a reconciler run with the AI spawners, before the AI thinks. For every connected player, each
  member that is not taken has exactly one body, keyed by owner and `instanceId`; any body whose key
  is no longer wanted (dismissed, taken, owner gone, switched off) is removed, and one struck from
  the world some other way is made again. No event has to be caught for a body to be right, so
  late join, reconnect, dismissing and recruiting mid-fight all come out the same way, and a member
  can never have two bodies.
- **Dismissing takes the body at once.** The dismiss handler takes the member's body out itself
  (not waiting for the next reconcile), and #458's wild one walks off from where it stood.
- **A body is the preset's chihuahua body with its type's numbers, on the players' side.** The
  same template the wild ones use (`chihuahuaEncounters.body`), with the type's base stats (as a
  wild one has them), the faction `PLAYERS` (so no friendly fire, and enemies take it for a foe), no
  flight below a share of health, and not ignored by enemies. Nothing is special-cased by content
  ID.
- **Following is an AI state.** `FOLLOW` joins the runtime's states. A brain has an optional
  leader and its follow numbers (radius, run beyond, its place round the leader); its home follows
  the leader every tick. It walks to its place behind the leader (by its slot: behind, then either
  side), runs when further than `runBeyond`, and stands within the radius once the leader stops.
- **Left behind, it is placed back.** Further than `placeBackDistance`, or out of reach and no
  nearer for `placeBackSeconds`, it is moved at once to a clear spot behind its owner, out of their
  view. The same spot rule puts a new body down.
- **Fighting is the AI runtime's, steered by the role's tactic as data.** A body is a `HUNTER` on
  the players' side, so it hits and is hit through the combat rules like any fighter. What it takes
  on, `FOLLOW` decides (`crewTarget`) from its role's tactic in the preset
  (`crew.inWorld.roles`): `engage` (`THREATS`: anything it is alert to, and anything going for
  its owner; `ATTACKERS`: only what goes for its owner), `engageRadius` round the owner (its leash:
  a chase that leaves it is broken off), `prefer` (`NEAREST` or `WEAKEST`), an optional `taunt`
  radius (foes within it go for the taunter first), `reveal` (it shares what it is alert to with
  its owner's crew and shows it to its owner, `CREW_REVEALED`), and `breakOffBelowHealth`. The five
  roles are only different values: `GUARDIAN` taunts, `SCOUT` reveals, `WARDEN` engages only
  attackers, `STRIKER` (agent's choice) reaches further and goes for the most hurt, `KEEPER`
  (agent's choice) breaks off below 40 % health and keeps by its owner until healed.
- **Crew never fight wild chihuahuas,** even one the Hollowed are let at in a DEFEND trial: it is
  there to be won. Their calm states (idle, patrol, investigate) are always `FOLLOW`.
- **It goes round its owner.** A player's body is not on the AI's grid, and the owner usually stands
  between their crew and what comes at them: a member heading into its leader steps aside.
- **A body gone is forgotten by every brain.** When a body leaves the AI, no other brain keeps it as
  target, provoker, taunter or leader: its id may be reused at once (a dismissed member's goes to
  the wild one in its place), and a foe must not carry on after whatever takes it.
- **Synced like enemies.** One additive event, `CREW_MEMBERS`, lists every body with its owner,
  `instanceId`, type and state, to everyone, in full, in the tick anything in it changes, and to a
  joining client. Health is in the snapshot, as any fighter's.
- **Off by default.** `session-preset.chihuahuaEncounters.crew.inWorld.enabled` is false in every
  shipped preset; the sim option `crewInWorld` turns it on for a game (a test start).

## Consequences

- A party's records stay the truth; bodies can always be dropped and rebuilt from them.
- Commands, the growl and being knocked out (the last slice of #465) are more states and rules on
  the same body and brain, not another kind of entity.
- Until knocked out exists, a member brought to zero health lies defeated like any fighter.
- The reconciler walks every member every tick: at most 40 in a full room, a map lookup each.
