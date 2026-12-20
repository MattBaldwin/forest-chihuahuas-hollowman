import { useEffect, useRef, useState } from 'react';
import { QUALITY_LEVELS, type QualityLevel } from '../../../engine/quality';
import { benchUrl } from '../../../engine/perf/bench-url';
import { touchPrimary } from '../../../engine/touch';
import { useApp } from '../../app-context';
import { SoundSettings } from '../SoundSettings';
import { SegmentedRow, SettingsSection, SliderRow, SwitchRow } from './controls';
import styles from './settings.module.css';

const QUALITY_OPTIONS = QUALITY_LEVELS.map((q) => ({
  value: q,
  label: q[0] + q.slice(1).toLowerCase(),
}));

/** The main menu's settings: graphics, mouse controls (not on touch screens), sound, content. */
export function SettingsPanel({
  focusQuality = false,
  onFocused,
}: {
  /** Move focus to the quality picker (opened from the software-renderer notice, #178). */
  focusQuality?: boolean;
  onFocused?: () => void;
}) {
  const settings = useApp((s) => s.settings);
  const update = useApp((s) => s.updateSettings);
  const reviewContentWarning = useApp((s) => s.reviewContentWarning);
  // Mouse look settings mean nothing on a phone or tablet (the same rule as #198's hint bars).
  const [touch] = useState(touchPrimary);
  const qualityRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusQuality) return;
    qualityRef.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
    onFocused?.();
  }, [focusQuality, onFocused]);

  return (
    <div className={styles.panel} data-testid="settings-panel">
      <SettingsSection title="Graphics">
        <SegmentedRow
          label="Quality"
          options={QUALITY_OPTIONS}
          value={settings.quality}
          testId="settings-quality"
          groupRef={qualityRef}
          // A preset picked here is the player's: it wins over the software-renderer default.
          onChange={(q: QualityLevel) => update({ quality: q, qualityChosen: true })}
        />
      </SettingsSection>
      {!touch && (
        <SettingsSection title="Controls" testId="settings-controls">
          <SliderRow
            label="Mouse sensitivity"
            value={settings.mouseSensitivity}
            min={0.5}
            max={6}
            step={0.1}
            format={(v) => `${v.toFixed(1)}×`}
            testId="settings-mouse-sensitivity"
            onChange={(v) => update({ mouseSensitivity: v })}
          />
          <SwitchRow
            label="Invert Y"
            checked={settings.invertY}
            testId="settings-invert-y"
            onChange={(invertY) => update({ invertY })}
          />
        </SettingsSection>
      )}
      <SoundSettings />
      <SettingsSection title="More">
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.action}
            data-testid="settings-content-warning"
            onClick={() => reviewContentWarning(true)}
          >
            Content warning (18+)
          </button>
          <button
            type="button"
            className={styles.action}
            data-testid="settings-run-benchmark"
            onClick={() => location.assign(benchUrl(settings.quality))}
          >
            Run benchmark
          </button>
        </div>
      </SettingsSection>
    </div>
  );
}
