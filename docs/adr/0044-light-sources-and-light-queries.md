# ADR 0044: Light sources — light as content, one `LightSource` per entity, a falloff query, the player's light in the roster

- Status: accepted
- Date: 2026-12-20
- Issue: #32
- Related: ADR 0027 (network diet), ADR 0036 (day/night phase clock), ADR 0039 (XP: the
  night-outside-the-light bonus)

## Context

Light is a gameplay resource: flashlight batteries, torch fuel, lantern oil; some enemies are
vulnerable only in light; the campfire's safety depends on its radius; kills at night outside the
light earn more XP (#43 left `SimOptions.isInLight` as a placeholder). Rules live in
`packages/sim` (Non-Negotiable #2), numbers are content (#4), and clients never decide outcomes
(#3). The 10-player network bench sits at 31.8 of its 32 kbps budget, and other lanes edit the
wire codec in parallel.

## Decision

1. **Lights are content.** A new content type, `light`, describes a kind of light: `radius` (m),
   `intensity` (level at the source), `coneDegrees` (360 = all around), `height` above its entity,
   `toggleable`, `startsOn`, and optional `fuel` (`capacity`, `drainPerSecond`; none = endless).
   Four definitions ship: `light.flashlight` (40° beam, 18 m, 100 charge at 0.25/s = 400 s per
   battery), `light.torch` (8 m, 240 s, not switchable), `light.lantern` (6 m, 600 s of oil) and
   `light.campfire` (10 m, endless until the campfire issue gives it fuel). Numbers are the agent's
   choice for the balance pass.
2. **One `LightSource` component per entity.** Attaching a light copies its definition's numbers
   into the component (so later rules — gear stats, camp upgrades — can change one light without
   touching content) and fills its fuel. Every player gets `LightConfig.playerLight`
   (`light.flashlight`) on join, off and full; content without it gives players no light.
   `Sim.attachLight(entity, id)` replaces an entity's light (server side: the campfire, a placed
   lantern, a held torch later). Carrying two lights at once (torch and flashlight) is left to the
   issue that makes held torches light up.
3. **Switching.** The `TOGGLE_FLASHLIGHT` intent (`{ on?: boolean }`; no `on` toggles) and the
   existing `FLASHLIGHT` input button both switch the player's light; the button switches on the
   press, not while held, so the current client (F) works with no network change. The client
   latches F like an attack click, so a tap shorter than a tick still arrives. Refusals:
   `NO_LIGHT`, `NOT_TOGGLEABLE`, `NO_CHARGE` (an empty light), `TOO_SOON` (a 0.3 s switch
   cooldown, see 6), `INVALID_INTENT`.
4. **Drain and empty.** The `light` system (GAMEPLAY, order 50: after `combat-hits`, before
   `xp-awards`) burns `drainPerSecond × dt` from every lit light with fuel. At 0 the light goes
   off and stays off: refilling it (a battery `RESTORE`s `LIGHT_CHARGE`, now a resource pool backed
   by the holder's light) does not switch it back on. No randomness is involved (flicker is a
   client effect), so no RNG stream is used.
5. **Queries.** `lightLevelAt(point)` is the sky's light for the phase (`LightConfig.ambient`: DAY
   1, DUSK/DAWN 0.35, NIGHT 0) plus, for every lit source within its radius,
   `intensity × (1 − d²/r²)²`, times a beam factor for cones (1 inside, a linear fade over the
   outer quarter of the half-angle, 0 outside), capped at 1. A beam points where its entity looks
   (`Look`, else level along `Transform.yaw`) and does not light its own source.
   `isInLight(entity)` samples 1 m above the entity's origin against `litThreshold` (0.3) and
   leaves out the entity's own beam — a flashlight lights what it points at, not its holder — but
   counts its own torch or lantern. No occlusion yet (a raycast can be added when an enemy needs
   it). The sim passes `isInLight` to progression, so the night XP bonus is now real;
   `SimOptions.isInLight` still overrides it for tests.
6. **Clients see the player's light in the roster, and charge in an event.** `PlayerState.light`
   (`sourceId`, `on`, `radius`, `intensity`, `cone` in radians) is in `sim.snapshot()` and travels
   with the `roster` carrier, which sends an entry only when it changes. Steady-state snapshot
   bytes are unchanged (the bench stays at 31.8 kbps, 3,970 B/s per client), the full roster on
   join grows by 72 bytes per player, and each switch costs one roster diff of about 460 bytes to
   every client. The switch cooldown bounds what a client spamming the button can cost the room.
   Charge, which changes every tick, is not in the snapshot: a private `LIGHT_CHANGED` event
   (`TOGGLED`, `EMPTY`, `REFILLED`, or `SYNC` from `Sim.lightSync`) carries the holder's charge,
   capacity and drain, so a HUD counts down between events. Lights on non-player entities (the
   campfire) are not in the snapshot yet; the campfire issue adds them, on the wire if they
   change often or as a rarely changing field otherwise.

## Consequences

- Adding a light is a content file; nothing branches on a light id.
- Adapters should send `lightSync` on join and reconnect, as they do for inventory and XP (the
  room and the client's session are outside this issue's files; until then a client learns its
  charge at the first switch). The flashlight visuals follow `player.light` in #160/#28.
- A torch item's own burn time (`LIGHT_DURATION`) and equipping it as a light belong to the
  equipment-light issue; the `light.torch` definition is ready for it.
- If switching turns out to be frequent in play, the roster diff (which carries the whole entry,
  appearance included) is the cost to revisit: a light-only message or a gated wire field.
