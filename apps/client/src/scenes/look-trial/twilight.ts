import type { Phase } from '@fch/protocol';
import { SUN_DIRECTION } from './script';
import { blend, copyMoment, type Moment, moment, type Stop } from './moment';

/*
 * Dusk and dawn as they pass (#344): the light at any moment is worked out from how much of the
 * phase is over by the simulation's clock, so everyone in a game sees the same sky, whenever they
 * joined. The owner chose this dusk from three (golden hour, 2026-12-27).
 */

export type Course = 'DUSK' | 'DAWN';

/** The day's own sun, and the moon: where every course begins and ends. */
const DAY: Stop = { at: 0, day: 1, up: SUN_DIRECTION.y };
const NIGHT: Stop = { at: 0, day: 0, moon: 1 };

/** A low golden sun through the trunks, then burnt orange and dull red, then slate blue. */
const GOLDEN_DUSK: readonly Stop[] = [
  // prettier-ignore
  { at: 0.2, day: 0.86, up: 0.38, sun: '#ffb25c', sunPower: 5, sky: '#b9b6a4', bounce: '#8a7a4c', skyPower: 1.95, hazeNear: '#5c6a58', hazeFar: '#d8ad7c', glow: '#ffb565', glowPower: 0.85, zenith: '#4778ab', horizon: '#f0c890', cloudLit: '#ffd6a4', cloudShade: '#98899a' },
  // prettier-ignore
  { at: 0.42, day: 0.62, up: 0.31, sun: '#ff9a50', sunPower: 4.4, sky: '#a09a9e', bounce: '#6a5c44', skyPower: 2.3, hazeNear: '#3c4450', hazeFar: '#c0835f', glow: '#ff8c48', glowPower: 0.95, dark: '#071a1e', zenith: '#2f558c', horizon: '#ee9a62', cloudLit: '#ff9f70', cloudShade: '#5f5c80', mist: '#e0b48e', mistPower: 0.2 },
  // From here the colour leaves the sky: burnt orange, dull red low down, slate blue. No mauve.
  // prettier-ignore
  { at: 0.45, day: 0.5741, up: 0.2994, sun: '#fa9752', sunPower: 4.1706, sky: '#9a97a1', bounce: '#645947', skyPower: 2.4853, hazeNear: '#38404d', hazeFar: '#b68069', glow: '#fa8853', glowPower: 0.8706, zenith: '#2c5188', horizon: '#e6966b', cloudLit: '#f39976', cloudShade: '#59587d', mist: '#d6b096', mistPower: 0.2265 },
  // prettier-ignore
  { at: 0.5, day: 0.515, up: 0.29, sun: '#f7a070', sunPower: 4.9, sky: '#7e98b8', bounce: '#48505a', skyPower: 1.82, hazeNear: '#30393f', hazeFar: '#a4745a', glow: '#ee7844', glowPower: 0.95, zenith: '#2a5362', horizon: '#cc7a48', cloudLit: '#cc845c', cloudShade: '#4c565e', mist: '#bca28e', mistPower: 0.28 },
  // prettier-ignore
  { at: 0.585, day: 0.44, up: 0.28, sun: '#efa078', sunPower: 4.8, sky: '#6c8cbc', bounce: '#3c4a56', skyPower: 2.12, hazeNear: '#28333a', hazeFar: '#82644e', glow: '#d4622f', glowPower: 0.88, zenith: '#234957', horizon: '#a8643a', cloudLit: '#94634a', cloudShade: '#3c484e', mist: '#a09288', mistPower: 0.36 },
  // The blue comes down from above and through a slate with a little violet in it, for half a minute,
  // while a band of red still glows low in the sky. The last of the sun keeps its direction and its
  // warmth to the end, and the air behind things turns cool first: dark shapes stand out against it.
  // prettier-ignore
  { at: 0.67, day: 0.37, up: 0.275, sun: '#e4a084', sunPower: 4.3, sky: '#6286be', bounce: '#36485a', skyPower: 2.5, hazeNear: '#203040', hazeFar: '#656975', glow: '#ca5828', glowPower: 0.8, zenith: '#1c4953', horizon: '#a46239', cloudLit: '#865b4c', cloudShade: '#304052', mist: '#9494a0', mistPower: 0.41 },
  // prettier-ignore
  { at: 0.735, day: 0.285, up: 0.269, sun: '#d89c84', sunPower: 3.4, sky: '#6a88b4', bounce: '#364854', skyPower: 2.9, hazeNear: '#162838', hazeFar: '#5a657c', glow: '#c04e24', glowPower: 0.68, zenith: '#184151', horizon: '#8e6048', cloudLit: '#6c5a58', cloudShade: '#23374a', mist: '#8798a4', mistPower: 0.445 },
  // prettier-ignore
  { at: 0.8, day: 0.2, up: 0.263, sun: '#c89a80', sunPower: 2.1, sky: '#6484b2', bounce: '#304654', skyPower: 3.75, hazeNear: '#112330', hazeFar: '#4a6076', glow: '#b0441e', glowPower: 0.42, zenith: '#123146', horizon: '#76634f', cloudLit: '#4c5760', cloudShade: '#1d3246', mist: '#8099a6', mistPower: 0.46 },
  // The sun is gone, and the moon is not up: nothing throws a shadow while the light changes place.
  // prettier-ignore
  { at: 0.87, day: 0.158, up: 0.26, sun: '#b89a88', sunPower: 0, sky: '#6484a6', bounce: '#304650', skyPower: 5.02, hazeNear: '#0e1d29', hazeFar: '#3a5464', glowPower: 0, zenith: '#10273c', horizon: '#5a5a56', cloudLit: '#3a4c5c', cloudShade: '#1a2e3f', mist: '#7f9ca8', mistPower: 0.468 },
  // prettier-ignore
  { at: 0.882, day: 0.147, moon: 0, sunPower: 0, sky: '#6282a6', skyPower: 4.6, hazeNear: '#0d1c28', hazeFar: '#385465', glowPower: 0, zenith: '#0f263a', horizon: '#4b565a', cloudLit: '#364c5e', cloudShade: '#192c3c', mist: '#7f9ea9', mistPower: 0.475 },
  // The moon takes over at once, and evenly: its shadows are there well before the night is.
  // prettier-ignore
  { at: 0.94, day: 0.06, moon: 0.7, sunPower: 1.95, skyPower: 2.1, hazeNear: '#0a1a25', hazeFar: '#2f5063', glowPower: 0.06, zenith: '#0a1a2d', horizon: '#33586a', cloudLit: '#2b4b60', cloudShade: '#102234' },
];

