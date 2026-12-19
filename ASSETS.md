# Third-party assets

Every third-party file the game ships must be license-compatible and listed here (bible
Non-Negotiable #12). Start with CC0 assets and placeholders. `pnpm assets:check` fails CI when a
file under `apps/client/public/assets/` is missing from the table below.

Write the shipped path in backticks, relative to `apps/client/public/`.

## Shipped files

| Asset                                       | Source                                                                                                          | Author             | License | URL                                                                                     |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------ | ------- | --------------------------------------------------------------------------------------- |
| `assets/core/models/lantern.glb`            | glTF Sample Assets, "Lantern" (optimized: Meshopt + KTX2)                                                       | Microsoft (sbtron) | CC0-1.0 | https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Lantern             |
| `assets/core/models/player-placeholder.glb` | Quaternius "Ultimate Modular Men", Casual2 body (placeholder player; optimized: Meshopt)                        | Quaternius         | CC0-1.0 | https://github.com/trebeljahr/quaternius-showcase/tree/main/public/glb/modular_men      |
| `assets/core/models/player-animations.glb`  | Quaternius "Ultimate Animated Character Pack", Casual_Male (clips only, retargeted at load; optimized: Meshopt) | Quaternius         | CC0-1.0 | https://github.com/BMOxOMB/Proyecto_ProgramacionConPatrones/tree/main/Assets/Characters |

## Fonts

Self-hosted from npm (Fontsource) and bundled by Vite; latin subset only.

| Asset                                      | Source                              | Author        | License | URL                                                     |
| ------------------------------------------ | ----------------------------------- | ------------- | ------- | ------------------------------------------------------- |
| IM Fell English 400 (lore, titles)         | `@fontsource/im-fell-english`       | Igino Marini  | OFL-1.1 | https://fonts.google.com/specimen/IM+Fell+English       |
| Barlow Semi Condensed 400/600 (HUD, menus) | `@fontsource/barlow-semi-condensed` | Jeremy Tribby | OFL-1.1 | https://fonts.google.com/specimen/Barlow+Semi+Condensed |
| Barlow Condensed 700 (chihuahua speech)    | `@fontsource/barlow-condensed`      | Jeremy Tribby | OFL-1.1 | https://fonts.google.com/specimen/Barlow+Condensed      |

## Libraries bundled as runtime files

These are copied from npm packages at build time (not committed), listed for completeness.

| Asset                                          | Source                             | Author       | License    | URL                                            |
| ---------------------------------------------- | ---------------------------------- | ------------ | ---------- | ---------------------------------------------- |
| Draco decoder (`decoders/draco/`)              | three.js `examples/jsm/libs/draco` | Google       | Apache-2.0 | https://github.com/google/draco                |
| Basis Universal transcoder (`decoders/basis/`) | three.js `examples/jsm/libs/basis` | Binomial LLC | Apache-2.0 | https://github.com/BinomialLLC/basis_universal |
