/**
 * The recorded sound library (#138, docs/design/audio-direction.md).
 *
 * `SOURCES` lists every third-party recording we start from: all CC0 field and foley recordings
 * from Freesound. `SOUNDS` says how each shipped sound is made from them: which part of which
 * recording, and how it is processed (pitch, filters, convolution reverb, reversal, looping).
 * `pnpm audio:build` turns this data into ffmpeg graphs (graph.ts). Nothing here is synthesized:
 * the only generated signal is the noise impulse response the reverb convolves recordings with.
 */

export type License = 'CC0-1.0' | 'CC-BY-4.0';

/** Licences the game may ship (bible Non-Negotiable 12, issue #138). */
export const ALLOWED_LICENSES: readonly License[] = ['CC0-1.0', 'CC-BY-4.0'];

export interface Source {
  /** Freesound sound ID. */
  id: string;
  title: string;
  author: string;
  license: License;
  /** The sound's page, which states its licence. */
  page: string;
  /** What we download. */
  url: string;
  sha256: string;
  /** What the recording is, from its page. */
  notes: string;
}

/** Freesound serves full-quality originals only to signed-in users; the HQ preview is public. */
const fs = (
  id: string,
  user: string,
  previewUser: string,
  title: string,
  sha256: string,
  notes: string,
): Source => ({
  id,
  title,
  author: user,
  license: 'CC0-1.0',
  page: `https://freesound.org/people/${user}/sounds/${id}/`,
  url: `https://cdn.freesound.org/previews/${id.slice(0, -3)}/${id}_${previewUser}-hq.mp3`,
  sha256,
  notes,
});