/** Dawns to choose from: the owner has not named one, and the pale gold one is the working choice. */
export const DAWNS = {
  gold: [
    // prettier-ignore
    { at: 0.15, day: 0.14, moon: 0, sunPower: 0, sky: '#7290bc', skyPower: 4.45, hazeNear: '#11283a', hazeFar: '#5e8096', glowPower: 0, zenith: '#183c70', horizon: '#94949e', cloudLit: '#7c8098', cloudShade: '#2a4464' },
    // prettier-ignore
    { at: 0.25, day: 0.24, up: 0.2, sun: '#ff9a60', sunPower: 0, sky: '#7e9ccc', skyPower: 4.5, hazeNear: '#203c4a', hazeFar: '#969aa3', glow: '#ffb080', glowPower: 0, zenith: '#214a80', horizon: '#bfa59d', cloudLit: '#a49294', cloudShade: '#38506e' },
    // The first sun is on things while the air behind them is still cool and pale.
    // prettier-ignore
    { at: 0.42, day: 0.38, up: 0.25, sun: '#ff9c58', sunPower: 2.1, sky: '#90a6c8', skyPower: 3.25, hazeNear: '#304c5c', hazeFar: '#b4b4ba', glow: '#ffb478', glowPower: 0.85, zenith: '#3064a0', horizon: '#e2b89c', cloudLit: '#dcb8a0', cloudShade: '#5e7088' },
    // prettier-ignore
    { at: 0.63, day: 0.6, up: 0.3, sun: '#ffa862', sunPower: 4.4, sky: '#a4aebc', skyPower: 2.15, hazeNear: '#48606a', hazeFar: '#d0aa88', glow: '#ffc07c', glowPower: 1.05, zenith: '#3a72ac', horizon: '#f0c498', cloudLit: '#ffd0a4', cloudShade: '#7c8298', mist: '#f0d4b0', mistPower: 0.35 },
    // prettier-ignore
    { at: 0.84, day: 0.85, up: 0.37, sun: '#ffc078', sunPower: 4.7, skyPower: 2.15, glowPower: 0.7, horizon: '#dcd0b4', mistPower: 0.2 },
  ],
  rose: [
    // prettier-ignore
    { at: 0.18, day: 0.1, moon: 0, sunPower: 0, sky: '#6c88ba', skyPower: 5, hazeNear: '#0e1c2c', hazeFar: '#565c78', glowPower: 0, zenith: '#142c58', horizon: '#80586c', cloudLit: '#70546c', cloudShade: '#243456' },
    // prettier-ignore
    { at: 0.32, day: 0.18, up: 0.19, sun: '#ff7050', sunPower: 0, sky: '#728cbc', skyPower: 4.58, hazeNear: '#182434', hazeFar: '#786074', glow: '#ff7a60', glowPower: 0, zenith: '#1f3a6a', horizon: '#b4646e', cloudLit: '#a0666e', cloudShade: '#363f62' },
    // prettier-ignore
    { at: 0.55, day: 0.45, up: 0.27, sun: '#ff8458', sunPower: 3.2, sky: '#8c90a8', skyPower: 2.5, hazeNear: '#384250', hazeFar: '#cc8878', glow: '#ff9670', glowPower: 1, zenith: '#3a5c98', horizon: '#f49c84', cloudLit: '#ffac90', cloudShade: '#6c6484', mist: '#e8b8a4', mistPower: 0.35 },
    // prettier-ignore
    { at: 0.82, day: 0.82, up: 0.36, sun: '#ffb478', sunPower: 4.6, skyPower: 1.95, glowPower: 0.75, horizon: '#e4ccb0', mistPower: 0.2 },
  ],
} as const satisfies Record<string, readonly Stop[]>;
export type Dawn = keyof typeof DAWNS;

