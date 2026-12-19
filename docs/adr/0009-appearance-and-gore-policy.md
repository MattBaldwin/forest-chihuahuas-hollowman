# ADR 0009: Appearance is protocol data; gore policy is content with enforced rules

- Status: accepted
- Date: 2026-12-19
- Issue: #21

## Context

Players are customizable humans in five age bands. Other players must see each player's look.
Bible Non-Negotiable #8 requires that `TEEN` characters are never shown with graphic gore or
dismemberment, driven by a content-defined policy per age band rather than special cases in
rendering.

## Decision

- **`Appearance` lives in `@fch/protocol`.** It is plain data: age band, body type, height, skin
  tone, face variant, hair, facial hair, clothing styles and three clothing colours. It travels:
  - in `JoinGameOptions.appearance`, sanitized by the server with `sanitizeAppearance`: every bad
    field falls back to the default;
  - in each player's sim state (`Player.appearance`);
  - in snapshots (`PlayerState.appearance`).

  The style lists are protocol constants, so the server can validate them without loading
  content.

- **Content mirrors it with zod.** `@fch/content` gets a schema with the same shape as
  `Appearance`, kept in sync by a compile-time check, plus two content types:
  - `appearance-preset`: eight presets covering every band, two of them `TEEN`;
  - `gore-policy`: one per band.
- **Collection rules in the content registry.** `defineContentType` accepts an optional `check`
  over all definitions of a type (an additive change). `gore-policy` uses it to require exactly
  one policy per age band, and to keep the `TEEN` policy within `TEEN_LIMITS`:
  - blood at most `LIGHT`;
  - no dismemberment;
  - death and downed treatment `CUT_AWAY` or `FADE`, never `GRAPHIC`.

  A content edit that breaks the teen rule fails `pnpm content:validate`, and so fails CI.

- **Presentation reads the policy, not the age.** `gorePolicyFor(content, ageBand)` is the only
  lookup. Render code applies what the policy says and never compares age bands.
- **Rendering appearance is data per rig.** `CharacterRig.appearance` (`RigAppearance`) maps:
  - material names to colour slots;
  - face variants to morph target weights;
  - styles to modular mesh nodes;
  - body types to girth;
  - plus the rig's base height.

  `applyAppearance` clones a character's materials before tinting them, so clones never share
  colours. The placeholder robot rig shows skin tone, clothing colours, face (expression morphs),
  height and build. Hair and clothing meshes arrive with the real character rig, as data in its
  map.

- **Choosing a look:** until the character builder exists, the main menu offers the presets
  ("Character"), kept with the other settings. The client loads `@fch/content` to list them.

## Consequences

- Full snapshots now carry each player's appearance every tick (about 300 bytes per player).
  This is acceptable at 10 players. Delta snapshots (unchanged entities omitted) will remove the
  repetition.
- The client bundle includes `@fch/content` (zod plus definitions), which grows the main chunk.
- The character builder edits an `Appearance` and sends it in `JoinGameOptions`. No new protocol
  is needed.