export const SOURCES = {
  forestNight: fs(
    '662095',
    'Dokuta_Gerovv',
    '11310256',
    'amb_forest_night.wav',
    '7654d6c0d48a676253ff069ff67b9341bbffc30b6b9162565c0eeecb23df8051',
    'Field recording of a forest on a summer night, Kilkis, Greece (insects, light air)',
  ),
  windNight: fs(
    '106134',
    'j1987',
    '367313',
    'windynight.wav',
    '85bc670bcd47d41e7343d1673b9e41a691e99f104e245fa55ee584da8aa25f8d',
    'Wind through the trees of a Swedish forest at night',
  ),
  owl: fs(
    '745208',
    'Patrick_Corra',
    '8711646',
    'Tawny owl hooting',
    'b0964fd40d099ac3d4e000a6dd3ee76c75bca44edd329382fda04dfa3673d242',
    'A real tawny owl at night, Castle of Marostica, Italy',
  ),
  campfire: fs(
    '729395',
    'HECKFRICKER',
    '12863902',
    'Campfire 01',
    '2b7533bba55456bfd45b887ab94d7cc1e4e7ba330510d26131147e69f4185342',
    'Close recording of a campfire (Tascam DR-05X)',
  ),
  stepsLeaves: fs(
    '833012',
    'JoelMcDaniel',
    '17706853',
    'Footsteps through Leaves Steady Pace',
    '1320e643c4b365ff295910a4678901c0e9ebe0dd5ed4ef43a454e42b7daccfed',
    'Footsteps through dry leaves (Zoom H6, Sennheiser MKE 600)',
  ),
  stepsDirt: fs(
    '389454',
    'lzmraul',
    '6060491',
    'Footsteps_On_Dirt.wav',
    '730ee984c9731046045be83004b86909dd02ff063900a794ee6bac1f2b678f25',
    'Footsteps on dirt (foley)',
  ),
  stepsWood: fs(
    '426620',
    'mrh4hn',
    '8238671',
    'Footsteps on Wood Floor.wav',
    '945efbfbc83aa17f9e15d9b84382cd99cd244f4d6913f7453493ceab6430acb9',
    'Footsteps on a wooden floor',
  ),
  flashlight: fs(
    '690300',
    'Ralph0o7',
    '13580458',
    'Flashlight Switch Click',
    'c56aa632410a9612f3ab6e661cdb041c1f0adff486c97b4a62f63fb2e6868920',
    "A real flashlight's switch (Sennheiser e845)",
  ),
  chihuahuaBark: fs(
    '842355',
    'TheKingOfGeeks360',
    '15895934',
    'Dogs - Chihuahua Barking, Close Perspective',
    'f680b84e53665aeb616723ae957a01db8b6231cef0195745cc381f194fb4b3cf',
    'A real chihuahua barking, close',
  ),
  chihuahuaGrowl: fs(
    '393573',
    'kijjaz',
    '26950',
    '20170520 Kijjaz - Chihuahua Dog Growling.wav',
    '2e2e9af5b137b6679b099b62c527aeaa1f13052959a5ebc1c6b9fca21055afd3',
    'A real chihuahua growling (MXL Cube)',
  ),
  breath: fs(
    '574208',
    'mucky_pete7',
    '8523091',
    'MONSTER BREATH 1.wav',
    'c21489ff1b4e6304e094edf7ab6ed25cc6324cafaaec0a143ef0302d97618cac',
    'Human heavy breathing and mouth noises (Sennheiser MKH 416)',
  ),
  treeCreak: fs(
    '140047',
    'felix.blume',
    '1661766',
    'A tree is creaking in the patagonian forest of Argentina in a deep creaky sound.',
    'a36a9b8f03032bd4866c98d57cec3f8b5e63cf8e5aeca0d41295016d746dd91f',
    'A real tree creaking in the wind, Tierra del Fuego (Sennheiser MKH50+MKH30, Sound Devices 744T)',
  ),
  branchSnap: fs(
    '452109',
    'kyles',
    '612689',
    'branch break snap crunch nice.wav',
    'fd808fc1629b3b999b794df85c95f5fdaae19e81647c144d46e2a00dec9fbc38',
    'A branch broken by hand',
  ),
  creatureGrowl: fs(
    '869056',
    'SignatureSoundsOrg',
    '19205925',
    'Monster_Growls_Grunts_10',
    '2c773c50db88edb49f8cec763218be6f1d8dd60c9a7c32fa90db97c6a8ea0346',
    'Recorded human creature vocal: a low growl',
  ),
  pianoSlam: fs(
    '389670',
    'TylerAM',
    '7158173',
    'Piano slamming; close.wav',
    '9441cf70e6595b7d61514b0555ae2bbe1afc609dd04d886cfb133ef7feed523d',
    'An acoustic piano being slammed shut, close',
  ),
  pianoLowHit: fs(
    '795634',
    'VizAion',
    '17061405',
    'Wood, Hit, Inside Piano, Very Low',
    'b9c2d264294241e8416868b2d9b4ffa568776af54efee759ac1a4f81b85be5a1',
    'Hits inside an acoustic piano, with string resonance',
  ),
  celloScrape: fs(
    '571173',
    'PLukx',
    '1944550',
    'Concrete Cello_18_Scrapes_low_level.wav',
    '4893ad7ad460aa0d2ac91bed71e24dd0603d5e79fa6602f050e5cf2a29d49c9c',
    'Bowed cello scrapes and sul ponticello (recorded acoustic cello)',
  ),
  celloDrone: fs(
    '465558',
    'carrieedick',
    '9572672',
    'cello drone.wav',
    '62c409e5cd86acfb7fe9e3927c1c1b75de27a01095ab37db594c7e7fd77bd40b',
    'A recorded cello, edited into a drone',
  ),
  bowedCymbal: fs(
    '436678',
    'thecoug',
    '8138755',
    'BowedCymbal.wav',
    '2ec5f5793371ef5095de6c5c34b1518941330ad1600bd1d4f3354dee2dfcd20a',
    'A cymbal bowed with a violin bow',
  ),
} as const satisfies Record<string, Source>;

export type SourceKey = keyof typeof SOURCES;

/** Convolution reverb: a decaying, damped noise impulse response. */
export interface Reverb {
  /** Tail length in seconds. */
  seconds: number;
  /** Level of the reverb (0..1). */
  wet: number;
  /** Level of the untouched signal (0..1). */
  dry: number;
  /** Low-pass on the tail, Hz: lower is darker. */
  damp: number;
}

