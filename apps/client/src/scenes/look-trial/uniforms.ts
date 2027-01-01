import { Color, type Texture, Vector3, Vector4 } from 'three';
import { MOON_DIRECTION } from '../../engine/look/night-sky';
import { DARK_PLACES } from './layout';
import { GLANCES } from './glances';
import { OPENINGS } from './openings';

/** The trial's colour script (#315): one value per knob for day and for night, sRGB colours. */
interface Script {
  sun: string;
  sunPower: number;
  sky: string;
  bounce: string;
  skyPower: number;
  /** Air: nearby haze, far haze, metres for it to build, most it covers, glow towards the light. */
  hazeNear: string;
  hazeFar: string;
  hazeDistance: number;
  hazeMax: number;
  glow: string;
  glowPower: number;
  /** What the dark places sink into. */
  dark: string;
  zenith: string;
  horizon: string;
  cloudLit: string;
  cloudShade: string;
  mist: string;
  mistPower: number;
}

export const SCRIPT: Readonly<Record<'day' | 'night', Script>> = {
  day: {
    sun: '#ffd08a',
    sunPower: 5.2,
    sky: '#a9d0c6',
    bounce: '#8a9a5c',
    skyPower: 2.25,
    hazeNear: '#46767c',
    hazeFar: '#a9b8a6',
    hazeDistance: 125,
    hazeMax: 0.82,
    glow: '#ffdc9a',
    glowPower: 0.55,
    dark: '#08241f',
    zenith: '#3a7fb4',
    horizon: '#cfd8c4',
    cloudLit: '#e9ddc2',
    cloudShade: '#8a9ea2',
    mist: '#dfe7c8',
    mistPower: 0.1,
  },
  night: {
    sun: '#8fc0ff',
    sunPower: 3.1,
    sky: '#5486b8',
    bounce: '#2b4c52',
    skyPower: 1.25,
    hazeNear: '#071722',
    hazeFar: '#38728a',
    hazeDistance: 72,
    hazeMax: 0.68,
    glow: '#9fd0ff',
    glowPower: 0.12,
    dark: '#020a10',
    zenith: '#071a33',
    horizon: '#4d8a9c',
    cloudLit: '#3d6f8e',
    cloudShade: '#123048',
    mist: '#86b4bf',
    mistPower: 0.6,
  },
};

/** Shared by every material in the trial: one update retunes the scene. */
export const T = {
  ltTime: { value: 0 },
  ltDay: { value: 1 },
  ltSunDir: { value: MOON_DIRECTION.clone() },
  ltHazeNear: { value: new Color() },
  ltHazeFar: { value: new Color() },
  /** Distance (m), most, glow power, mist power. */
  ltAir: { value: new Vector4(90, 0.8, 0.5, 0) },
  ltGlow: { value: new Color() },
  ltDark: { value: new Color() },
  ltMist: { value: new Color() },
  ltPlaces: { value: DARK_PLACES.map((p) => new Vector4(...p)) },
  /** What is going: x, z and how much is left (`Openings`). */
  /** How far from the camera shadows show (m). */
  ltShade: { value: 1e6 },
  /** The player's chest while the camera follows them, or far below the camera (`BOUGH`). */
  ltWho: { value: new Vector3(0, -1e6, 0) },
  /** Where the camera and that chest were in the last moments, newest first (`Glances`). */
  ltGazes: { value: Array.from({ length: GLANCES }, () => new Vector3()) },
  ltWhos: { value: Array.from({ length: GLANCES }, () => new Vector3(0, -1e6, 0)) },
  ltOpen: { value: Array.from({ length: OPENINGS }, () => new Vector3(1e6, 1e6, 1)) },
  /** The same for what throws a shadow: a tree one looks through still does. */
  ltShadeless: { value: Array.from({ length: OPENINGS }, () => new Vector3(1e6, 1e6, 1)) },
  /** The watchers' eyes, at night only. */
  ltEyes: { value: new Color(0, 0, 0) },
  /** Which lanterns light what (`lampMap`): none yet. */
  ltLampMap: { value: null as Texture | null },
  ltLampArea: { value: new Vector4(0, 0, 0, 0) },
  ltZenith: { value: new Color() },
  ltHorizon: { value: new Color() },
  ltCloudLit: { value: new Color() },
  ltCloudShade: { value: new Color() },
};

/** Where the light comes from: a low, late sun by day, the game's own moon at night. */
const SUN_DIRECTION = new Vector3(-0.5, 0.43, -0.72).normalize();

const a = new Color();
const b = new Color();
const mix = (out: Color, day: string, night: string, d: number) =>
  out.copy(b.set(night)).lerp(a.set(day), d);

/** Blend the script for daylight `d` (0 night .. 1 day) into the shared uniforms. */
export function setScript(d: number): void {
  const { day, night } = SCRIPT;
  const n = (k: 'hazeDistance' | 'hazeMax' | 'glowPower' | 'mistPower') =>
    night[k] + (day[k] - night[k]) * d;
  T.ltDay.value = d;
  T.ltSunDir.value.copy(MOON_DIRECTION).lerp(SUN_DIRECTION, d).normalize();
  mix(T.ltHazeNear.value, day.hazeNear, night.hazeNear, d);
  mix(T.ltHazeFar.value, day.hazeFar, night.hazeFar, d);
  mix(T.ltGlow.value, day.glow, night.glow, d);
  mix(T.ltDark.value, day.dark, night.dark, d);
  mix(T.ltMist.value, day.mist, night.mist, d);
  mix(T.ltZenith.value, day.zenith, night.zenith, d);
  mix(T.ltHorizon.value, day.horizon, night.horizon, d);
  mix(T.ltCloudLit.value, day.cloudLit, night.cloudLit, d);
  mix(T.ltCloudShade.value, day.cloudShade, night.cloudShade, d);
  T.ltAir.value.set(n('hazeDistance'), n('hazeMax'), n('glowPower'), n('mistPower'));
}
