/**
 * The player's volume settings (#75): one fader per mixer bus plus a master, each 0..1, kept in
 * their own localStorage key so they never touch the shared settings shape.
 */
import { AUDIO_BUSES, type AudioBus } from '@fch/content';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export type VolumeChannel = 'MASTER' | AudioBus;
export const VOLUME_CHANNELS: readonly VolumeChannel[] = ['MASTER', ...AUDIO_BUSES];

export type Volumes = Record<VolumeChannel, number>;

/** Agent's choice (#75): music and UI sit back; the world is loud enough to hear what's near. */
export const DEFAULT_VOLUMES: Readonly<Volumes> = {
  MASTER: 0.8,
  MUSIC: 0.6,
  SFX: 0.9,
  AMBIENCE: 0.8,
  VOCAL: 0.9,
  UI: 0.7,
};

export const VOLUME_LABELS: Readonly<Record<VolumeChannel, string>> = {
  MASTER: 'Master volume',
  MUSIC: 'Music',
  SFX: 'Effects',
  AMBIENCE: 'Ambience',
  VOCAL: 'Voices',
  UI: 'Interface',
};

const KEY = 'fch.audio.v1';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Read saved volumes, ignoring anything malformed (a bad entry keeps its default). */
export function parseVolumes(raw: string | null): Volumes {
  const out: Volumes = { ...DEFAULT_VOLUMES };
  if (!raw) return out;
  try {
    const value = JSON.parse(raw) as Partial<Record<string, unknown>>;
    for (const c of VOLUME_CHANNELS) {
      const v = value[c];
      if (typeof v === 'number' && Number.isFinite(v)) out[c] = clamp01(v);
    }
  } catch {
    // Corrupt: defaults.
  }
  return out;
}

function load(): Volumes {
  try {
    return parseVolumes(localStorage.getItem(KEY));
  } catch {
    return { ...DEFAULT_VOLUMES };
  }
}

function save(volumes: Volumes): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(volumes));
  } catch {
    // Private mode or storage disabled: this session only.
  }
}

export const volumeStore = createStore<Volumes>()(() => load());
volumeStore.subscribe((v) => save(v));

export function setVolume(channel: VolumeChannel, value: number): void {
  volumeStore.setState({ [channel]: clamp01(value) } as Partial<Volumes>);
}

export function useVolume(channel: VolumeChannel): number {
  return useStore(volumeStore, (s) => s[channel]);
}

/**
 * The gain a fader position gives: squared, so the slider feels even to the ear (a linear
 * fader does almost nothing over its top half).
 */
export function faderGain(value: number): number {
  const v = clamp01(value);
  return v * v;
}