/** Fades in as the day goes: nothing of it at `none` daylight, all of it at `all`. */
export const dims = (daylight: number, none: number, all: number): number =>
  Math.min(1, Math.max(0, (none - daylight) / (none - all)));

/** How long a cut in the day takes to pass (s), such as resting until morning. */
export const CUT_SECONDS = 6;

/** Daylight this close is the same light: the last frame of a phase is a little short of its end. */
const SAME = 0.02;

interface Key {
  at: number;
  light: Moment;
}
const keys = (from: Stop, stops: readonly Stop[], to: Stop): Key[] =>
  [{ ...from, at: 0 }, ...stops, { ...to, at: 1 }].map((s) => ({ at: s.at, light: moment(s) }));

/** The light of every phase, from the simulation's clock. */
export class Twilight {
  private readonly courses: Record<Course, Key[]>;
  private readonly day = moment(DAY);
  private readonly night = moment(NIGHT);
  private readonly now = moment(DAY);
  private readonly before = moment(DAY);
  private phase: Phase | null = null;
  /** Time was skipped on the way into this phase. */
  private cut = false;

  constructor(dawn: Dawn = 'gold') {
    this.courses = {
      DUSK: keys(DAY, GOLDEN_DUSK, NIGHT),
      DAWN: keys(NIGHT, DAWNS[dawn], DAY),
    };
  }

  /**
   * The light `share` (0..1) of the way through `phase`, `seconds` after it began. One phase ends
   * as the next begins, so going from one to the next shows nothing; where time was skipped, the
   * light that was there gives way to the new. Whoever just joined has the right light at once.
   */
  at(phase: Phase, share: number, seconds: number): Moment {
    if (phase !== this.phase) {
      copyMoment(this.now, this.before);
      const joined = this.phase === null;
      this.phase = phase;
      this.through(phase, 0, this.now);
      this.cut = !joined && Math.abs(this.now.day - this.before.day) > SAME;
    }
    this.through(phase, share, this.now);
    const passed = seconds / CUT_SECONDS;
    if (this.cut && passed < 1) blend(this.before, this.now, Math.max(0, passed), this.now);
    return this.now;
  }

  private through(phase: Phase, share: number, out: Moment): void {
    if (phase === 'DAY' || phase === 'NIGHT') {
      copyMoment(phase === 'DAY' ? this.day : this.night, out);
      return;
    }
    const course = this.courses[phase];
    let i = 0;
    while (i < course.length - 2 && course[i + 1]!.at <= share) i++;
    const [a, b] = [course[i]!, course[i + 1]!];
    blend(a.light, b.light, Math.min(1, Math.max(0, (share - a.at) / (b.at - a.at))), out);
  }
}

/** The light between night (0) and day (1) without a dusk or dawn of its own. */
export function plain(daylight: number, out: Moment): Moment {
  return blend(NIGHT_ITSELF, DAY_ITSELF, daylight, out);
}
const NIGHT_ITSELF = moment(NIGHT);
const DAY_ITSELF = moment(DAY);
