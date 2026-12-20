# ADR 0040: A generic interaction channel; resource nodes are worldgen sites with sim state

- Status: accepted
- Date: 2026-12-20
- Issue: #34
- Related: ADR 0014 (items and inventory), ADR 0033 (worldgen handshake), ADR 0035 (inventory UI)

## Context

Gathering is the first of several "stand here, hold still, then something happens" actions.
Containers, reviving a downed player, building structures and recruiting all work the same way.
Each needs reach and facing checks, a channel time, interruption, and a progress UI. The
authority must own every outcome (Non-Negotiable #3), and the network has little headroom: the
net bench is close to its 32 kbps budget.

## Decision

- **One interaction runtime in the sim, with providers per target kind.** `createInteractions`
  (`packages/sim/src/interaction/`) handles everything generic. That covers the
  `BEGIN_INTERACTION` and `CANCEL_INTERACTION` intents, reach and facing (constants in
  `@fch/protocol`, shared with the client's prompt), and one channel per player. It refuses a
  player who is mid-attack, downed, or already busy, and starting a new target replaces the old
  one. A channel is interrupted by moving, jumping, taking damage, disconnecting, leaving reach,
  or the provider saying the target is no longer available. A provider
  (`InteractionProvider`) only answers _where is it_, _may this player start and for how long_,
  _is it still available_ and _what happens on completion_. Resource nodes (`RESOURCE_NODE`) and
  world items (`WORLD_ITEM`, picking up dropped stacks) are the first two providers. Later issues
  register theirs (containers, revive, structures, recruitment) without touching the runtime.
  The `interaction` system runs in GAMEPLAY after combat hits, so a hit on the same tick
  interrupts. It is not in the client's prediction set.
- **Nodes are worldgen sites; only their depletion is sim state.** Worldgen places nodes per zone
  ring from each `resource-node` definition's `zones[].weight` (nodes per hectare). Placement is
  Poisson-spaced, avoids the clearing, water, steep ground, trails, sites and obstacles, and every
  random draw happens before any rejection, so the result is deterministic. A node's id is its
  index in `WorldData.resourceNodes`. The sim gets the list (`SimOptions.resourceNodes`) and keeps
  only the remaining uses and respawn timers. Clients already have the world, so a node costs
  nothing on the wire until it changes. `WORLDGEN_VERSION` is now 3, and `worldContent` includes
  the node definitions, so the content hash changes whenever they do.
- **Events, not snapshot fields.** `INTERACTION_STARTED` / `INTERACTION_ENDED` drive the progress
  UI. `RESOURCE_NODES_CHANGED` carries only depleted and respawned ids, plus one full list in
  the join sync. `RESOURCES_GATHERED` is private to the gatherer. The snapshot shape is unchanged.
- **Richer yields further out.** `rollYield` scales counts by `1 + richness × (ring − 1)` with
  stochastic rounding. Lines with `minRing` appear only from that ring out, so better finds
  (batteries, charms) need a trip.
- **Tools are item data.** Items gain `toolKinds` (`CHOPPING`, `PRYING`, `DIGGING`). A node's
  `tool` is either required (refused with `TOOL_REQUIRED` if the main hand has none) or optional
  and speeds the channel. No system checks a content id.
- **Overflow drops at the gatherer's feet.** `inventory.grant` adds what fits as one
  `INVENTORY_CHANGED` and spawns the rest as world items (`ITEM_DROPPED`). The world-item
  provider makes those items collectable through the same channel.
- **The client only shows and asks.** It picks a prompt target from what the player looks at,
  with margins inside the sim's limits so a shown prompt is not refused. E (latched, so a quick
  tap counts) or tapping the prompt on touch sends the intent. The client shows progress only
  between the STARTED and ENDED events.

## Consequences

- New interactable things are one provider plus content. The client needs a prompt source for
  the new kind.
- Node ids depend on worldgen order, so a placement change must bump `WORLDGEN_VERSION`. The
  handshake already refuses mismatched clients.
- `?kit=1&spawn=<resource-node id>` (debug and test-kit builds only) starts single player beside
  a node, for end-to-end tests and review captures.
