# ADR 0031: Combat core — a predicted action state machine, sim-side strike sweeps, data movesets

- Status: accepted
- Date: 2026-12-20
- Issue: #39
- Related: ADR 0005 (client prediction), ADR 0014 (items), ADR 0017 (equipment and stats),
  ADR 0027 (network diet, wire format)

## Context

Combat is real time (bible → Combat): light and heavy attacks, block and parry, dodge, stamina.
Outcomes are the server's (Non-Negotiable #3), rules live in `packages/sim` (#2), weapons are data
(#4), and the sim is deterministic per seed (#7). The local player is predicted (ADR 0005), so
anything that changes how the player moves must run the same way on the client. #35 left
`STAMINA_MAX` and `MOVE_SPEED` aggregated but unused, and content can push them to 0 or below.

## Decision

### Two systems, split by what prediction can know

- **`combat-control`** (`PRE_PHYSICS`, order −10, before `player-movement`) runs every fighter's
  action state machine (`stepCombat`, pure, in `combat/combat.ts`): it ends actions whose time is
  up, takes presses (buffered for `inputBufferMs` while busy), starts what the fighter can afford,
  spends stamina, and writes this tick's movement modifiers (`Combat.moves`: speed factor from
  `MOVE_SPEED` and the action, sprint and jump allowed, regeneration factor, the `STAMINA_MAX`
  pool, a dodge's fixed velocity). `stepMover` takes them as a new optional argument. It is one of
  the `MOVEMENT_SYSTEMS`, so the predictor attacks, blocks and dodges exactly as the authority does.
- **`combat-hits`** (`GAMEPLAY`, order 0) lands strikes. It needs other entities, which only the
  authority knows, so it is not predicted (see _What prediction cannot follow_).

The combat state machine (`CombatMotion`) is part of `PlayerMotionState`, and the predictor takes
it from its own history at `ack` (like the stamina regen timer), because snapshots carry only the
action and phase. Players act on their input command; other fighters on `CombatControl` (written
by AI in #44). The system order is additive: the existing four systems keep their relative order.

### Timeline

An action begins on the tick its button is pressed (or, buffered, when the fighter is free):
elapsed 0. An attack is `windup` ticks, then `active` ticks (at least 1), then `recovery` ticks.
Hits are tested on each active tick, in the same tick. Dodge and stagger run for a duration;
a dodge is invulnerable from `dodgeIframeStartMs` to `dodgeIframeEndMs`. A block is up while the
button is held; its first `parryWindowMs` parry, but only for a block raised by a fresh press
(see _Parry_). Attacks and dodges may come out of a block; a
dodge may cut an attack's recovery short. The strike follows the look during the wind-up and is
fixed from its first active tick, so spinning the camera cannot sweep a wider arc.

### Weapons are data

- New content type **`moveset`** (`damageType`, `hitRadius`, `light` and `heavy` moves with
  `windupMs`, `activeMs`, `recoveryMs`, `damageMultiplier`, `staminaCost`, `arcDegrees`,
  `hitStaggerMs`). Items get an optional `moveset` reference; only `MAIN_HAND` items may have one
  (a content rule). The sim config names the unarmed moveset (`moveset.unarmed`), used with an
  empty hand or a main-hand item without a moveset; a missing one fails `createSim`.
- Damage, reach and attack speed stay **item stats** (ADR 0017), so equipment and passive
  modifiers apply. Moveset timings are authored at the item's own `ATTACK_SPEED`; the wielder's
  `ATTACK_SPEED` divided by the weapon's scales every phase (kept within ×0.25–×4).
- Every stat combat and movement read goes through `effectiveStats`, which clamps to `STAT_LIMITS`
  (e.g. `MOVE_SPEED` ≥ 0.2, `STAMINA_MAX` ≥ 10, `ARMOR` ≥ 0), so a `MULTIPLY 0` modifier never
  freezes a player or makes armour heal.

### Hit detection: a swept strike capsule, in the sim

On each active tick the strike is a capsule from the attacker's shoulder (`strikeHeightFraction`
of its hitbox height) out to its reach, `hitRadius` thick. It sweeps its share of the attack's arc
(`arc / active` per tick), tested at angles no more than 15° apart, against each hostile fighter's
hitbox (a vertical capsule standing on its position; players use the character controller's).
A contact is discarded when a static-world ray from the shoulder to it hits something, or a ray
from the shoulder to the target's own axis (at shoulder height, clamped to its hitbox) does: a
wall across the strike stops it, and so does a thin wall beside the strike's path that stands
between attacker and target. Each target is struck at most once per swing.

A tick's strikes are **simultaneous**. Every active attacker's contacts are gathered first, against
the state everyone had at the start of the tick; then they are applied in entity-id order (so the
outcome is deterministic), each defender judged by its start-of-tick block, parry and dodge. A
stagger or defeat applied earlier in the loop therefore never cancels a later fighter's strike of
the same tick: two fighters that trade both land, whatever their ids (players spawn first and
would otherwise always win). A parried strike stops there, and a target defeated earlier in the
tick takes no more hits. The hit location (`HEAD`, `TORSO`, `LEGS`) is the
height where the strike met the target, as a fraction of the hitbox height.

### Resolution order

1. Dodge i-frames: `ATTACK_EVADED`, nothing else.
2. Block raised within the parry window, attacker inside the block arc (120°): `ATTACK_PARRIED`;
   the attacker is staggered (`parryStaggerMs`), no damage, no stamina cost.
3. Block, attacker inside the arc: damage × (1 − `blockDamageReduction`), costing the blocker
   `blockStaminaPerDamage` per point of incoming damage. If the blocker cannot pay, the guard
   breaks: full damage, stamina to 0 (exhausted), and a stagger (`guardBreakStaggerMs`).
4. A clean hit: full damage, plus the move's `hitStaggerMs`.

Damage then goes through the target's `DamageResistance`: a per-type fraction ignored (negative is
a weakness, for light against the Hollowed later), then flat armour against physical damage only,
never below `minArmorFraction` of the hit. At 0 health the fighter is `DEFEATED` and stops acting;
downed, revive and death are #42's. Co-op only (bible): fighters on the same `faction` never strike
each other; every player is on `PLAYER_FACTION`.

### Parry

A parry window opens only when a block is raised by a **fresh press** (the button's rising edge
on that tick). A block held up again on its own, after an attack, dodge or stagger with the
button still held, blocks but cannot parry. After the button is **released**, a block raised
within `parryRearmMs` (400 ms) cannot parry either; it still blocks. A parry costs no stamina.
Without these, holding block four ticks and releasing one parried on 80% of ticks for free, and
holding block through an action re-armed a parry window without a press. `CombatMotion` carries
`parryable` and `sinceBlockRelease` for this, so prediction follows it exactly.

### What prediction cannot follow

`combat-hits` is not predicted, so a stagger, a defeat or exhaustion from a blocked blow happens
on the authority with no input from the player. The predictor adopts them instead of predicting a
free player and rubber-banding:

- A snapshot's combat action (`EntityState.combat.action`) that differs from the predictor's at
  `ack` counts as a disagreement (`synced` turns false, the client sends `RESYNC`). A `STAGGER`
  or `DEFEATED` it shows is adopted at once (a stagger it cannot time is held until the authority
  ends it), and a snapshot showing `NONE` ends one the predictor holds.
- `MOTION` carries the bookkeeping exactly: the combat action, its elapsed ticks and duration,
  `exhausted` and the regen timer (`PlayerMotion.combat`, `exhausted`, `sinceDrain`). The
  predictor adopts a stagger, defeat or idle state from it with its timer; an attack, block or
  dodge in progress comes from the player's own inputs, so the predictor keeps its own record
  (with the resolved attack). A defeated player therefore stays `DEFEATED` and in sync.

### Contracts (all additive)

- `@fch/protocol`: `combat.ts` (`DAMAGE_TYPES`, `HIT_LOCATIONS`, `ATTACK_KINDS`, `COMBAT_ACTIONS`,
  `COMBAT_PHASES`, `CombatState`); `EntityState.combat`; `ENTITY_DAMAGED` gains optional
  `damageType`, `hitLocation`, `blocked` and `health` (always set by combat); new events
  `ATTACK_STARTED`, `ATTACK_PARRIED`, `ATTACK_EVADED`, `DODGE_STARTED`, `ENTITY_STAGGERED`,
  `ENTITY_DEFEATED`. Combat events are public; presentation (#40) reads them.
- **Wire (ADR 0027): `PROTOCOL_VERSION` 3.** `SHAPE.COMBAT` (bit 5) and three fields appended to
  the table: `HEALTH` and `HEALTH_MAX` (1/16 point) and `COMBAT_FLAGS` (phase index in bits 0–1,
  action index in bits 2+). All three are discrete (never extrapolated): health moves in steps.
  `snapshotFields()` lists `combat` as `wire`; `wire.test.ts` round-trips every action and phase.
  `COMBAT` is the codec's first _gated group_: health and action change rarely while fighters
  move every tick, so a message spends one `live` bit on the group when no fighter's combat
  changed, and otherwise only the fighters whose combat changed send it (one `moved` bit for the
  others). Without this, three more fields cost 12 bits of Exp-Golomb orders in every message and
  pushed the 10-player bench from 31.6 to 32.1 kbps, over the 32 kbps budget; with it, 31.7.
- **`MOTION` (ADR 0027 §8)** grows from 78 to 91 bytes within version 3: flags bit 1 marks the
  bookkeeping tail (action:u8, elapsed:u16, duration:u16, sinceDrain:float64), bit 2 is
  `exhausted`. `PlayerMotion` gains the optional `combat` (`MotionCombat`), `exhausted` and
  `sinceDrain`; the sim exports `motionBookkeeping(state)` for the senders.
- Content: the `moveset` type and the optional item `moveset` field.
- Sim: `SimConfig.combat`, `SimContext.weapons`, `PlayerMotionState.combat`, `stepMover`'s
  optional `mods`, and `Sim.spawnCombatant` / `despawnCombatant` / `setCombatantControl` /
  `getCombatant` (server side, for enemies in #44 and for tests) and `mirrorEquipment` (prediction
  only).

### Prediction uses the authority's stats

The owner already receives its equipment and aggregated stats privately (`EQUIPMENT_CHANGED`,
ADR 0017). The client keeps the latest and passes it to `Predictor.setEquipment`, which mirrors it
into the predictor's sim (`mirrorEquipment`: no inventory change, no event; the authority's stats
replace the recomputed ones so modifier sources the predictor lacks still count). Predicted
movement speed, stamina pool and weapon timings then match the server's.

## Numbers (agent's choice; balance may change them)

`DEFAULT_COMBAT`: player health 100; attacking ×0.4 speed, blocking ×0.5 speed and ×0.5 regen;
block arc 120°, 80% reduction, 2 stamina per point; parry window 200 ms on a fresh press only,
re-armed 400 ms after release, free of stamina; parry stagger 900 ms, guard-break stagger 700 ms; dodge 400 ms at 7 m/s, 20 stamina, i-frames 50–300 ms, cancels
recovery; input buffer 250 ms; armour floor 25%. Movesets:

| Moveset             | Light (wind-up/active/recovery ms, ×dmg, stamina, arc) | Heavy                              |
| ------------------- | ------------------------------------------------------ | ---------------------------------- |
| `unarmed` (fists)   | 150/100/200, ×1, 8, 30°                                | 400/100/350, ×2.2, 18, 20°, 250 ms |
| `club` (stick)      | 200/100/250, ×1, 10, 70°                               | 450/150/450, ×1.8, 22, 100°, 300   |
| `hand-stone` (rock) | 200/100/300, ×1, 10, 30°                               | 500/100/450, ×2, 22, 10°, 350      |
| `heavy-two-handed`  | 400/150/450, ×1, 18, 90°, 150                          | 750/150/650, ×1.8, 32, 120°, 600   |

Unarmed and the stick and rock are viable early: a fist lands in 150 ms for 8 stamina (12 punches
from a full pool), the stick reaches 1.4 m for 5 damage, the rock hits for 6.

## Not done here

- **Lag compensation (server rewind).** #39's notes allow rewinding targets a few ticks. There
  are no enemies yet, and a strike sweeps for at least 100 ms with 0.5–0.6 m of radii, so it is
  left for when enemy AI (#44) gives melee a moving target; the hit system takes target positions
  in one place, so a history of a few ticks can be added there.
- Ranged attacks and throwables (#41), presentation, blood and gore (#40), downed and death (#42).

## Consequences

- A new weapon needs a `moveset` (or reuses one) and item stats: no system change.
- Enemy AI drives fighters through `CombatControl` with the same buttons and rules as players.
- Clients older than protocol 3 are rejected at `WELCOME` as before.
