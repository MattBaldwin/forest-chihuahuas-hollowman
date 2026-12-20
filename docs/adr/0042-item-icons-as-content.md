# ADR 0042: Item icons are line art in the item definition

- Status: accepted
- Date: 2026-12-20
- Issue: #194
- Related: ADR 0035 (inventory UI and single-player pause)

## Context

The inventory screen (#36) chose an item's glyph from its category and slot kind, so most of the
pack grid shared a handful of icons: six resources shared one bundle of wood, the rock, stick and
splitting maul shared a hatchet, and the marshmallow and battery shared a flask. Items must be
told apart at a glance (visual quality bar), every icon must stay sharp at phone DPR 3, and
adding an item must still need only a content definition plus assets (Non-Negotiable #4), with
no per-ID switch in UI code.

## Decision

1. **The icon lives on the item.** `ItemType` gains a required `icon: LineIcon` field
   (`packages/content/src/schema/icon.ts`): one to sixteen SVG path-data strings drawn on a
   24×24 grid. Validation rejects an item with no icon, an empty icon, or a path that is not
   SVG path data, so a new item cannot ship without one.
2. **Style is the renderer's, not the data's.** Paths carry geometry only. The client's
   `LineIcon` strokes every path the same way (1.5 units, round caps and joins, no fill,
   `currentColor`), the line weight the inventory's slot glyphs already use. Every item icon
   therefore matches the rest of the HUD and sits inside the existing rarity frames unchanged.
3. **The client never picks an icon.** `ItemIcon` draws `def.icon.paths`; the category switch is
   gone. An id that content does not know shows the pack glyph. The remaining hard-coded glyphs
   are UI chrome only (empty equipment slots, the pack button).
4. **Distinct by default.** A content test fails when two shipped items have the same icon
   (compared by `iconKey`). Items may share one only when they are variants of each other; that
   case does not exist yet, and the test would be widened when it does.
5. **Original art.** All icons are drawn for this project; no third-party icon set is used
   (recorded in `ASSETS.md`).

## Alternatives considered

- **SVG files keyed by item id, discovered with `import.meta.glob`.** Also data-driven, but the
  content package could not check that a file exists without reaching into the client, an
  `<img>` cannot inherit `currentColor` for the rarity tint, and inlining fetched SVG adds an async
  path to every cell. Vector paths in content are smaller than a file per item and are validated
  where the item is.
- **A raster atlas.** Needs a 3× atlas to stay sharp on phones and a rebuild step for every new
  item; vector paths scale for free.
- **An `AssetRef` to an icon asset.** Kept for later: when painted item art exists, a separate
  optional field can point at it without removing the line icon the HUD uses.

## Consequences

- Adding an item now includes drawing its icon (a few path strings). `docs` for content authors
  should mention it; the item schema's comment does.
- Icon data ships with content in both client and server bundles (about 3 KB for 16 items); it is
  never sent over the network.
