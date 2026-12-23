import { useInputMode } from '../../input/touch/input-mode';
import {
  TOUCH_SETTING_RANGES,
  updateTouchSettings,
  useTouchSettings,
  type TouchSettings as TouchSettingsValue,
} from '../../input/touch/touch-settings';
import styles from '../screens/MainMenu.module.css';

type NumericSetting = keyof typeof TOUCH_SETTING_RANGES;

const LABELS: Readonly<Record<NumericSetting, string>> = {
  stickScale: 'Stick size',
  opacity: 'Control opacity',
  lookSensitivity: 'Look sensitivity',
};

/**
 * Touch control settings (#219): stick size and opacity, look sensitivity and the left-handed
 * mirror. A component of its own, so any settings screen (today's, or #213's restyle) mounts it
 * with one line. Invert Y is the shared setting beside it. Changes apply at once and are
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
    <fieldset className={styles.panel} data-testid="settings-touch">
      <legend className={styles.label}>Touch controls</legend>
      {(Object.keys(TOUCH_SETTING_RANGES) as NumericSetting[]).map((key) => (
        <TouchSlider key={key} setting={key} />
      ))}
      <label className={styles.row}>
        <span className={styles.label}>Left-handed (stick on the right)</span>
        <input
          type="checkbox"
          data-testid="touch-left-handed"
          checked={leftHanded}
          onChange={(e) => updateTouchSettings({ leftHanded: e.target.checked })}
        />
      </label>
    </fieldset>
  );
}

function TouchSlider({ setting }: { setting: NumericSetting }) {
  const value = useTouchSettings((s: TouchSettingsValue) => s[setting]);
  const { min, max, step } = TOUCH_SETTING_RANGES[setting];
  return (
    <label className={styles.row}>
      <span className={styles.label}>{LABELS[setting]}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        data-testid={`touch-${setting}`}
        aria-valuetext={`${Math.round(value * 100)}%`}
        onChange={(e) => updateTouchSettings({ [setting]: Number(e.target.value) })}
      />
    </label>
  );
}