export interface Layer {
  source: SourceKey;
  /** Part of the recording to use, in its own seconds. */
  start: number;
  end: number;
  /** Where the layer starts in the sound, in seconds. */
  at?: number;
  gainDb?: number;
  /** Playback-rate change: below 1 is lower and slower (like slowing tape). */
  pitch?: number;
  /** ffmpeg audio filters applied after trimming and pitch. */
  filters?: readonly string[];
  reverb?: Reverb;
  /** Play the layer backwards (after its reverb), e.g. for a reversed-reverb swell. */
  reverse?: boolean;
  /** ffmpeg filters applied last (after reverb and reversal). */
  after?: readonly string[];
  fadeIn?: number;
  fadeOut?: number;
}

export type Category = 'ambience' | 'foley' | 'creature' | 'stinger' | 'music';

export interface Sound {
  /** File name and asset ref: `audio/<name>`. kebab-case. */
  name: string;
  category: Category;
  description: string;
  layers: readonly Layer[];
  /** ffmpeg filters on the summed layers. */
  post?: readonly string[];
  reverb?: Reverb;
  /** Final length in seconds. */
  length: number;
  /** Seamless loop: the last `crossfade` seconds blend into the start. */
  loop?: { crossfade: number };
  /** 1 for positional sounds (panned at run time), 2 for beds and stingers. */
  channels: 1 | 2;
  /** Peak level after normalization, dBFS. */
  peakDb: number;
}

const FOREST_REVERB: Reverb = { seconds: 2.8, wet: 0.45, dry: 0.75, damp: 2500 };

