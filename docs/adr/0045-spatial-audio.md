# ADR 0045: Spatial audio is a client bridge over data-driven sounds

- Status: accepted
- Date: 2026-12-20
- Issue: #75
- Related: ADR 0036 (day/night phase clock), ADR 0037 (zone streaming), `docs/design/audio-direction.md` (#138)

## Context

Directional growls and whispers are core to the horror (bible → Audio). The game needs a mixer
with volume settings, positional sound on entities, ambience that changes with the zone ring and
the day/night phase, music that follows the game's state, and sounds named by ID with variation
pools. The owner plays on iPhone, where Safari keeps Web Audio silent until a real user gesture.
Several build agents work in parallel: the audio must not edit the game scene, the character or
combat presentation, networking, or the server room. Sound is recorded, never synthesized
(audio direction).

## Decision

1. **Four additive content types** in `packages/content` (`src/audio.ts`):
   - `sound`: an ID mapped to a pool of recorded library files (`<category>/<name>`) with
     weights and per-variation gain, a bus, a designed loop length and an optional spatial
     falloff. A pool never plays the same variation twice running.
   - `soundscape`: one per zone ring, with looping beds for each phase and scattered positional
     one-shots (the far owl, crows, a snapping branch, a distant growl).
   - `music-cue`: exactly one per music state (`CALM`, `TENSION`, `COMBAT`, `SAFE_AT_FIRE`), with
     stems, fade times and a minimum hold.
   - `sound-emitter`: looping positional layers anchored to every entity of a kind (optionally
     only while it moves a certain way) or to the camp fire, crossfaded by listener distance.
     Systems name sounds by ID; adding or swapping a recording is a content change.
2. **Mixer.** One `AudioContext` for the app: `MASTER` → `MUSIC`, `SFX`, `AMBIENCE`, `VOCAL`,
   `UI` gain buses. Volumes are faders (0..1, gain = value², which sounds even) in their own store
   and localStorage key (`fch.audio.v1`), so the shared `Settings` shape is untouched; the main
   menu's Settings panel has a Sound section.
3. **Spatial.** Positional sounds go through an HRTF `PannerNode` (inverse distance model, the
   sound's ref/max distance and rolloff) after a low-pass filter. The listener follows the active
   camera's world matrix every frame.
4. **Occlusion is an approximation, not a ray cast.** The forest is dense everywhere except the
   camp clearing, so a sound is muffled (falling low-pass cutoff, slightly lower level) by the
   metres it travels through trees: nothing in the first 8 m, full strength (700 Hz, −5 dB) after
   another 90 m, and none for the part of the path that crosses the clearing. Terrain or structure
   ray casts can replace `occlusion()` later behind the same output.
5. **Ambience** is one looping voice per distinct bed sound, steered by ring weight × phase
   weight. Rings crossfade over 40 m around each boundary (the look's air band); phases over 20 s.
   A bed shared by neighbouring rings (the late-autumn bed) therefore never dips at a boundary;
   only the ring's accent (pines, a creek, a low wind) fades.
6. **Music state is derived on the client from public state**, never decided there: combat for 6 s
   after the local player hits, is hit, parries, evades or is staggered (public `#39` combat
   events, so it doesn't depend on unmerged combat presentation); safe-at-fire inside the fire's
   light after dark; tension out in the dark or with an enemy within 30 m; calm otherwise. Combat
   cuts in at once; other changes wait out the current cue's hold.
7. **Mounting without touching the game scene.** `scenes/index.ts` wraps the game scene
   (`withGameAudio`): its `load`, `frame` and `unload` run the scene's, then the audio bridge's.
   The listener reads `activeCamera()`, which `ThirdPersonCamera.update` sets (one line). Entity
   emitters reconcile at the tick rate, from the game store; the frame only sets numbers on
   preallocated voices and schedules automation only when a value changes.
8. **iOS unlock.** The engine is created at boot; the context itself is created inside the
   player's first `touchend`, `pointerup`, `click` or `keydown` (not `touchstart`, which iOS does
   not count), which also starts one silent sample and resumes it. The listeners re-arm whenever
   the context stops running (iOS "interrupted" after backgrounding or a call). On iOS 17+ the
   audio session is set to `playback`, so the game is heard with the ring/silent switch on.
   `<html data-audio>` reports the context state in every build.
9. **Formats and memory.** Each recording loads on demand in one format: Ogg Opus where the
   browser says it plays it, otherwise (iOS Safari) the AAC twin; an Opus file that fails to
   decode switches the engine to AAC. Decoded buffers are reference-counted and dropped 15 s
   after the last user (a 30 s stereo loop is ~11 MB of PCM). Zone accents and music stems are
   `streamed` in the library: outside the first-playable budget.

## Consequences

- New sounds, zone soundscapes, music cues and emitters are content only; the client has no
  per-ID logic.
- Footsteps are a looped recording paced by movement mode, not synced to the animation's foot
  plants; a later issue can emit step events from the animation instead.
- Occlusion ignores terrain and buildings; the cabin tiers and ridges will want real ray casts.
- The Scare Director (later issue) plays stingers and positional scares through `playOneShot`
  and the same buses, and can duck the ambience before a scare.
