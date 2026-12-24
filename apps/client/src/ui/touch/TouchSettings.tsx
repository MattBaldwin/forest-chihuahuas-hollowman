import { useInputMode } from '../../input/touch/input-mode';
import {
  TOUCH_SETTING_RANGES,
  updateTouchSettings,
  useTouchSettings,
  type TouchSettings as TouchSettingsValue,
} from '../../input/touch/touch-settings';
import { SettingsSection, SliderRow, SwitchRow } from '../screens/settings/controls';

type NumericSetting = keyof typeof TOUCH_SETTING_RANGES;

const LABELS: Readonly<Record<NumericSetting, string>> = {
  stickScale: 'Stick size',
  opacity: 'Control opacity',
  lookSensitivity: 'Look sensitivity',
};

/**
 * Touch control settings (#219): stick size and opacity, look sensitivity and the left-handed
 * mirror. A component of its own, so any settings screen (today's, or #213's restyle) mounts it
 * with one line. Invert Y is the shared setting in the Controls section above it.
 * Drawn with the Settings panel's controls (#213). Changes apply at once and are
 * remembered on this device. Shown only on a device with a touch screen.
 */
export function TouchSettings() {
  const mode = useInputMode();
  const touchScreen = typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0;
  return mode === 'TOUCH' || touchScreen ? <TouchSettingsPanel /> : null;
}

/** The settings themselves, whatever the device (tests render it directly). */
export function TouchSettingsPanel() {
  const leftHanded = useTouchSettings((s) => s.leftHanded);
  return (
    <SettingsSection title="Touch controls" testId="settings-touch" columns>
      {(Object.keys(TOUCH_SETTING_RANGES) as NumericSetting[]).map((key) => (
        <TouchSlider key={key} setting={key} />
      ))}
      <SwitchRow
        label="Left-handed (stick on the right)"
        checked={leftHanded}
        testId="touch-left-handed"
        onChange={(checked) => updateTouchSettings({ leftHanded: checked })}
      />
    </SettingsSection>
  );
}

const percent = (v: number) => `${Math.round(v * 100)}%`;

function TouchSlider({ setting }: { setting: NumericSetting }) {
  const value = useTouchSettings((s: TouchSettingsValue) => s[setting]);
  const { min, max, step } = TOUCH_SETTING_RANGES[setting];
  return (
    <SliderRow
      label={LABELS[setting]}
      value={value}
      min={min}
      max={max}
      step={step}
      format={percent}
      testId={`touch-${setting}`}
      onChange={(v) => updateTouchSettings({ [setting]: v })}
    />
  );
}
