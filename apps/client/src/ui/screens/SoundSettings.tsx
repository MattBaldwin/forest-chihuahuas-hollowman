import {
  setVolume,
  useVolume,
  VOLUME_CHANNELS,
  VOLUME_LABELS,
  type VolumeChannel,
} from '../../audio/audio-settings';
import styles from './MainMenu.module.css';

/** One fader per mixer bus, plus master (#75). Changes apply at once and are remembered. */
export function SoundSettings() {
  return (
    <fieldset className={styles.panel} data-testid="settings-sound">
      <legend className={styles.label}>Sound</legend>
      {VOLUME_CHANNELS.map((channel) => (
        <VolumeRow key={channel} channel={channel} />
      ))}
    </fieldset>
  );
}

function VolumeRow({ channel }: { channel: VolumeChannel }) {
  const value = useVolume(channel);
  return (
    <label className={styles.row}>
      <span className={styles.label}>{VOLUME_LABELS[channel]}</span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={value}
        data-testid={`volume-${channel.toLowerCase()}`}
        aria-valuetext={`${Math.round(value * 100)}%`}
        onChange={(e) => setVolume(channel, Number(e.target.value))}
      />
    </label>
  );
}
