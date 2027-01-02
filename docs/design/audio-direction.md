# Audio direction

The owner's decision (bible → Core Architecture Decisions → Audio): _Hollowman_ sounds like a
grounded, cinematic horror film. Every sound starts as a **real recording**: field recordings,
foley, animals, voices and acoustic instruments. We then process it for dread. The prequel's
sound is not the reference.

## Rules

1. **Recorded, not synthesized.** Every shipped sound effect, ambience, stinger and drone starts
   from a microphone recording. Web Audio may process recordings at run time (filters, reverb,
   panning, pitch, granular stretch), but it never generates the source.
2. **No retro.** No chiptune, 8-bit, bit-crushed, square-wave, arcade or obviously synthesized
   "retro" sounds anywhere in the shipped game. That includes UI sounds.
3. **Processed for horror.** Raw recordings are a starting point. We shape them with:
   - **low end:** pitch down creature sounds, boost 40–120 Hz on impacts, keep a sub layer under
     the dread drone;
   - **reverb:** a dark forest space (long, diffuse tail, high frequencies damped) for anything
     the player can't see;
   - **distance:** low-pass and lower level with distance, and less direct sound than reverb.
     Far fire, distant growls and the owl are pre-filtered this way; at run time HRTF panning
     plus a distance low-pass does the rest.
4. **Silence is a sound.** The mix leaves space. Ambience drops before scares, and the stinger
   lands on near-silence.
5. **Licensing.** CC0 first, CC-BY only with credit in `ASSETS.md` and the game's credits. Never
   CC-BY-NC, CC-BY-ND, "personal use" packs or anything without a clear licence (bible
   Non-Negotiable 12).
6. **Formats and budget.** Opus in Ogg (`.ogg`, 48 kHz) with an AAC fallback (`.aac.m4a`) for
   browsers without Ogg Opus. Loops are 20–40 s with a crossfaded seam. Codec padding makes a
   decoded file a few milliseconds longer than the loop, so play loops with `loopEnd` set to the
   designed length (in `tools/audio-library/src/library.ts`). The core sounds stay well
   under 2 MB per format, inside the 20 MB first-playable budget.

## Categories and references

These are references for feel, not material to copy.

| Category            | What it should feel like                                                                                                       | References                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Forest ambience     | A real night forest: wind through tall trees, leaves, insects, a far owl. Never silent, never busy. Uneasy because it is real. | _The Blair Witch Project_ (1999) night woods; _Alan Wake 2_ Cauldron Lake forest; _The Witch_ (2015) |
| Campfire            | Warm, close, safe: roar, hiss and wood pops. Heard from the treeline it thins to a far, muffled crackle.                       | _The Long Dark_ fires; _Firewatch_ campsites                                                         |
| Footsteps           | Honest foley: crunching leaves, packed dirt, hollow boards in the cabin. Weight and pace change with movement.                 | _The Last of Us Part II_ foley; _Amnesia: The Bunker_                                                |
| Flashlight          | A small, mechanical thumb switch: dry and close, the only clean sound in the dark.                                             | _Alan Wake_ (2010) flashlight; _Outlast_ camcorder clicks                                            |
| Chihuahuas          | Real small dogs: sharp, close barks and a low, trembling growl. Fierce, not cute, never cartoon.                               | Field recordings of chihuahuas and terriers; _A Plague Tale_ animal foley                            |
| The Hollowman       | Human breath pitched down and slowed; wood creaks and snaps for his limbs; a deep growl heard from far away.                   | _The Ritual_ (2017) creature; _Hereditary_ (2018) tongue click; _It Follows_ (2014) footsteps        |
| Jump-scare stingers | Acoustic violence: a slammed piano, a scraped cello, a reversed swell into the hit, all in a big dark reverb.                  | _The Conjuring_ (2013) stingers; _Sinister_ (2012) score; _Resident Evil 7_                          |
| Dread drone         | A bowed instrument (cello, bowed cymbal) slowed and low-passed to a beating, felt-more-than-heard bed.                         | _Annihilation_ (2018) score; _Under the Skin_ (2013) strings; _Silent Hill 2_ (2024) ambience        |

## The library

The first recorded library is defined in `tools/audio-library/src/library.ts`: one entry per sound
with its sources and processing. It is built into its own asset bundle, `apps/client/public/assets/audio/<category>/`
(categories: `ambience`, `foley`, `creature`, `stinger`, `music`). Asset refs are
`<category>/<name>`, with the AAC fallback at `<category>/<name>.aac`; the client audio system
loads one of the two per sound (Ogg Opus where the browser plays it, otherwise AAC) rather than
the whole bundle. Every source and every output
file is in [`ASSETS.md`](../../ASSETS.md).

```sh
pnpm audio:fetch     # download the source recordings (verified by SHA-256) into tools/audio-library/_source/
pnpm audio:build     # process them with ffmpeg into .ogg (Opus) and .aac.m4a
pnpm audio:listen    # write a listening page with every sound, its source and licence
```

To add a sound: find a CC0 recording (Freesound with the CC0 filter, OpenGameArt CC0,
archive.org public domain), add an entry to `library.ts`, run the three commands, list the new
files in `ASSETS.md`, and listen to it on the review page before committing.

### Blows

The sounds of a fight (#487) are in `tools/audio-library/src/blows.ts`: families (a stick on a body, a
fist on a body, a blow caught on a held weapon, ...), each light, at the end of a chain, heavy and
killing, in four takes. All are dry and blunt, over at once, and strike once: a take whose recording
knocks again is cut off before it, and a test listens for it in the shipped files. The owner chose the
stick's from three mixes; the others are made to go with it.

Which family is heard is content: a moveset says what it `strikes` with, a gore profile what its `body` is
made of, and `combat-feedback`'s `sounds.blows` names the sound of every pair. To add a weapon or a
creature, name its material there; for a new material, add it to `packages/content/src/schema/blows.ts`
and a row for each pair it makes. Content validation reports a pair without a sound.

The recordings of blows load after the game's first frame, four at a time, so that nobody waits for
them; a blow that lands sooner sounds with the plain `sounds.blow`.

The scream of one that starts to run at someone (#492) is the enemy's `sounds.rush`, by default none:
`tools/audio-library/src/screams.ts` makes the Hollowed's six takes. The sim says who screams and
when (`RUSH_STARTED`; `RUSH_HUSHED` is the quiet before it), and `apps/client/src/audio/rush-screams.ts`
plays it from the creature's mouth all the way, each creature at a pitch of its own. Full level within
10 m, 3 dB less at 20 m, 5 dB less at 30 m; at its loudest it stays about 3 dB under a light blow
that lands on the player. It rises until it is cut off, and the cut comes with the blow: a take at
least as long as the run ahead is picked, a short run comes into it later, and its pace follows what
is left of the run. One that answers another is softer and shorter (`sounds.rushAnswer`).

## Out of scope for this document

Run-time mixing (buses, ducking, the Dread meter's audio distortion, HRTF settings) belongs to the
client audio system and the Scare Director, which use this library. The client audio system
(#75, `apps/client/src/audio/`, [ADR 0045](../adr/0045-spatial-audio.md)) plays sounds by
content ID (`packages/content/src/defs/sound/`), never by file.
