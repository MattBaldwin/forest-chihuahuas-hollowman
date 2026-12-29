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
  // From here the colour leaves the sky: burnt orange, dull red low down, slate blue. No violet.
  // prettier-ignore
  { at: 0.45, day: 0.5741, up: 0.2994, sun: '#fa9752', sunPower: 4.1706, sky: '#9a97a1', bounce: '#645947', skyPower: 2.4853, hazeNear: '#38404d', hazeFar: '#b68069', glow: '#fa8853', glowPower: 0.8706, zenith: '#2c5188', horizon: '#e6966b', cloudLit: '#f39976', cloudShade: '#59587d', mist: '#d6b096', mistPower: 0.2265 },
  // prettier-ignore
  { at: 0.5, day: 0.515, up: 0.29, sun: '#f58e4c', sunPower: 3.9, sky: '#94959a', bounce: '#5c5044', skyPower: 2.53, hazeNear: '#30393f', hazeFar: '#a4745a', glow: '#ee7844', glowPower: 0.75, zenith: '#2a5362', horizon: '#cc7a48', cloudLit: '#cc845c', cloudShade: '#4c565e', mist: '#bca28e', mistPower: 0.28 },
  // prettier-ignore
  { at: 0.56, day: 0.44, up: 0.28, sun: '#ec8448', sunPower: 3.5, sky: '#8e9298', bounce: '#544a42', skyPower: 2.6, hazeNear: '#28333a', hazeFar: '#82644e', glow: '#d4622f', glowPower: 0.6, zenith: '#234957', horizon: '#a8643a', cloudLit: '#94634a', cloudShade: '#3c484e', mist: '#a09288', mistPower: 0.36 },
  // The blue comes down from above while a band of red still glows low in the sky, and the last of
  // the sun keeps its direction: grey all over, it was the one dull minute of the evening.
  // prettier-ignore
  { at: 0.67, day: 0.3, up: 0.27, sun: '#d47a4a', sunPower: 2.75, sky: '#6e88a8', bounce: '#3c4448', skyPower: 3.45, hazeNear: '#182a38', hazeFar: '#5c5f5e', glow: '#c04e22', glowPower: 0.55, zenith: '#183f4e', horizon: '#a06030', cloudLit: '#7a4c3a', cloudShade: '#243a4c', mist: '#87949a', mistPower: 0.45 },
  // prettier-ignore
  { at: 0.72, day: 0.225, up: 0.263, sun: '#c07050', sunPower: 1.9, sky: '#6886aa', bounce: '#344650', skyPower: 4, hazeNear: '#122432', hazeFar: '#465a62', glow: '#b0441e', glowPower: 0.42, zenith: '#12384a', horizon: '#7a5636', cloudLit: '#664e46', cloudShade: '#1e3446', mist: '#8298a0', mistPower: 0.46 },
  // The sun is gone, and the moon is not up: nothing throws a shadow while the light changes place.
  // prettier-ignore
  { at: 0.76, day: 0.178, up: 0.26, sun: '#a08478', sunPower: 0, sky: '#6484a6', bounce: '#304650', skyPower: 5, hazeNear: '#0f1f2b', hazeFar: '#3c5665', glowPower: 0, zenith: '#11293f', horizon: '#525850', cloudLit: '#40505c', cloudShade: '#1b3042', mist: '#7f9ca8', mistPower: 0.465 },
  // prettier-ignore
  { at: 0.772, day: 0.165, moon: 0, sunPower: 0, sky: '#6282a6', skyPower: 4.58, hazeNear: '#0e1d29', hazeFar: '#3a5666', glowPower: 0, zenith: '#10283c', horizon: '#48555c', cloudLit: '#394e5f', cloudShade: '#1a2e3e', mist: '#7f9ea9', mistPower: 0.47 },
  // The moon takes over at once, and evenly: its shadows are there well before the night is.
  // prettier-ignore
  { at: 0.88, day: 0.06, moon: 0.7, sunPower: 1.95, skyPower: 2.1, hazeNear: '#0a1a25', hazeFar: '#2f5063', glowPower: 0.06, zenith: '#0a1a2d', horizon: '#33586a', cloudLit: '#2b4b60', cloudShade: '#102234' },
];

/** Dawns to choose from: the owner has not named one, and the pale gold one is the working choice. */
export const DAWNS = {
  gold: [
    // prettier-ignore
    { at: 0.15, day: 0.14, moon: 0, sunPower: 0, sky: '#7290bc', skyPower: 4.45, hazeNear: '#11283a', hazeFar: '#5e8096', glowPower: 0, zenith: '#183c70', horizon: '#94949e', cloudLit: '#7c8098', cloudShade: '#2a4464' },
    // prettier-ignore
    { at: 0.27, day: 0.26, up: 0.2, sun: '#ff9a60', sunPower: 0, sky: '#86a0c4', skyPower: 3.76, hazeNear: '#203a4a', hazeFar: '#8c94a0', glow: '#ffb080', glowPower: 0, zenith: '#285690', horizon: '#d0ac9c', cloudLit: '#b8989c', cloudShade: '#465c7a' },
    // prettier-ignore
    { at: 0.62, day: 0.55, up: 0.3, sun: '#ffa862', sunPower: 2.9, sky: '#a4aebc', skyPower: 2.5, hazeNear: '#48606a', hazeFar: '#d0aa88', glow: '#ffc07c', glowPower: 0.9, zenith: '#3a72ac', horizon: '#f0c498', cloudLit: '#ffd0a4', cloudShade: '#7c8298', mist: '#f0d4b0', mistPower: 0.35 },
    // prettier-ignore
    { at: 0.84, day: 0.85, up: 0.37, sun: '#ffc078', sunPower: 4.4, skyPower: 2.05, glowPower: 0.7, horizon: '#dcd0b4', mistPower: 0.2 },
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
