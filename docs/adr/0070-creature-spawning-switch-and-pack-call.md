# 0070: Creature spawning has a content switch, and the AI calls its pack

- Status: accepted
- Date: 2026-12-25
- Issue: #46 (the Hollowed)

## Context

The Hollowed are the first enemy in the zone tables. Until #46 every table was empty, so the
spawner (#44) ran in every game and spawned nothing. With entries in the tables, it would put
creatures into the shipped game at once. They still have stand-in bodies (the model is pending
the art-style decision, #315), and the owner should not meet them that way. The bible's Hollowed
also hunt in packs: one sees you and the others nearby come too.

## Decision

1. **The switch is content.** `session-preset.enemySpawns.enabled` turns the spawner on or off. It
   is off in every shipped preset, with the reason written beside it, until the models land. The
   sim takes an override, `createSim({ enemySpawns })`. Only test-kit builds pass one (dev,
   end-to-end and Pages-preview builds), from Test starts → Creatures (a scene param, because an
   iOS artifact preview cannot pass a query string) or `?creatures=on`. A production build and
   the game server never take it from a client.
2. **Day 1 stays learnable.** These are content numbers in the same preset, agent's choice:
   - outside NIGHT, nothing spawns within `campClearRadius` (80 m) of the camp;
   - a new game (one that starts on Day 1) has a quiet start of `graceSeconds` (120 s). A game
     started later, such as a test start or a save, is already under way and gets none.
3. **The pack call is generic AI data.** `enemy.ai.alertRadius` (0 by default, so existing
   enemies are unchanged): when a brain starts a chase, every brain of its faction within the
   radius that is calm (not chasing, attacking, stunned, fleeing or down), hostile to the target
   and leashed near it becomes fully aware of the target and chases it. Called brains do not call
   further, so one cry raises one pack, not the forest. A brain may call again once it has
   returned to calm (IDLE or PATROL). The sim raises `ENEMY_ALERTED` (additive protocol event)
   with the caller, the target and those it called, for audio and the HUD later.
4. **Both are measured with spawning on.** A sim test and an end-to-end test run with the switch
   on, and `pnpm perf:check` measures the 10-player room at night with it on (30 creatures)
   against the same tick budgets as the plain room. The switch is never flipped on untested.

## Consequences

- Turning creatures on in the real game is a one-line content change, made once the models land
  (#46 stays open until then).
- Later enemies (#47–#50) add table entries without touching the switch.
- The client still draws every creature as the stand-in, with the fallback gore profile. The
  Hollowed's profile is that same `gore-profile.flesh`. Choosing a profile per creature needs
  the enemy id in the snapshot (a wire field and a protocol bump), when a creature with another
  profile arrives.
