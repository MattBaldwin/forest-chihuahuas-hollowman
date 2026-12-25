# Visual review checklist

The supervisor fills this in, **item by item**, for every visual PR and before every preview the owner sees. Paste it into the review comment with ✅ / ❌ / n/a and the frame name that shows each item. "Looks fine overall" isn't a review. An unchecked item is a fail.

**Inputs:**

- `owner-view:shots` from the PR's preview build, plus the same shots from `main` for before/after;
- the change's own captures;
- an **independent second review**: a fresh reviewer agent gets only the owner-view frames and this checklist, never the author's description, and is asked "what would a picky player notice?";
- any item either reviewer fails is a fail.

The list grows with `owner-feedback-log.md`.

## The picture (score this first)

- [ ] Every frame scored on the quality bar's anchored scale: none under 7, median 8 or above.
- [ ] At least 12 random frames (place, angle, time of day) reviewed as well as the fixed list; none re-rolled.
- [ ] Blind ranking against frames of three shipped games done by the independent reviewer.
- [ ] Each view has depth and something to walk towards; the player stands out from the background.
- [ ] No unexplained light, such as a bright disc around the player.
- [ ] Undergrowth grows in clumps; the ground has edges, paths and height, not one stretched texture.

## Framing and HUD (portrait and landscape)

- [ ] Horizon at or above the upper third; sky under ~40% of the frame at the default boom.
- [ ] The player is fully in frame, feet clear of the controls, roughly centred.
- [ ] Trees and branches near the camera don't cover the crosshair or the way ahead.
- [ ] No HUD element overlaps another or covers the player's body; safe areas respected.
- [ ] The real touch HUD shows (not the desktop hints).
- [ ] The interact prompt never covers what it names: a node, an item, the stash (owner-view `09-prompt`; `prompt-placement.spec.ts`, #296).
- [ ] HUD text drawn on the world (phase, countdown, game code, level) reads over white cloud and bright leaves: 4.5:1 or better, with no heavy box (`hud-contrast.spec.ts`, #296).

## Character

- [ ] Proportions match the reference silhouette overlay: leg length about 52% of height, upper arm longer than forearm, believable shoulder width.
- [ ] Held items: shoulder–elbow–wrist form a natural bend; no kinked or twisted wrists; the hand closes on the item.
- [ ] Face reads (eyes, brow, nose, mouth); hair has a silhouette and strand breakup, not bands.
- [ ] Garments read as cloth, separate from the skin; shoes read as shoes.
- [ ] A companion's flashlight at 1–8 m doesn't turn clothes white; no pale lines at the waist, hems, knees or leg edges.
- [ ] No clipping in idle, walk, run, crouch or with the flashlight, front, side and back.

- [ ] Standing still, seen from the side: relaxed and alive, arms visible, no mannequin.
- [ ] The player's own body with the light on, crouched and next to something solid: no white cloth, no clipping.

## Motion

- [ ] Judged from phone recordings and strips of consecutive frames, never from stills.
- [ ] The body turns to face its travel direction; no sliding.
- [ ] Feet plant without skating; the run reads as a human run.
- [ ] The crouch and the sneak read as sneaking from behind at phone size: one foot ahead, back over the knees, feet travelling forward.

## Environment (daylight is the hard case)

- [ ] Trees have volume and taper; no flat cut-out cards or wire-thin branches, from level and from below.
- [ ] The ground has material and variation (litter, texture, contrast), not a flat plane.
- [ ] Props rest on the ground: no floating, nothing sunk past believable.
- [ ] Every campsite prop, enlarged by day: recognisable at a glance, whole (no missing legs or lids), no flat slabs, not pure black.
- [ ] Plants in the flashlight stay green at 1.5, 4 and 8 m. Unlit plants match the ground around them at dusk and night.
- [ ] Ground litter and near trunks keep their detail in the beam: no black-and-white speckle, no burnt-out bark.
- [ ] Looking up, or with the camera in a crown, leaf cards don't smear into streaks or fans.
- [ ] Water looks like water and reacts (ripples, splashes) where the player walks.
- [ ] Day has contrast and the lush late-summer palette (Bone Orchard: ash-grey decay); night isn't crushed to black.

## Rendering

- [ ] Clean edges, no shimmer or aliasing on thin geometry; native resolution; sharp textures (quality-bar rules 1–6).

## Audio

- [ ] Every sound has a visible source where one is expected, and comes from that place.
- [ ] Nothing loops conspicuously; the mix doesn't mask footsteps or threats.

## UI art

- [ ] Icons and UI read as this game's style, not stock or system icons.
