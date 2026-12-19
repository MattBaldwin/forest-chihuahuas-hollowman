/**
 * The prototype demo video's timeline (#132): every shot, move, overlay, UI step and sound cue,
 * in video seconds. Edit this file and re-run `pnpm demo:video` to re-render the video.
 *
 * Pure data (no imports beyond track types), so the in-page demo director and the capture tool
 * (`tools/demo-video`) read the same file. World coordinates are the look-dev scene's: the fire
 * is at the origin and the trees start 13 m out. For the demo the Hollowman stands among the
 * first trunks (`TREELINE`), further out than in the look-dev shots. Yaw 0 looks toward -z; positive yaw turns left.
 */
import type { Track } from './tracks';

export const DEMO_FPS = 30;
export const DEMO_DURATION = 90;
export const DEMO_SIZE = { width: 1920, height: 1080 } as const;

/** Which part of the video is rendered by which page. */
export type DemoSegment =
  | { id: string; kind: 'lookdev'; start: number; end: number }
  | { id: string; kind: 'builder'; start: number; end: number }
  | { id: string; kind: 'lobby'; start: number; end: number };

export const SEGMENTS: readonly DemoSegment[] = [
  { id: 'title', kind: 'lookdev', start: 0, end: 8 },
  { id: 'approach', kind: 'lookdev', start: 8, end: 25 },
  { id: 'fireside', kind: 'lookdev', start: 25, end: 40 },
  { id: 'treeline', kind: 'lookdev', start: 40, end: 55 },
  { id: 'builder', kind: 'builder', start: 55, end: 70 },
  { id: 'lobby', kind: 'lobby', start: 70, end: 85 },
  { id: 'end', kind: 'lookdev', start: 85, end: 90 },
];

/** The 3D scene runs (and is drawn) only inside this window; cards sit on black outside it. */
export const SCENE_WINDOW = { start: 8, end: 53 } as const;

/** The 10-second vertical (1080×1920) cut of the Hollowman beat. */
export const VERTICAL_CUT = {
  start: 44,
  end: 54,
  width: 1080,
  height: 1920,
  /**
   * Portrait frames are narrow (about ±0.34 rad across), so from 48 s the aim turns this much
   * toward the Hollowman to keep him in frame; the beam's edge then catches him.
   */
  yawBias: { from: 47.5, to: 48.6, value: -0.2 },
} as const;

type V2 = [number, number];
type V3 = [number, number, number];

// Where the player stands by the fire, and where they stop at the edge of the light.
const FIRESIDE: V2 = [2.4, 2.2];
const AROUND_FIRE: V2 = [2.2, -1.2];
const EDGE: V2 = [-1.2, -5.6];
/** Beside a trunk, 8 m from `EDGE` with a clear line of sight (yaw 0.475 from there). */
const TREELINE: V2 = [-4.95, -12.88];
/** Stop-motion snaps along the line from the treeline to the player: 4.5 m, then 1.3 m away. */
const SNAP_MID: V2 = [-3.26, -9.6];
const SNAP_NEAR: V2 = [-1.79, -6.75];

