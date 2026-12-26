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

- **It dims** from 1 to a floor of **0.55**, holding up early (`p^1.6`). The floor is where the
  beam's pool of light is still plain to see beside the campfire on the phone, because the light
  keeps its full power until it is out. A beam that looked dead while it still worked would mislead
  (first review: a floor of 0.35 read as dead in the last seconds).
- **It falters on a schedule, not by chance per frame** (`falterSchedule`, seeded by the light, so
  captures repeat):
  - two short, deep stutters as it turns low, so the change is noticed;
  - then dips at uneven gaps of about an eighth of the seconds left (5–9 s at first, about 0.6–0.85 s
    at the end);
  - dips that get longer (about 60 to 250 ms) and deeper (keeping about 60 % down to 15 % of the
    dimmed brightness) towards the end.
    It feels worse and worse by the dips' length and depth and the gaps' unevenness, not by their
    rate.
- **Photosensitivity: at most 3 falls of brightness in any one second, the switch-off included.**
  This is a hard limit, not a tuning:
  - each falter starts at least 0.55 s after the last, so any second holds at most 2;
  - none starts in its last 0.6 s, so the switch-off is at most the third;
  - none starts within 1 s of the player switching it back on.
    Its timeline is the light's **fuel**: seconds since its fuel crossed the line. Switched off, the
    fuel stops, and on again it carries on from where it was. A switch-off and on, a refill or a
    rejoin can therefore neither replay the stutter nor stack falters. The falter clock never runs
    backwards, so no dip can come twice. Tests check 200 seeds over the whole stretch at 120 samples
    a second, and the same through `FlashlightFalter` with switches and rejoins: the worst second has
    2 falls. The first version reached 10, because it rolled a chance of up to 30 % every 1/24 s.
- **Only the local player's own beam falters.** Other players' beams only dim, timed from when this
  client first sees them low (kept while one is switched off). Beams that overlap on screen add no
  falls, so the limit holds for the whole picture. The holder still sees their own light falter;
  everyone sees it dim.
- With `prefers-reduced-motion` it only dims, steadily: no stutter, no dips.
- `FlashlightFalter` times the local light from its own private events at their tick (charge and
  drain), so it is right after a switch off and on, or a rejoin, part-way through. Its clock is sim
  time (the newest snapshot's), run smoothly between snapshots on the frame clock and never
  backwards, so it keeps pace with the battery through slow frames and stalls.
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
the falter frame by frame on the look-dev page. `scripts/flashlight-falter-phone.ts` captures it on
the owner-view phone, upright and sideways: stills, and a film of its last 15 s rendered frame by
frame. It pauses the single-player sim and sets the falter clock (`__FCH_FALTER_CLOCK__`, debug
builds only) to each moment shown.

## Consequences

- No HUD element. A charge meter, if one is wanted, is the HUD lane's.
- Another light kind (a torch, a lantern) gets the same falter by declaring `low`, with no code.
  Their look today is a point light with its own flicker; scaling that by the falter is left until
  one runs low in play.
- A remote light first seen part-way through its low stretch (a late join) dims from full. It
  still goes out when the sim says so.
