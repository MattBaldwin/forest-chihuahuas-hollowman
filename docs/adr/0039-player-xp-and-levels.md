# ADR 0039: Player XP and levels — a content curve, award hooks, perks as a stat modifier source, XP by private event

- Status: accepted
- Date: 2026-12-20
- Issue: #43
- Related: ADR 0017 (equipment and stats), ADR 0027 (network diet), ADR 0031 (combat core),
  ADR 0036 (day/night phase clock)

## Context

Players earn XP for kills (scaled by enemy tier), first-time discoveries, recruitment and camp
upgrades, with more XP for fighting outside the firelight at night (bible → Campfire rule), and
level up. Progression is the server's (Non-Negotiable #3), rules live in `packages/sim` (#2), the
numbers are content (#4) and must stay tunable for the balance pass. Only kills have a system
today: POI discovery, recruitment, camp tiers and the light model (`isInLight`, #32) arrive in
later issues. The 10-player network bench sits at about 31.8 of its 32 kbps budget.

## Decision

1. **Progression is content.** A new content type, `progression`, holds the level curve (total
   XP per level, level 1 at 0, strictly rising, each level's `perks` as `StatModifier`s), kill XP
   by enemy tier, the night-outside-the-light multiplier, POI discovery XP, recruitment XP by
   rarity and camp-upgrade XP by tier. A collection rule requires exactly one definition
   (`progression.player`) and a valid curve. Tests can pass `SimOptions.progression`.
2. **Pure rules, one owner.** `progression/rules.ts` holds pure functions (`levelForXp`,
   `progressionFor`, `perksForLevel`, `killXp`, `killMultiplier`, `recruitmentXp`,
   `campUpgradeXp`). `progression/actions.ts` owns the per-player state (a new `Progression`
   component: `xp`, `level`, and the POI keys found) and is the only code that changes it.
   Nothing branches on a content id: a kill is worth its tier, a recruit its rarity, an upgrade
   the tier reached. Awards are deterministic (no RNG is needed).
3. **Kills through a new system.** `xp-awards` (stage `GAMEPLAY`, order 100, after
   `combat-hits`) reads the tick's `ENTITY_DEFEATED` events (the tail of the bus with this tick's
   number) and credits the fighter that dealt the blow. The defeated fighter's tier is a new
   optional `CombatantOptions.xpTier` (stored in `CombatProfile.xpTier`); a fighter without one
   (training targets) gives nothing. The system is appended to the system list (the existing
   order is unchanged) and is not a movement system, so prediction never awards XP.
4. **The night bonus reads the clock and a light query.** A kill at `NIGHT` (`ctx.clock`) by a
   killer for whom `isInLight(killer)` is false is multiplied by `nightOutsideLightMultiplier` and
   rounded. The light model is #32's: `SimOptions.isInLight` takes its query; until it exists the
   default (`NO_LIGHT`) says nothing is lit, so every night kill counts as outside the light. #32
   wires its `isInLight(entity)` into `createSim` in one line.
5. **Hooks for sources that do not exist yet.** `Sim.discoverPoi(playerId, poiKey)` (XP the first
   time each player reaches a key; the key is any stable id from worldgen),
   `Sim.awardRecruitment(playerId, rarity)` and `Sim.awardCampUpgrade(tier)` (every player, in
   entity order). Each returns the XP given and is tested; the discovery, recruitment and camp
   systems call them when they land.
6. **Level perks are a stat modifier source.** Levels grant stat modifiers automatically (agent's
   choice: no point-spending UI or intent). The progression is registered as one of the
   equipment's `modifierSources` (ADR 0017), and a level-up calls `refreshStats`, so stats,
   `STAT_LIMITS` clamping and the private `EQUIPMENT_CHANGED` (`STATS`) work as for any other
   source, and prediction gets the new stats from that event as before (ADR 0031).
7. **XP travels by event, not per tick.** Contracts are additive:
   - `@fch/protocol` `progression.ts`: `XP_SOURCES`, `ProgressionState` (`xp`, `level`,
     `levelXp`, `nextLevelXp`) and `levelProgress()`.
   - `XP_CHANGED` (private, `audience` = the player): source, XP gained, multiplier, levels
     gained, and the whole progression, so the bar never drifts. Source `SYNC` is sent by
     adapters on WELCOME (`sim.progressionSync`), like inventory and equipment.
   - `PLAYER_LEVELED_UP` (public): for everyone's level-up flourish.
   - The per-tick snapshot and wire format are unchanged (no `PROTOCOL_VERSION` bump): XP changes
     a few times a minute at most, and the bench has no room for a per-tick field.
8. **The client only displays it.** The game store keeps `progression` and the newest award
   (`lastXpGain`). The HUD's XP bar sits bottom left with the vitals (art direction → HUD): level,
   XP to the next level and a thin flame-coloured bar, quiet until it matters (fades after 4 s;
   back on an award, a key press or a touch, and while the inventory is open). Each award shows
   "+40 XP" and why ("Night kill outside the light ×1.5" in ember). A level-up shows a short card
   in the upper third ("Level 4" in the lore face) listing what the levels gave, read from the
   content's curve.

## Numbers (agent's choice; the balance pass may change them)

| Rule                     | Value                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------ |
| Curve                    | 20 levels; total XP ≈ 60 × (level − 1)^1.6, rounded to 10: 60, 180, 350, 550, 790 … 6,670        |
| Perks per level          | +4 max stamina; even levels +0.25 damage; odd levels +0.5 armour; every 5th level +2% move speed |
| Kill XP by tier (1–6)    | 10, 25, 50, 100, 200, 1,500 (tier = the enemy's ring; 6 = a boss)                                |
| Night, outside the light | ×1.5 on kills                                                                                    |
| POI, first time          | 30                                                                                               |
| Recruitment by rarity    | Normal 40, Uncommon 70, Rare 120, Epic 200, Legendary 350                                        |
| Camp upgrade (tiers 2–6) | 75, 125, 200, 300, 450 to every player                                                           |

Kill credit goes to the fighter that dealt the defeating blow (agent's choice). Shared or assist
XP, and XP for chihuahua kills credited to their owner, can be added in `xp-awards` without a
contract change.

## Consequences

- A new XP source is a content number plus one call to the progression from the system that
  detects it; no rule branches on content ids.
- `isInLight` from #32 plugs in through `SimOptions.isInLight` (or `createSim` wiring) without
  changing the progression code.
- Clients that predate these events ignore them; no protocol version change.
