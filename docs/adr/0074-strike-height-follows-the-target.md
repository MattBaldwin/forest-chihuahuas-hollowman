# 0074: A strike is swung at the target's height, within the attacker's body and reach

- Status: accepted
- Issue: #330 (found while building Bark Skins, #48)

## Context

A melee strike (ADR 0031) is a flat sweep from the attacker's shoulder, at
`strikeHeightFraction` (0.7) of its hitbox height. Between fighters of a similar size that is
right. But an attacker taller than about 2.9 m swings over a standing player's head. A player's
swing passes over a chihuahua's back. And on a slope, a target a metre downhill is out of reach.
The boss (#309) and other large creatures need one general rule.

## Decision

`strikeHeight(attacker, target)` in `packages/sim/src/combat/hits.ts` picks the height each strike
starts at, per target. `sweepStrike` itself is unchanged.

1. **Unchanged while a flat swing can touch the body.** If the vertical gap between the shoulder
   and the nearest point of the target's capsule axis is within the strike's hit radius plus the
   body's radius, the swing stays at the shoulder. Every strike that could land before lands
   exactly as before, at the same point and hit location. Fighters of 1.5–2.2 m always keep
   their shoulder swing.
2. **Otherwise it goes to the nearest part of the body, as far as the attacker can take it:**
   - **down** to its own feet: it stoops or bends, at full forward reach;
   - **up** to its shoulder plus its reach: an arm raised.
3. The result is generic, from hitbox sizes and the attack's reach only, with no special cases
   by content ID:
   - a 6 m attacker hits a standing or crouched player;
   - a player hits a dog;
   - a dog cannot strike a player standing on a ledge above its reach;
   - a target a metre downhill is reached;
   - a target off a 3 m drop is not.

## Consequences

- The strike's start moves only in height, and the active ticks sweep the arc as before, so the
  contact timing from #310 applies unchanged.
- Crouching does not shrink a player's hitbox in the sim today. The rule takes whatever height
  the hitbox has, so a smaller crouching hitbox needs no further change here.
- Bark Skins (#48) kept a 2.6 m trunk to fit the old rule. They can now be taller if the art
  wants it.
