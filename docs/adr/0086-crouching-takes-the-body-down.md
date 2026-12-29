# 0086: Crouching takes the body down

- Status: accepted
- Issue: #333

## Context

Crouching only changed the pose, the speed and the noise. The hit capsule, the capsule that collides
and the point enemies look for stayed those of a standing player, so nothing could be ducked, hidden
behind or crawled under, whatever the screen showed.

## Decision

1. **One height.** `movement.crouchHeight` is the crouched height. The hitbox, the colliding capsule
   and the point enemies look for all follow from it. It is 1.35 m, the height the crouch is drawn at,
   because what you see must be what gets hit. The owner's target is about 1.1 m: a lower pose has to
   come first, and a client test holds the two together.
2. **It takes `crouchMs` (250 ms)** down and up, counted in ticks (`Mover.low`), so authority and
   prediction agree exactly.
3. **No room, no standing up.** The `headroom` system finds whether there is room above. Under
   something low the crouch holds itself, jumps, dodges and attacks are not started, and it ends by
   itself once there is room. The HUD's Crouch button stays lit meanwhile.
4. **Ducking a blow is opt-in.** An attack marked `flat` in its moveset is swung level at head height
   instead of at its target's (ADR 0074), so it passes over a crouched player. No attack uses it yet.
   It must never be an enemy's only attack, and its wind-up must differ from the other one's.
5. **Enemies look for the shoulders, not the chest.** `SEEN_HEIGHT` in `ai/perception.ts` replaces
   `CHEST_HEIGHT` for the target only. Points on the enemies' own bodies keep `CHEST_HEIGHT`.

   | Point looked for          | Before (0.6 of the height) | After (0.75)                   |
   | ------------------------- | -------------------------- | ------------------------------ |
   | Standing, 1.8 m           | 1.08 m                     | 1.35 m                         |
   | Crouched, 1.35 m          | 0.81 m                     | 1.01 m                         |
   | Right behind a 1.2 m wall | both hidden                | standing seen, crouched hidden |

## Consequences

- A standing player is noticed over cover that is lower than 1.35 m where it used to hide them.
- `packages/sim/tests/crouch.test.ts` holds the rules, the wall at 0.5, 1 and 2 m, and prediction.
