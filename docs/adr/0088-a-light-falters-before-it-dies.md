# ADR 0088: A light falters before it dies

- Status: Accepted
- Issue: #380
- Date: 2026-12-26

## Context

Until #380 a flashlight that ran dry cut off on the tick its fuel reached 0, with no warning. The
client drew the beam only from the sim's `on`: no dimming, no flicker, no sound, no meter. At night
that means the world goes dark at once, with creatures that answer light acting on it the same
tick. After #379 a battery lasts about 1111 s switched on, so most players meet this on day two or
later, when they have stopped thinking about the battery at all.

The supervisor's outline for #380: in the sim, a low-charge state derived from content; in the
client, dimming and flicker over the last stretch and a sound cue, respecting reduced motion, with
no new HUD element (the HUD lane owns those).

## Decision

**Running low is a rule, derived, with its line in content.** A light kind may declare
`low: { secondsLeft }` (only with `fuel`; a content test checks it). A light is _low_ when it is
lit and its fuel left lasts no more than that at its drain (`isLow` in `packages/sim/src/light`).
It has no state of its own: it begins as the fuel crosses the line and ends when the light goes
off, runs dry or is refilled. The flashlight's line is 60 s (agent's choice).

**Its power is unchanged.** A low light lights as far and as brightly as a full one, for players
and for creatures (`lightLevelAt`, `isInLight` are untouched). The falter is what a player sees
and hears; the rule that matters (when it goes out) is the same as before. Making a dying light
weaker for creatures too would be a balance change for #99.

**How it travels.** Additive only:

- `LightState.low?: true` (the roster). Every client sees every player's light falter, and the
  roster's deep comparison sends it once as it changes, not every tick.
- `LIGHT_CHANGED.low?: true`, and a new reason `LOW` sent once to the holder (private) as it turns
  low. A switch or sync while low carries `low` too.

**How it looks (client only).** `engine/lighting/flashlight-falter.ts`:

- `falterLevel(progress, since, seed, reducedMotion)`: brightness over the last stretch. It dims
  from 1 to 0.35, holding up early (`p^1.6`). It also dips to a fifth of that in 1/24 s steps, with
  a chance that rises from 1.5 % to 30 % as it nears the end, plus two quick stutters as it turns
  low so the change is noticed. The noise is a hash of the light and the step, never
  `Math.random`, so captures and films repeat.
- With `prefers-reduced-motion` it only dims, steadily: no stutter, no flicker.
- `FlashlightFalter` times each drawn light: a remote one from when this client first sees it low,
  over its kind's line. The local one follows its real seconds left, from its own private events,
  so it is right after a switch off and on, or a rejoin, part-way through.
- The brightness scales everything the beam draws: the real spot light, the volumetric cone, the
  fake held-light pools (their strength, `w`) and the lens glow. The beam's on/off is still the
  sim's (#375).

**How it sounds.** Two cues, heard only by the light's holder: `sound.flashlight-low` as it turns
low, and `sound.flashlight-dies` as it runs dry. Both are the existing switch recording
(`foley/flashlight-click`, CC0, in `ASSETS.md`) played lower. That needed one additive field on
the `sound` type, `rate` (playback rate before jitter), so no new asset was added.

**Seeing it.** Test starts → **Failing flashlight** (`start-scenario.failing-flashlight`): night
one with 75 s of light. It shines fully for a few seconds once play starts, falters for a minute
and dies. Test-kit builds only, like every test start. `scripts/flashlight-falter-clip.ts` renders
the falter frame by frame on the look-dev page; `scripts/flashlight-falter-shots.ts` captures it
on the owner-view phone.

## Consequences

- No HUD element. A charge meter, if one is wanted, is the HUD lane's.
- Another light kind (a torch, a lantern) gets the same falter by declaring `low`, with no code.
  Their look today is a point light with its own flicker; scaling that by the falter is left until
  one runs low in play.
- A remote light first seen part-way through its low stretch (a late join) is drawn from the
  start of the falter. It still goes out when the sim says so.