/** Look-dev scene tracks (video seconds). */
export const SCENE = {
  /** true: a free camera on `cameraPosition`/`cameraTarget`; false: over-the-shoulder. */
  freeCamera: [
    { t: 8, v: true },
    { t: 25, v: false },
  ] as Track<boolean>,
  cameraPosition: [
    { t: 8, v: [-14.8, 1.9, 12] },
    { t: 25, v: [-1.7, 1.45, 4.9], ease: 'inOut' },
  ] as Track<V3>,
  cameraTarget: [
    { t: 8, v: [-0.8, 1.1, 0] },
    { t: 25, v: [0.4, 0.45, 0], ease: 'inOut' },
  ] as Track<V3>,
  /** Over-the-shoulder side: 1 right, -1 left. */
  side: [{ t: 0, v: 1 }] as Track<number>,
  /** Aim mode pulls the camera in close (used to frame the chihuahua). */
  aiming: [
    { t: 0, v: false },
    { t: 27, v: true },
    { t: 38.6, v: false },
  ] as Track<boolean>,

  player: [
    { t: 0, v: FIRESIDE },
    { t: 41.6, v: FIRESIDE },
    { t: 42.9, v: AROUND_FIRE, ease: 'linear' },
    { t: 45.4, v: EDGE, ease: 'linear' },
  ] as Track<V2>,
  yaw: [
    { t: 0, v: 0.9 },
    { t: 25, v: 0.92 },
    { t: 39.5, v: 0.98, ease: 'inOut' },
    { t: 41, v: 0.25 },
    { t: 43, v: 0.55 },
    // The beam sweeps the trees, then rests just left of him: he stays a silhouette beside
    // the cone, his eyes the only light on him.
    { t: 45.4, v: 0.2 },
    { t: 47, v: 1.05 },
    { t: 48.6, v: 0.82 },
    { t: 50.4, v: 0.82 },
    { t: 51.3, v: 0.77 },
    { t: 52.5, v: 0.77 },
  ] as Track<number>,
  pitch: [
    { t: 0, v: -0.26 },
    { t: 39.5, v: -0.22 },
    { t: 41, v: 0 },
    { t: 47, v: 0.05 },
    { t: 48.6, v: 0.07 },
    { t: 51.3, v: 0.1 },
    { t: 52.5, v: 0.1 },
    // The startle: the camera jerks up at the snap.
    { t: 52.62, v: 0.24 },
  ] as Track<number>,
  flashlight: [
    { t: 0, v: false },
    { t: 41, v: true },
  ] as Track<boolean>,

  /** 0: the chihuahua faces the fire; 1: it turns to the player to speak. */
  chihuahuaTurn: [
    { t: 0, v: 0 },
    { t: 29.3, v: 0 },
    { t: 29.7, v: 1 },
    { t: 36.5, v: 1 },
    { t: 37.2, v: 0 },
  ] as Track<number>,

  hollowmanVisible: [
    { t: 0, v: false },
    { t: 49, v: true },
  ] as Track<boolean>,
  /** He moves in stop-motion snaps (`hold` keys), never smoothly. */
  hollowmanPosition: [
    { t: 0, v: TREELINE },
    { t: 51.9, v: SNAP_MID, ease: 'hold' },
    { t: 52.5, v: SNAP_NEAR, ease: 'hold' },
  ] as Track<V2>,
  /** Eye brightness, 0–1 of the art direction's value. */
  hollowmanEyes: [
    { t: 0, v: 0 },
    { t: 49, v: 0 },
    { t: 50.2, v: 1 },
  ] as Track<number>,

  /** Chromatic aberration bursts (the jump-scare preview effect). */
  scares: [52.5] as readonly number[],
} as const;

/** DOM overlays drawn over the scene (and over black for the cards). */
export const OVERLAYS = {
  /** Opacity of a black layer over everything. */
  black: [
    { t: 0, v: 1 },
    { t: 8, v: 1 },
    { t: 9.5, v: 0 },
    { t: 53, v: 0 },
    { t: 53, v: 1, ease: 'hold' },
  ] as Track<number>,
  title: {
    start: 1.2,
    end: 7.4,
    fadeIn: 1.6,
    fadeOut: 1.2,
    title: 'Forest Chihuahuas: Hollowman',
    subtitle: 'Early prototype',
  },
  bubble: { start: 29.8, end: 35.8, fadeIn: 0.15, fadeOut: 0.4, text: 'STAY IN THE LIGHT.' },
  end: {
    start: 85,
    end: 90,
    fadeIn: 0.8,
    fadeOut: 0.6,
    lines: ['Survive the forest.', 'Earn the chihuahuas.', 'Defeat the Hollowman.'],
    note: 'Early prototype — not final art',
  },
} as const;

/** The character builder montage: presets from teen to elderly (real builder UI). */
export const BUILDER = {
  start: 55,
  end: 70,
  fadeIn: 0.5,
  fadeOut: 0.4,
  presets: [
    { at: 55, id: 'appearance-preset.junior-camper' },
    { at: 58, id: 'appearance-preset.backpacker' },
    { at: 61, id: 'appearance-preset.park-ranger' },
    { at: 64, id: 'appearance-preset.groundskeeper' },
    { at: 67, id: 'appearance-preset.retired-trapper' },
  ],
} as const;

export type LobbyActor = 'Ana' | 'Bo' | 'Cy';

