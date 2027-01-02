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
  toyRattle: fs(
    '42939',
    'AGFX',
    '50975',
    'Rattle Toy infant stuffet animal_2.L.wav',
    'bb860859aae88fb97ac2d130f311077cb6dda6056086d4226d00b580a51bde81',
    "An infant's toy rattle shaken, close",
  ),
  woodenSnakeToy: fs(
    '238898',
    'Olichite',
    '4024435',
    'FX_WOODEN_SNAKE_TOY_SHAKING.wav',
    'd9c4fbb2a99cbc09b05dc8f65e98079f3aff1f403c8d9372d78ba558ccc63b42',
    'A jointed wooden snake toy shaken: dry wooden clatter',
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
  punch: fs(
    '411693',
    'deoking',
    '5218537',
    'punch2.wav',
    '7719b54ff8c198bf5b04ce1accfe9fdde491f8295d46ad05a2776f95a8662057',
    'A punch landing, dry and close',
  ),
  staffWhoosh: fs(
    '422513',
    'Nightflame',
    '3302499',
    'Swinging staff whoosh (strong) 04.wav',
    '877198908523d1afff4d871b4f8721a28d0b928c39901666e1a254152fac4eaa',
    'A staff swung hard through the air',
  ),
  stickWhoosh: fs(
    '352719',
    'Dalesome',
    '6513636',
    'Woosh (stick swung in the air)',
    '5dc0966b3f689fde08955ab18a3b8dc636cc3db96d105e90b427af54184c3016',
    'A stick swung through the air',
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
  windNovember: fs(
    '208008',
    'kvgarlic',
    '1050391',
    'WindSwellMildNovemberCricket2013.wav',
    '629009d800ec8844fccaf91883e9a94f86cd9772c6464ca1cee3696b6366325b',
    'Wind ebbing and flowing near woods in late November, with a lone late-season cricket (Illinois)',
  ),
  cricketNovember: fs(
    '134772',
    'kvgarlic',
    '1050391',
    'CricketFallEveningNov2011.wav',
    'c65e5e1fde572b8ea336c08ba2dcc51e8485e29796dedd9354e001316b84885e',
    'A lone cricket on a mid-November evening (Rode NTG-2 in a parabolic reflector, Zoom H4N)',
  ),
  autumnWoods: fs(
    '829470',
    'kvgarlic',
    '1050391',
    'Quiet Autumn woods soundscape October 2025 Oakwood',
    'f682d69ba621e157ed28cf05fd25bf9498a84bfb58fbc2a8ebfb1033c0449784',
    'A quiet autumn woodland in October, Oakwood Bottoms, Illinois (Sony PCM-D100, X/Y)',
  ),
  pineGusts: fs(
    '109485',
    'BudJillett',
    '1213320',
    'Wind-Gusts-late-autumn.wav',
    'e59c680407030b7209dc14d480040afa2376d1fe57655de7f9217bd26e7aae2d',
    'Late-autumn wind gusts in a New England pine forest',
  ),
  leavesFalling: fs(
    '405140',
    'Mjeno',
    '3958938',
    'Autumn leaves falling on forest floor, moderate wind (loopable)',
    'c485bd53f1bcca345ce54c65ec725acab13fd79f185312b59061df7864a365b7',
    'Autumn leaves falling on a forest floor in moderate wind, October, Germany (Zoom H2n)',
  ),
  beechLeaves: fs(
    '793516',
    'MirandaER',
    '16013166',
    'Dry beech leaves',
    'c9bb10c00cd7388924b3b6847234084cbc5d5691263cb529f9d5a97cc57898b9',
    'Dry leaves of a beech tree rustling in a strong wind',
  ),
  beechStream: fs(
    '477554',
    'fionablau',
    '4046112',
    'Stream in a Beech Forest.wav',
    '88f3169a2e6c9a1384da66fce258ea7e3ef11fb475019d8d0510c68ee7d2cafa',
    'A small stream in a beech forest, Jasmund National Park, Germany',
  ),
  crows: fs(
    '719361',
    'larsn.wav',
    '12237319',
    'crow-ambience',
    '04c08a09b54eee8e2b1a58b6d9a294e43baf7219b77cda6e98ccb45d36e6a77e',
    'A group of crows calling from a tree',
  ),
  lowWind: fs(
    '861757',
    'bassimat',
    '15636277',
    'Wind - Low Frequency, Warm and Strong',
    '0599670f4492c5a774a7ec6ab79ef882fb9657d15781daa9a69f3420ef4d8f04',
    'Field recording of strong wind with deep low-frequency tones (Zoom H1essential)',
  ),
  bassHarmonics: fs(
    '846668',
    'NikoletB',
    '1856262',
    'Cb harmonics tremolo',
    'e88c25b8ca34fb97ef12a87ecd30435da87a64b9072eb1246d4b393a72bea3c3',
    'Soft tremolo on double bass natural harmonics (recorded double bass)',
  ),
  guitar: fs(
    '536638',
    'Garuda1982',
    '2061858',
    'acoustic guitar melody fingerstyle picking',
    '35cbf8bc8a3fa6b46ca42b9d7eb96a79f2c1e54a85a922e8ef24b63017ec32b6',
    'Fingerstyle acoustic guitar (Sony PCM-D100 + Sennheiser ME62)',
  ),
  celloSection: fs(
    '372840',
    'sgossner',
    '2475994',
    'Cello Section - vibrato sustain - F#4 (susvib_G3_v3_1.wav)',
    '8c0bb9bde33d697bd9624be906a7b58295fe468e40a9eb3067d88bcc049b2840',
    'A recorded cello section sustaining one note (Versilian Studios Chamber Orchestra 2 CE)',
  ),
  contrabassTremolo: fs(
    '373169',
    'sgossner',
    '2475994',
    'Solo Contrabass - tremolo - F#1 (BKCtbss_Trem_G0_v2_rr1.wav)',
    '055cbc8d4c872606acc228b86a5fd1f63f962f1cc10959c1e2026b9838049e3e',
    'A recorded solo double bass playing tremolo (Versilian Studios Chamber Orchestra 2 CE)',
  ),
  timpaniHit: fs(
    '373936',
    'sgossner',
    '2475994',
    'Timpani - F3 (Timpani5_Hit_v4_rr2_Sum.wav)',
    '06edc84a252538469218d845abd34c8d8e3f7ab3247dadc864e30fa8e45fa5fa',
    'A recorded timpani hit (Versilian Studios Chamber Orchestra 2 CE)',
  ),
  timpaniRoll: fs(
    '373946',
    'sgossner',
    '2475994',
    'Timpani - rolls - E3 (Timpani4_Roll_v5_rr1_Sum.wav)',
    'b768f4e0b08dc7f2d1ec3cd8e2efeb4dc429383fb8dfaee9c22fd412ad567968',
    'A recorded timpani roll (Versilian Studios Chamber Orchestra 2 CE)',
  ),
  bassDrum: fs(
    '375287',
    'sgossner',
    '2475994',
    'Bass drum (bdrum_special_sidehit.wav)',
    '4287f19866a5cb5910afb332dad1057d160295fb3b63e74bba00221d5afe9e80',
    'A recorded orchestral bass drum hit (Versilian Studios Chamber Orchestra 2 CE)',
  ),
  // Blows (#487, blows.ts).
  stickOnBall: fs(
    '569541',
    'bmacphail',
    '12816528',
    'Wooden Stick Whacks Medicine Ball.wav',
    '424986060d370a1e2fcea1e49fcc07ba116b29cd25d0e03a59a148299b590d4d',
    'A wooden stick striking a heavy medicine ball',
  ),
  trunkOnGround: fs(
    '550918',
    'Profispiesser',
    '6667441',
    'FXSaSc Wood Tree Trunk Impact Ground Forest 5 Variants',
    'adab599b317cd3255d838a999793c6a8b58c56739f31fa5d24895d43b283daf8',
    'A piece of tree trunk dropped on the forest floor, five times',
  ),
  kickedTrunk: fs(
    '845997',
    'Dakenber',
    '18492521',
    'WOODHit_Kick-Tree-Trunk-Solid-Impact_Dakenber_H1e-32b',
    '423a5176a0c0a5624f942481d6675957027bfcdeb8c82dfe814597f7a0f7fc05',
    'A solid kick against a tree trunk',
  ),
  punchingBag: fs(
    '53985',
    'qubodup',
    '71257',
    'Punching Bag Sound Effects',
    'f98b901b9a050a30292afd68d2e08ca2d34b2a6d3f3e709a675cddf01272e7a4',
    'Fists on a punching bag',
  ),
  punches: fs(
    '753427',
    'Vrymaa',
    '13973196',
    'Hits & Fight - Punching',
    '610a0c7945b0527c86284ed0b95e751d77a7906bcfd7071bf9f2561f0d29e779',
    'Punches landing, dry',
  ),
  meatPounded: {
    ...fs(
      '871872',
      'H%C3%BClyeHangok',
      '19229683',
      'Someone is pounding a piece of meat',
      '00457a5f36d51e9370674a3ffb29cf47992cdafb9946e70cdfdf7629b6e988a6',
      'A piece of meat being pounded',
    ),
    author: 'HülyeHangok',
  },
  bodyOnDirt: fs(
    '504626',
    'leonelmail',
    '4437257',
    'BODY FALL - V HVY - DIRT',
    '336a44d95279173764073a9b2d4d7e12f4167cfb0c1ad5c58e316895e129c6bb',
    'A heavy body falling on dirt',
  ),
  bodyOnWood: fs(
    '235702',
    'speedygonzo',
    '3865966',
    'Bodyfall_wood surface.wav',
    '890c51a285c90090f261f7fc41635d72aaaefe2633c7239d39e18fc6803c5127',
    'A body falling on a wooden surface',
  ),
  // Screams (#492, screams.ts).
  horrorShrieks: fs(
    '320740',
    'AderuMoro',
    '1118942',
    'Horror shrieks woman',
    'b15ef1e000b2f2fdc97381ab4c12a659e83c12b1758cb7d9c40c72fe1e2a6fba',
    'A woman shrieking, twice',
  ),
  chokedBreath: fs(
    '520286',
    'hisoul',
    '1929421',
    'Zisa, Choke, Inhale, Wheeze, Strangle, High Pitched_4.wav',
    '1a411ac243d25a6e13a4589a197f0694b002862a9b9cd48b192ef75788c443ff',
    'A choked, high breath drawn in',
  ),
  womanScreaming: fs(
    '208893',
    'peridactyloptrix',
    '2737063',
    'Scream, female x2',
    '8c543a2020883c6cdca143fcf637290d550ecc0039d7d9f237857bec9a1b8cd1',
    'A woman screaming, twice',
  ),
  loudScream: fs(
    '406088',
    'Yin_Yang_Jake007',
    '7919598',
    'Loud Female Scream.wav',
    '38f35b7a47485fb13214706c3bd290bdea18c500914e10e502557d43e78d2154',
    'One loud scream of a woman',
  ),
  hystericalScream: fs(
    '502924',
    'tosha73',
    '10725617',
    'Hysterical female screams.wav',
    'c5eaece1f348668f3b11788e0d8a1f57d5caa4c3aadb677a3a4f68c160dfe35a',
    'A woman screaming hysterically, several times over',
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
  /**
   * Loaded on demand once the game is running (zone accents, music stems, #75), so it is not
   * part of the first-playable download; the rest are the core sounds.
   */
  streamed?: boolean;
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
  // Combat (#310): a wooden weapon landing on a body, low and dry, and one cutting the air.
  {
    name: 'blow-body',
    category: 'foley',
    description: 'A wooden club landing on a body: a dull, heavy thud with a knock of wood.',
    layers: [
      { source: 'punch', start: 0.0, end: 0.45, pitch: 0.72, filters: ['lowpass=f=2600'] },
      {
        source: 'branchSnap',
        start: 0.1,
        end: 0.3,
        pitch: 0.6,
        gainDb: -11,
        filters: ['highpass=f=180', 'lowpass=f=1800'],
        fadeOut: 0.12,
      },
    ],
    length: 0.6,
    channels: 1,
    peakDb: -2,
    streamed: true,
  },
  {
    name: 'weapon-whoosh-a',
    category: 'foley',
    description: 'A heavy stick cutting the air, quick.',
    layers: [{ source: 'staffWhoosh', start: 0.01, end: 0.3, filters: ['highpass=f=120'] }],
    length: 0.35,
    channels: 1,
    peakDb: -5,
    streamed: true,
  },
  {
    name: 'weapon-whoosh-b',
    category: 'foley',
    description: 'A heavy stick cutting the air, longer.',
    layers: [{ source: 'stickWhoosh', start: 0.07, end: 0.5, filters: ['highpass=f=120'] }],
    length: 0.45,
    channels: 1,
    peakDb: -5,
    streamed: true,
  },
  {
    name: 'rattle',
    category: 'creature',
    description:
      "Rattlers (#49): a twisted toy skittering in the dark, a baby's rattle slowed and shaken " +
      'over wooden joints clattering. Loop, on each Rattler.',
    layers: [
      { source: 'toyRattle', start: 0, end: 2.1, pitch: 0.78, filters: ['highpass=f=200'] },
      {
        source: 'toyRattle',
        start: 0.3,
        end: 2.1,
        at: 2.2,
        pitch: 0.66,
        gainDb: -3,
        filters: ['highpass=f=200'],
      },
      {
        source: 'woodenSnakeToy',
        start: 8,
        end: 13,
        gainDb: -4,
        filters: ['highpass=f=150', 'lowpass=f=6000'],
      },
    ],
    reverb: { seconds: 1.4, wet: 0.2, dry: 1, damp: 3500 },
    length: 5,
    loop: { crossfade: 0.6 },
    channels: 1,
    peakDb: -3,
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
  {
    name: 'autumn-night',
    category: 'ambience',
    description:
      'Late-autumn night bed (#75): wind through bare branches, dry leaves skittering, a lone ' +
      'late-season cricket far off and a distant owl. Loop.',
    layers: [
      { source: 'windNovember', start: 33, end: 68, filters: ['highpass=f=40', 'lowpass=f=6000'] },
      { source: 'leavesFalling', start: 0, end: 19.4, gainDb: -7, fadeOut: 1.5 },
      { source: 'leavesFalling', start: 0, end: 16, at: 18, gainDb: -7, pitch: 0.97, fadeIn: 1.5 },
      {
        // A gust through dry beech leaves: the skitter.
        source: 'beechLeaves',
        start: 15,
        end: 27,
        at: 9,
        gainDb: -12,
        filters: ['highpass=f=250'],
        fadeIn: 1.5,
        fadeOut: 2.5,
      },
      {
        // The last cricket of the year, distant and sparse: what the Hollowman silences (#137).
        source: 'cricketNovember',
        start: 2,
        end: 5.5,
        at: 4,
        gainDb: -24,
        filters: ['highpass=f=2500', 'lowpass=f=7000'],
        reverb: { seconds: 2, wet: 0.6, dry: 0.5, damp: 4000 },
        fadeIn: 0.4,
        fadeOut: 0.8,
      },
      {
        source: 'cricketNovember',
        start: 11,
        end: 13.5,
        at: 23,
        gainDb: -26,
        filters: ['highpass=f=2500', 'lowpass=f=7000'],
        reverb: { seconds: 2, wet: 0.6, dry: 0.5, damp: 4000 },
        fadeIn: 0.4,
        fadeOut: 0.8,
      },
      {
        source: 'owl',
        start: 4.6,
        end: 8.4,
        at: 14,
        gainDb: -15,
        filters: ['highpass=f=200', 'lowpass=f=1600'],
        reverb: { seconds: 3, wet: 0.8, dry: 0.35, damp: 1400 },
      },
    ],
    length: 32,
    loop: { crossfade: 3 },
    channels: 2,
    peakDb: -4,
  },
  {
    name: 'autumn-day',
    category: 'ambience',
    description:
      'Late-autumn day bed (#75): a quiet bare woodland, leaves falling and far crows. Loop.',
    layers: [
      { source: 'autumnWoods', start: 120, end: 155, filters: ['highpass=f=40'] },
      { source: 'leavesFalling', start: 0, end: 19.4, gainDb: -9, fadeOut: 1.5 },
      { source: 'leavesFalling', start: 0, end: 16, at: 18, gainDb: -9, pitch: 1.03, fadeIn: 1.5 },
      {
        source: 'crows',
        start: 3,
        end: 9,
        at: 12,
        gainDb: -22,
        filters: ['highpass=f=300', 'lowpass=f=2800'],
        reverb: { seconds: 2.5, wet: 0.7, dry: 0.4, damp: 2000 },
        fadeIn: 0.3,
        fadeOut: 1,
      },
    ],
    length: 32,
    loop: { crossfade: 3 },
    channels: 2,
    peakDb: -5,
  },
  {
    name: 'pines-wind',
    category: 'ambience',
    description: 'Whispering Pines accent (#75): late-autumn gusts hissing through pines. Loop.',
    layers: [{ source: 'pineGusts', start: 80, end: 113, filters: ['highpass=f=80'] }],
    length: 30,
    loop: { crossfade: 3 },
    channels: 2,
    peakDb: -5,
    streamed: true,
  },
  {
    name: 'creek',
    category: 'ambience',
    description: 'Drowned Hollow accent (#75): a cold forest stream, darkened. Loop.',
    layers: [
      { source: 'beechStream', start: 10, end: 43, filters: ['highpass=f=60', 'lowpass=f=6500'] },
    ],
    length: 30,
    loop: { crossfade: 3 },
    channels: 2,
    peakDb: -6,
    streamed: true,
  },
  {
    name: 'deep-wind',
    category: 'ambience',
    description: 'Hollowheart accent (#75): strong wind pitched down to a low, moaning roar. Loop.',
    layers: [
      {
        source: 'lowWind',
        start: 20,
        end: 46,
        pitch: 0.75,
        filters: ['highpass=f=25', 'lowpass=f=1100'],
      },
    ],
    reverb: { seconds: 3, wet: 0.35, dry: 0.85, damp: 900 },
    length: 30,
    loop: { crossfade: 4 },
    channels: 1,
    peakDb: -5,
    streamed: true,
  },
  {
    name: 'crows-distant',
    category: 'ambience',
    description: 'Crows calling far off in bare trees (#75). One-shot for positional use.',
    layers: [
      {
        source: 'crows',
        start: 3,
        end: 9,
        filters: ['highpass=f=300', 'lowpass=f=3000'],
        reverb: { seconds: 2.5, wet: 0.6, dry: 0.55, damp: 2200 },
        fadeIn: 0.05,
        fadeOut: 1,
      },
    ],
    length: 8.5,
    channels: 1,
    peakDb: -3,
    streamed: true,
  },
  {
    name: 'calm-cello',
    category: 'music',
    description:
      'Calm state (#75): a recorded cello section slowed to two low, distant swells. Loop.',
    layers: [
      {
        source: 'celloSection',
        start: 0,
        end: 9.8,
        pitch: 0.5,
        filters: ['lowpass=f=700', 'highpass=f=30'],
        fadeIn: 3,
        fadeOut: 4,
      },
      {
        source: 'celloSection',
        start: 0.5,
        end: 9.8,
        at: 14,
        pitch: 0.45,
        gainDb: -3,
        filters: ['lowpass=f=650', 'highpass=f=30'],
        fadeIn: 4,
        fadeOut: 5,
      },
    ],
    reverb: { seconds: 5, wet: 0.7, dry: 0.6, damp: 1000 },
    length: 30,
    loop: { crossfade: 6 },
    channels: 2,
    peakDb: -6,
    streamed: true,
  },
  {
    name: 'fireside-guitar',
    category: 'music',
    description:
      'Safe-at-fire state (#75): a soft fingerpicked acoustic guitar, warm and close. Loop.',
    layers: [{ source: 'guitar', start: 0, end: 32, filters: ['highpass=f=70', 'lowpass=f=6000'] }],
    reverb: { seconds: 1.5, wet: 0.25, dry: 0.9, damp: 3500 },
    length: 28,
    loop: { crossfade: 4 },
    channels: 2,
    peakDb: -5,
    streamed: true,
  },
  {
    name: 'tension-shimmer',
    category: 'music',
    description:
      'Tension state (#75), over the dread drone: double bass harmonics in tremolo, slowed. Loop.',
    layers: [
      {
        source: 'bassHarmonics',
        start: 0.5,
        end: 9.8,
        pitch: 0.7,
        filters: ['highpass=f=60', 'lowpass=f=3500'],
        fadeIn: 1.5,
        fadeOut: 2.5,
      },
      {
        source: 'bassHarmonics',
        start: 0.5,
        end: 9.8,
        at: 11,
        pitch: 0.66,
        gainDb: -2,
        filters: ['highpass=f=60', 'lowpass=f=3200'],
        fadeIn: 2,
        fadeOut: 3,
      },
    ],
    reverb: { seconds: 4, wet: 0.6, dry: 0.7, damp: 1800 },
    length: 24,
    loop: { crossfade: 4 },
    channels: 2,
    peakDb: -6,
    streamed: true,
  },
  {
    name: 'combat-pulse',
    category: 'music',
    description:
      'Combat state (#75): a heartbeat of low timpani and bass drum under a tremolo double ' +
      'bass, with a timpani roll swelling into the loop. Loop.',
    layers: [
      // Beats start just after the 0.5 s seam, so no hit is cut by the loop's crossfade.
      ...[0.7, 2.7, 4.7, 6.7, 8.7, 10.7, 12.7, 14.7].flatMap((t): Layer[] => [
        {
          source: 'timpaniHit',
          start: 0,
          end: 1.6,
          at: t,
          pitch: 0.7,
          filters: ['highpass=f=30'],
          fadeOut: 0.4,
        },
        {
          // The heartbeat's second, softer beat.
          source: 'timpaniHit',
          start: 0,
          end: 1.2,
          at: t + 0.42,
          pitch: 0.66,
          gainDb: -6,
          filters: ['highpass=f=30'],
          fadeOut: 0.4,
        },
      ]),
      ...[0.7, 4.7, 8.7, 12.7].map((t): Layer => ({
        source: 'bassDrum',
        start: 0,
        end: 0.85,
        at: t,
        gainDb: -5,
      })),
      ...[0, 6.5, 13].map((t): Layer => ({
        source: 'contrabassTremolo',
        start: 0.1,
        end: 5.8,
        at: t,
        pitch: 0.75,
        gainDb: -4,
        filters: ['highpass=f=30', 'lowpass=f=2500'],
        fadeIn: 0.8,
        fadeOut: 1.2,
      })),
      {
        source: 'timpaniRoll',
        start: 0,
        end: 12,
        at: 6,
        pitch: 0.85,
        gainDb: -10,
        filters: ['highpass=f=30'],
        fadeIn: 5,
        fadeOut: 2,
      },
    ],
    reverb: { seconds: 2.5, wet: 0.35, dry: 0.9, damp: 1500 },
    length: 16,
    loop: { crossfade: 0.5 },
    channels: 2,
    peakDb: -3,
    streamed: true,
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
export function outputFiles(sound: Pick<Sound, 'category' | 'name'>): { ogg: string; aac: string } {
  const base = `assets/audio/${sound.category}/${sound.name}`;
  return { ogg: `${base}.ogg`, aac: `${base}.aac.m4a` };
}

/** What encoding needs to know of a sound; `opus`: its own bitrate for Opus, kbit/s. */
export type Encoded = Pick<Sound, 'channels'> & { opus?: number };

/** Encoder bitrates, kbit/s. */
export function bitrates(sound: Encoded): { opus: number; aac: number } {
  const { opus, aac } = sound.channels === 1 ? { opus: 48, aac: 64 } : { opus: 80, aac: 112 };
  return { opus: sound.opus ?? opus, aac };
}
