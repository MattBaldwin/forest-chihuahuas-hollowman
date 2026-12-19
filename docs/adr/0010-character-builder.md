# ADR 0010: Character builder generated from the appearance schema

- Status: accepted
- Issue: #22

## Context

The character builder must offer a control for every appearance field, plus presets and a
Randomize button, and stay data-driven: adding a hair style or a preset must not require editing
the builder. The look must persist locally and reach the server when joining, and a player in a
lobby should be able to change it without losing their seat.

## Decision

1. **Controls come from the content schema.** The content `Appearance` zod schema carries
   display metadata (`.meta({ title, labels, control })`). `appearanceFields(content)` in
   `@fch/content` walks the schema: enums become choice fields (options from the enum), bounded
   numbers become ranges (min, max, and step 1 for integers), and fields marked
   `control: 'color'` become colour fields whose swatches are the colours the presets use. The
   builder UI renders whatever this returns. `readField` / `writeField` edit a look by path;
   `writeField` sanitizes, so the builder cannot produce an invalid look.
2. **Randomize uses the seeded RNG.** `randomAppearance(fields, rng, base)` draws each field
   from the same descriptors; each click creates a fresh `createRng` stream keyed by time and a
   counter.
3. **Settings hold the full look.** `settings.appearance` plus `settings.appearancePreset` (the
   preset it came from, `null` once edited). Settings saved before the builder (preset ID only)
   migrate to that preset's look.
4. **Lobby round trip keeps the connection.** `ClientScene.exit(next)` now receives the next
   scene ID (additive). The lobby keeps its connection when leaving for GAME or BUILDER; the
   builder opened with `returnTo: 'LOBBY'` adopts it, follows the lobby into the game if the host
   starts, and returns with `attach: true`. The URL stays `/join/{CODE}`.
5. **New intent `SET_APPEARANCE`** (additive protocol change). The sim `Lobby` rule allows it
   only before the start; the room then calls `Sim.setPlayerAppearance`, which sanitizes against
   the player's current look. The server stays authoritative over the look others see.

## Consequences

- New appearance options appear in the builder automatically once added to the protocol
  constants and schema; new presets add swatches and a preset button.
- Display labels live with the schema in `@fch/content` (one place), not in the UI.
- Changing appearance after the game starts is refused; a later issue can relax the rule in
  `Lobby.changeAppearance` if needed.