/** One step of the lobby sequence, performed at `at` (video seconds) before that frame. */
export type LobbyStep =
  | { at: number; do: 'show'; actor: LobbyActor }
  | { at: number; do: 'copy-link'; actor: LobbyActor }
  | { at: number; do: 'open-link'; actor: LobbyActor }
  | { at: number; do: 'join'; actor: LobbyActor }
  | { at: number; do: 'ready'; actor: LobbyActor };

/** The lobby: Ana hosts, Bo joins by the share link, Cy by the code, and they ready up. */
export const LOBBY = {
  start: 70,
  end: 85,
  fadeIn: 0.4,
  fadeOut: 0.5,
  host: 'Ana' as LobbyActor,
  /** Caption that shows the link the host just copied (the copy button has no visible text). */
  linkCaption: { start: 71.6, end: 74.5, prefix: 'Share link' },
  steps: [
    { at: 70, do: 'show', actor: 'Ana' },
    { at: 71.5, do: 'copy-link', actor: 'Ana' },
    { at: 74.5, do: 'open-link', actor: 'Bo' },
    { at: 74.5, do: 'show', actor: 'Bo' },
    { at: 75.8, do: 'join', actor: 'Bo' },
    { at: 77, do: 'show', actor: 'Ana' },
    { at: 77, do: 'open-link', actor: 'Cy' },
    { at: 78.2, do: 'join', actor: 'Cy' },
    { at: 80, do: 'ready', actor: 'Bo' },
    { at: 81.4, do: 'ready', actor: 'Cy' },
    { at: 83, do: 'ready', actor: 'Ana' },
  ] as readonly LobbyStep[],
} as const;

/** The sounds the capture tool synthesizes (see tools/demo-video/src/sounds.ts). */
export type SoundId = 'drone' | 'ambience' | 'fire' | 'growl' | 'bark' | 'click' | 'stinger';

/**
 * The sound mix. `at` is where the sound starts in the video, `gainDb` its level, and
 * `duration` how long it plays (trimmed and faded out). The stinger's hit lands 0.5 s
 * after it starts (a short riser leads in).
 */
export interface SoundCue {
  sound: SoundId;
  at: number;
  duration: number;
  gainDb: number;
  fadeIn: number;
  fadeOut: number;
  note: string;
}

export const AUDIO: readonly SoundCue[] = [
  { sound: 'drone', at: 0, duration: 8.5, gainDb: -5, fadeIn: 1.5, fadeOut: 2, note: 'Title' },
  {
    sound: 'ambience',
    at: 7.5,
    duration: 45.5,
    gainDb: -3,
    fadeIn: 2.5,
    fadeOut: 0.05,
    note: 'Night forest: wind, leaves, crickets, an owl; cut with the picture at 53 s',
  },
  {
    sound: 'fire',
    at: 9,
    duration: 16,
    gainDb: -13,
    fadeIn: 3,
    fadeOut: 1,
    note: 'Fire crackle, far (the push toward camp)',
  },
  {
    sound: 'fire',
    at: 24.5,
    duration: 28.5,
    gainDb: -4,
    fadeIn: 0.8,
    fadeOut: 6,
    note: 'Fire crackle, close; fades as the player walks to the treeline',
  },
  { sound: 'bark', at: 29.7, duration: 1.2, gainDb: 0, fadeIn: 0, fadeOut: 0.1, note: 'Bark' },
  {
    sound: 'click',
    at: 41,
    duration: 0.4,
    gainDb: -5,
    fadeIn: 0,
    fadeOut: 0.05,
    note: 'Flashlight',
  },
  {
    sound: 'growl',
    at: 49.2,
    duration: 3.6,
    gainDb: -2,
    fadeIn: 0.2,
    fadeOut: 0.6,
    note: 'Distant growl as the eyes appear',
  },
  {
    sound: 'stinger',
    at: 52,
    duration: 3,
    gainDb: 5,
    fadeIn: 0,
    fadeOut: 0.8,
    note: 'Jump-scare stinger; the hit lands at 52.5 s',
  },
  {
    sound: 'drone',
    at: 55,
    duration: 30,
    gainDb: -13,
    fadeIn: 1,
    fadeOut: 1.5,
    note: 'Low bed under the builder and lobby',
  },
  { sound: 'drone', at: 85, duration: 5, gainDb: -5, fadeIn: 0.5, fadeOut: 1.5, note: 'End card' },
];