export const SOUNDS: readonly Sound[] = [
  {
    name: 'forest-night',
    category: 'ambience',
    description: 'Night forest bed: wind in the trees, leaves, insects and a far owl. Loop.',
    layers: [
      { source: 'forestNight', start: 2, end: 44, gainDb: 0 },
      {
        source: 'windNight',
        start: 1,
        end: 21,
        at: 0,
        gainDb: -5,
        filters: ['lowpass=f=5000'],
        fadeIn: 2,
        fadeOut: 4,
      },
      {
        source: 'windNight',
        start: 1,
        end: 21,
        at: 16,
        gainDb: -5,
        pitch: 0.94,
        filters: ['lowpass=f=5000'],
        fadeIn: 4,
        fadeOut: 4,
      },
      {
        // A third pass so the wind never drops out across the loop seam.
        source: 'windNight',
        start: 2,
        end: 15,
        at: 33,
        gainDb: -5,
        pitch: 1.04,
        filters: ['lowpass=f=5000'],
        fadeIn: 4,
      },
      {
        source: 'owl',
        start: 4.6,
        end: 8.4,
        at: 13,
        gainDb: -13,
        filters: ['highpass=f=200', 'lowpass=f=1600'],
        reverb: { seconds: 3, wet: 0.8, dry: 0.35, damp: 1400 },
      },
    ],
    length: 40,
    loop: { crossfade: 2 },
    channels: 2,
    peakDb: -4,
  },
  {
    name: 'owl-distant',
    category: 'ambience',
    description: 'A tawny owl far off in the trees. One-shot for positional use.',
    layers: [
      {
        source: 'owl',
        start: 4.6,
        end: 8.4,
        filters: ['highpass=f=200', 'lowpass=f=1800'],
        reverb: { seconds: 3, wet: 0.7, dry: 0.5, damp: 1500 },
      },
    ],
    length: 6.5,
    channels: 1,
    peakDb: -3,
  },
  {
    name: 'campfire-near',
    category: 'foley',
    description: 'The camp fire up close: roar, hiss and wood pops. Loop.',
    layers: [{ source: 'campfire', start: 10, end: 42, filters: ['highpass=f=40'] }],
    length: 30,
    loop: { crossfade: 2 },
    channels: 2,
    peakDb: -3,
  },
  {
    name: 'campfire-far',
    category: 'foley',
    description: 'The camp fire heard from the treeline: muffled and distant. Loop.',
    layers: [
      {
        source: 'campfire',
        start: 50,
        end: 82,
        filters: ['highpass=f=80', 'lowpass=f=1100'],
      },
    ],
    reverb: { seconds: 2.5, wet: 0.6, dry: 0.6, damp: 1200 },
    length: 30,
    loop: { crossfade: 2 },
    channels: 2,
    peakDb: -8,
  },
  {
    name: 'footsteps-leaves',
    category: 'foley',
    description: 'Walking through dry leaves.',
    layers: [{ source: 'stepsLeaves', start: 1.6, end: 9.6, filters: ['highpass=f=60'] }],
    length: 8,
    channels: 1,
    peakDb: -3,
  },
  {
    name: 'footsteps-dirt',
    category: 'foley',
    description: 'Walking on packed dirt.',
    layers: [{ source: 'stepsDirt', start: 0.6, end: 7.6, filters: ['highpass=f=60'] }],
    length: 7,
    channels: 1,
    peakDb: -3,
  },
  {
    name: 'footsteps-wood',
    category: 'foley',
    description: 'Walking on wooden boards (lean-to, watchtower, cabin).',
    layers: [{ source: 'stepsWood', start: 1.4, end: 9.4, filters: ['highpass=f=50'] }],
    length: 8,
    channels: 1,
    peakDb: -3,
  },
  {
    name: 'flashlight-click',
    category: 'foley',
    description: 'The flashlight switch.',
    layers: [{ source: 'flashlight', start: 0, end: 0.235, filters: ['highpass=f=150'] }],
    length: 0.3,
    channels: 1,
    peakDb: -4,
  },
  {
    name: 'chihuahua-bark',
    category: 'creature',
    description: 'A chihuahua barking a warning, close.',
    layers: [{ source: 'chihuahuaBark', start: 0, end: 3.05, filters: ['highpass=f=120'] }],
    reverb: { seconds: 1.2, wet: 0.12, dry: 1, damp: 3000 },
    length: 3.4,
    channels: 1,
    peakDb: -2,
  },
  {
    name: 'chihuahua-growl',
    category: 'creature',
    description: 'A chihuahua growling low at something in the dark.',
    layers: [
      {
        source: 'chihuahuaGrowl',
        start: 1.5,
        end: 5.2,
        filters: ['highpass=f=70', 'equalizer=f=250:t=q:w=1:g=3'],
        fadeIn: 0.05,
        fadeOut: 0.3,
      },
    ],
    length: 3.7,
    channels: 1,
    peakDb: -3,
  },
  {
    name: 'hollowman-breathing',
    category: 'creature',
    description: 'The Hollowman breathing nearby: slow, deep and wet.',
    layers: [
      {
        source: 'breath',
        start: 0.2,
        end: 11.6,
        pitch: 0.78,
        filters: ['lowpass=f=4000', 'equalizer=f=120:t=q:w=1:g=4'],
        fadeIn: 0.1,
        fadeOut: 0.6,
      },
    ],
    reverb: { seconds: 1.6, wet: 0.25, dry: 0.9, damp: 2000 },
    length: 15.5,
    channels: 1,
    peakDb: -3,
  },
  {
    name: 'wood-creak',
    category: 'creature',
    description: 'A trunk creaking under weight: the Hollowman moving, or the forest.',
    layers: [
      {
        source: 'treeCreak',
        start: 8,
        end: 15,
        pitch: 0.9,
        filters: ['highpass=f=60', 'lowpass=f=2400'],
        fadeIn: 0.2,
        fadeOut: 0.6,
      },
    ],
    length: 7.8,
    channels: 1,
    peakDb: -3,
  },
  {
    name: 'branch-snap',
    category: 'creature',
    description: 'A branch snapping in the dark.',
    layers: [{ source: 'branchSnap', start: 0.1, end: 2.8, filters: ['highpass=f=70'] }],
    reverb: { seconds: 2, wet: 0.3, dry: 0.9, damp: 2500 },
    length: 3.5,
    channels: 1,
    peakDb: -2,
  },
  {
    name: 'hollowman-growl-distant',
    category: 'creature',
    description: 'A deep growl from far away in the trees.',
    layers: [
      {
        source: 'creatureGrowl',
        start: 0,
        end: 4.5,
        pitch: 0.8,
        filters: ['highpass=f=40', 'lowpass=f=1200', 'equalizer=f=90:t=q:w=1:g=4'],
        fadeOut: 0.8,
      },
    ],
    reverb: { seconds: 3.5, wet: 0.7, dry: 0.55, damp: 1000 },
    length: 8.5,
    channels: 1,
    peakDb: -3,
  },
  {
    name: 'stinger-slam',
    category: 'stinger',
    description:
      'Jump-scare hit: a reversed piano swell into a slammed piano, low piano strings and a cello scrape.',
    layers: [
      {
        // The swell: the slam's own reverb tail, reversed, so it rushes into the hit at 0.5 s.
        source: 'pianoSlam',
        start: 0.15,
        end: 0.9,
        reverb: { seconds: 2.5, wet: 1, dry: 0, damp: 5000 },
        reverse: true,
        after: ['atrim=start=2.75', 'asetpts=PTS-STARTPTS'],
        fadeIn: 0.25,
        gainDb: -22,
      },
      { source: 'pianoSlam', start: 0.15, end: 2.8, at: 0.5, filters: ['highpass=f=35'] },
      {
        source: 'pianoLowHit',
        start: 0,
        end: 2.6,
        at: 0.5,
        pitch: 0.7,
        gainDb: -2,
        filters: ['equalizer=f=70:t=q:w=1:g=5'],
      },
      {
        source: 'celloScrape',
        start: 76.6,
        end: 78.8,
        at: 0.5,
        gainDb: -6,
        filters: ['highpass=f=200'],
        fadeOut: 1,
      },
    ],
    reverb: FOREST_REVERB,
    length: 4,
    channels: 2,
    peakDb: -1,
  },
  {
    name: 'stinger-scrape',
    category: 'stinger',
    description: 'A harsh, falling cello scrape over a low piano hit: the quieter scare.',
    layers: [
      {
        source: 'celloScrape',
        start: 76.4,
        end: 79.6,
        pitch: 0.85,
        filters: ['highpass=f=150'],
        fadeIn: 0.02,
        fadeOut: 1.2,
      },
      {
        source: 'pianoLowHit',
        start: 0,
        end: 2.6,
        pitch: 0.6,
        gainDb: -3,
        filters: ['equalizer=f=60:t=q:w=1:g=5'],
      },
    ],
    reverb: { seconds: 3, wet: 0.5, dry: 0.8, damp: 2200 },
    length: 5,
    channels: 2,
    peakDb: -1,
  },
  {
    name: 'dread-drone',
    category: 'music',
    description:
      'A low dread bed: a recorded cello slowed and darkened, with a bowed cymbal shimmer. Loop.',
    layers: [
      {
        source: 'celloDrone',
        start: 16,
        end: 37.6,
        pitch: 0.6,
        filters: ['lowpass=f=900', 'highpass=f=25'],
      },
      {
        source: 'bowedCymbal',
        start: 80,
        end: 87,
        at: 9,
        pitch: 0.5,
        gainDb: -14,
        filters: ['lowpass=f=2500'],
        fadeIn: 3,
        fadeOut: 4,
      },
    ],
    // The cello phrase fades as it rings; even out its level so the bed holds steady.
    post: ['dynaudnorm=f=500:g=7:m=15'],
    reverb: { seconds: 4, wet: 0.5, dry: 0.8, damp: 1200 },
    length: 30,
    loop: { crossfade: 6 },
    channels: 2,
    peakDb: -4,
  },
];

/** Where the library is written, relative to the repo root. */
export const OUTPUT_DIR = 'apps/client/public/assets/audio';

/**
 * Shipped files for a sound, relative to `apps/client/public/`. The library is its own asset
 * bundle, `audio` (not `core`): the client loads one format per sound (Opus, or AAC where Ogg
 * Opus can't play), so it must not `loadBundle` both. Asset refs are `<category>/<name>` and
 * `<category>/<name>.aac`.
 */
export function outputFiles(sound: Sound): { ogg: string; aac: string } {
  const base = `assets/audio/${sound.category}/${sound.name}`;
  return { ogg: `${base}.ogg`, aac: `${base}.aac.m4a` };
}

/** Encoder bitrates, kbit/s. */
export function bitrates(sound: Sound): { opus: number; aac: number } {
  return sound.channels === 1 ? { opus: 48, aac: 64 } : { opus: 80, aac: 112 };
}
