import {
  setVolume,
  useVolume,
  VOLUME_CHANNELS,
  VOLUME_LABELS,
  type VolumeChannel,
} from '../../audio/audio-settings';
import { SettingsSection, SliderRow } from './settings/controls';

const percent = (v: number) => `${Math.round(v * 100)}%`;

/** One fader per mixer bus, plus master (#75). Changes apply at once and are remembered. */
export function SoundSettings() {
  return (
    <SettingsSection title="Sound" testId="settings-sound" columns>
      {VOLUME_CHANNELS.map((channel) => (
        <VolumeRow key={channel} channel={channel} />
      ))}
    </SettingsSection>
  );
}

function VolumeRow({ channel }: { channel: VolumeChannel }) {
  const value = useVolume(channel);
  return (
    <SliderRow
      label={VOLUME_LABELS[channel]}
      value={value}
      min={0}
      max={1}
      step={0.05}
      format={percent}
      testId={`volume-${channel.toLowerCase()}`}
      onChange={(v) => setVolume(channel, v)}
    />
  );
}
