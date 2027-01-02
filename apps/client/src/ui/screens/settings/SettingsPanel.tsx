import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { QUALITY_LEVELS, type QualityLevel } from '../../../engine/quality';
import { benchUrl } from '../../../engine/perf/bench-url';
import { touchPrimary } from '../../../engine/touch';
import { useApp } from '../../app-context';
import { SoundSettings } from '../SoundSettings';
import { TouchSettings } from '../../touch/TouchSettings';
import { CombatSettings } from './CombatSettings';
import { SegmentedRow, SettingsSection, SliderRow, SwitchRow } from './controls';
import { CARVED_CONTROL_VARS } from '../../carved/carved-controls';
import styles from './settings.module.css';

const QUALITY_OPTIONS = QUALITY_LEVELS.map((q) => ({
  value: q,
  label: q[0] + q.slice(1).toLowerCase(),
}));

/**
 * The main menu's settings: graphics, controls (mouse sensitivity only with a mouse), combat
 * (#40), sound, touch controls (only on a touch screen), and more.
 */
export function SettingsPanel({
  focusQuality = false,
  onFocused,
  inGame = false,
}: {
  /** Move focus to the quality picker (opened from the software-renderer notice, #178). */
  focusQuality?: boolean;
  onFocused?: () => void;
  /**
   * Opened from the in-game menu (#296 round 6): the same preferences, without "More", whose
   * choices (the content warning, the benchmark) leave the game. Quality, as from the main menu,
   * is used from the next start.
   */
  inGame?: boolean;
}) {
  const settings = useApp((s) => s.settings);
  const update = useApp((s) => s.updateSettings);
  const reviewContentWarning = useApp((s) => s.reviewContentWarning);
  const showPrivacyNotice = useApp((s) => s.showPrivacyNotice);
  // Mouse sensitivity means nothing on a phone or tablet (the same rule as #198's hint bars).
  const [touch] = useState(touchPrimary);
  const qualityRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focusQuality) return;
    qualityRef.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
    onFocused?.();
  }, [focusQuality, onFocused]);

  return (
    <div
      className={styles.panel}
      data-testid="settings-panel"
      // In the game's menu the menu is the frame: no second box inside it (#296 round 7).
      data-in-game={inGame ? 'true' : undefined}
      // #296 round 7: the carved knobs and track (`carved-controls.ts`).
      style={CARVED_CONTROL_VARS as CSSProperties}
    >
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
      <SettingsSection title="Controls" testId="settings-controls">
        {!touch && (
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
        )}
        {/* Shared by mouse look and touch drag-look (#219), so shown on every device. */}
        <SwitchRow
          label="Invert Y"
          checked={settings.invertY}
          testId="settings-invert-y"
          onChange={(invertY) => update({ invertY })}
        />
      </SettingsSection>
      <CombatSettings />
      <SoundSettings />
      <TouchSettings />
      {!inGame && (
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
              data-testid="settings-privacy"
              onClick={() => showPrivacyNotice(true)}
            >
              Privacy notice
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
      )}
    </div>
  );
}
