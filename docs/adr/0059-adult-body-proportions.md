# ADR 0059: Adult proportions for the player bodies, warped in the asset build

- Status: accepted (supervisor review of the ratios, torso shape and stance on #257)
- Date: 2026-12-24
- Issue: #257
- Related: ADR 0013 (body frames), ADR 0019 (character fidelity), ADR 0038 (rig proportions at
  load, superseded here), ADR 0041 (arm rebalance, superseded here), ADR 0053 (gaits)

## Context

The owner found the player "disproportioned": legs too long, and a deformed flashlight arm. The
stock Quaternius bodies are stylized. Earlier fixes scaled bones at load (`proportions.ts`), which
the issue's table does not include because it was measured on the GLB alone. As the game drew them:

| Fraction of height (sole to crown) | Male before | Female before | Male now | Female now |
| ---------------------------------- | ----------- | ------------- | -------- | ---------- |
| Hip joint height                   | 0.544       | 0.584         | 0.520    | 0.515      |
| Knee height                        | 0.302       | 0.316         | 0.285    | 0.286      |
| Shoulder joint height              | 0.786       | 0.803         | 0.810    | 0.802      |
| Hip to shoulder                    | 0.242       | 0.220         | 0.290    | 0.286      |
| Upper arm                          | 0.136       | 0.156         | 0.172    | 0.171      |
| Forearm                            | 0.119       | 0.136         | 0.147    | 0.147      |
| Between shoulder joints            | 0.172       | 0.131         | 0.206    | 0.175      |

## Reference ratios

- **Hip height:** ANSUR II (US Army, 2012; 4,082 men, 1,986 women). Trunk and head above the
  trochanter are 48.7 % (men) and 48.1 % (women) of stature, so the hip is at 0.513 and 0.519
  (as reported in arXiv 2610.25187). Drillis and Contini (1966) is usually quoted as 0.530.
- **Shoulder width:** ANSUR II medians for biacromial breadth, 16.34 in (men) and 14.37 in (women)
  (NC State Ergonomics Center summary tables). The shoulder joints sit about 2.5–3 cm inside the
  acromion on each side.
- **Arm and shank:** de Leva (1996), J. Biomech. 29(9), Table 4, joint centre to joint centre:
  upper arm 281.7 mm (men) and 275.1 mm (women), shank 434.0 and 432.3 mm, female forearm 264.3 mm,
  at statures of 1,741 and 1,735 mm. That makes the upper arm 0.159–0.162 of stature. Drillis and
  Contini give a longer one (0.186) and a forearm of 0.146. We take 0.172 and 0.147, between the
  two and inside the issue's ranges.

**What was not verified:** this environment's network policy blocks the original PDFs. The figures
above come from search extracts of pages that reproduce them. The Drillis and Contini hip (0.530),
knee (0.285), shoulder (0.818) and upper arm (0.186) are the commonly quoted values and were not
confirmed against a copy of the source.

## Decision

1. **Warp the body in the asset build, not the bones at load.** `proportion-bodies.ts` moves every
   vertex, joint and inverse bind matrix of the T-pose through one smooth, monotone function set
   by landmarks per body (`body-shapes.ts`). Skin and skeleton move together, so nothing stretches
   against its bone and garments keep their layering. Joint rotations are unchanged, so clips
   retarget as before. Skin weights are unchanged.
2. **Widths too.** The waist was about 0.23 m across, against roughly 0.30 m on a real adult. The
   waist and ribs are wider on both bodies. The female hips keep almost their modelled width (up to
   6% wider), and the male hips are slightly narrower. The female shoulders slope down 1.4 cm to the joint. Seen from behind, both
   torsos taper to the waist, the female one more.
3. **The head keeps its modelled size** (the 1.1× enlargement at load is gone): chin to crown is
   about 0.13 of height.
4. **Height, scale and the sim's colliders are unchanged.**
5. `apps/client/tests/rig-proportions.test.ts` pins the ratios of both shipped bodies.
6. `pnpm assets:proportion-players` runs this step alone in about a second. Composing the heads
   and hair takes minutes and does not depend on it.

### Standing and moving on the new legs

7. **The idle is authored, like the gaits** (`buildStance`, `RELAXED_STANCE` in `gait.ts`). The
   stock Idle bent both knees 34 to 46° and rocked the whole body 7 cm, so a body with correct legs
   still looked short-legged and squatting. The stance bends the knees 6° and 10°, puts the weight
   over the left foot, breathes 15 times a minute and never moves its feet. Crouch and block are
   layered on it.
8. **Gaits start from the measured leg.** The hip height comes from the thigh and shank with an 8°
   knee, no longer from the squat of the Idle clip. Each gait's lengths scale by the body's own leg
   (`fitToLeg`).
   - The run's hips stayed level by lowering the pelvis 5 cm on average, because the extra dips at
     landing and toe-off were what took it past the 8 cm limit. The limit is unchanged.
   - The walk takes shorter, quicker steps and rolls further off the toe. Its hips rise and fall
     4 to 5 cm, where they used to move 10 to 11 cm.
9. **The arms hang closer.** With real shoulders the old outward swing read as a swagger. The
   feminine body carries them a little further out (`CharacterRig.armSpread`) to clear its hips.
10. **The heel of a sole is its rearmost point** (`findSoles`), not the lowest vertex behind the
    middle. On the feminine shoe that vertex was under the arch, so a heel strike sank the heel.

## Consequences

- `proportions.ts` and `CharacterRig.proportions` are gone. A new body gets landmarks in
  `body-shapes.ts`.
- Hit reactions and attacks still use the stock clips, which start with the knees bent 38 to 55°.
  They read as a fighting crouch and are left alone.
- The crouched walk still uses the stock Walk clip and bobs 16 to 18 cm, as it did before. That
  belongs to #262 (done: ADR 0062).
