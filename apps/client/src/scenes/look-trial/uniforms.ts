import { Color, type Texture, Vector3, Vector4 } from 'three';
import { MOON_DIRECTION } from '../../engine/look/night-sky';
import { DARK_PLACES } from './layout';
import { type Moment, moment } from './moment';
import { plain } from './twilight';
import { GLANCES } from './glances';
import { OPENINGS } from './openings';

/** Shared by every material in the trial: one update retunes the scene. */
export const T = {
  ltTime: { value: 0 },
  ltDay: { value: 1 },
  /** How much of the moon shows. */
  ltMoon: { value: 0 },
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
  /** The heart of the camp's fire (world). */
  ltHearth: { value: new Vector3(0, -1e6, 0) },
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

/** Puts a moment's light into the uniforms every material shares. */
export function setMoment(m: Moment): void {
  T.ltDay.value = m.day;
  T.ltMoon.value = m.moon;
  T.ltSunDir.value.copy(m.from);
  T.ltHazeNear.value.copy(m.hazeNear);
  T.ltHazeFar.value.copy(m.hazeFar);
  T.ltGlow.value.copy(m.glow);
  T.ltDark.value.copy(m.dark);
  T.ltMist.value.copy(m.mist);
  T.ltZenith.value.copy(m.zenith);
  T.ltHorizon.value.copy(m.horizon);
  T.ltCloudLit.value.copy(m.cloudLit);
  T.ltCloudShade.value.copy(m.cloudShade);
  T.ltAir.value.set(m.hazeDistance, m.hazeMax, m.glowPower, m.mistPower);
}

const own = moment({ at: 0, day: 1 });
/** The light by the share of day alone (1 day .. 0 night), for what stands outside the trial. */
export function setScript(daylight: number): void {
  setMoment(plain(daylight, own));
}
