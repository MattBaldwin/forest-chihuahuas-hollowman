import { useId, type CSSProperties, type ReactNode, type Ref } from 'react';
import { CarvedEdge } from '../../carved/CarvedEdge';
import styles from './settings.module.css';

/**
 * Settings controls in the HUD's style (docs/design/art-direction.html → Palette, Type, HUD).
 * Each one is a real input underneath (range, checkbox, radio), so keyboard, screen readers and
 * form tests work as usual; only the drawing is custom. Touch targets are at least 44 px.
 */

/**
 * A titled group of settings, headed in the HUD's letter-spaced caps. With `columns`, its rows sit
 * two to a line on a short landscape screen (a phone held sideways), so a long list fits.
 */
export function SettingsSection({
  title,
  testId,
  columns = false,
  children,
}: {
  title: string;
  testId?: string;
  columns?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className={styles.section} aria-labelledby={id} data-testid={testId}>
      <h3 id={id} className={styles.sectionTitle}>
        {title}
      </h3>
      {/* Its rows, as one box (#296 round 10: sideways, beside a title that stays in view). */}
      <div className={styles.sectionBody}>
        {columns ? <div className={styles.columns}>{children}</div> : children}
      </div>
    </section>
  );
}

/** A labelled slider with its value shown, over a full-width 44 px tall track. */
export function SliderRow({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
  testId,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** The value as a player reads it, e.g. "80%". Also the slider's spoken value. */
  format: (value: number) => string;
  onChange: (value: number) => void;
  testId?: string;
}) {
  const id = useId();
  const shown = format(value);
  const fill = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <div className={styles.slider} data-settings-row>
      <div className={styles.sliderHead}>
        <label htmlFor={id} className={styles.rowLabel}>
          {label}
        </label>
        <output htmlFor={id} className={styles.value} aria-hidden="true">
          {shown}
        </output>
      </div>
      <input
        id={id}
        className={styles.range}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={shown}
        data-testid={testId}
        style={{ '--fill': `${fill}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

/** An on/off setting: a checkbox drawn as a switch, with the whole row as its target. */
export function SwitchRow({
  label,
  checked,
  onChange,
  testId,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  testId?: string;
}) {
  return (
    <label className={styles.switchRow} data-settings-row>
      <span className={styles.rowLabel}>{label}</span>
      <input
        className={styles.switch}
        type="checkbox"
        role="switch"
        checked={checked}
        data-testid={testId}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

/** One choice of a few, as a row of segments over real radio buttons. */
export function SegmentedRow<T extends string>({
  label,
  options,
  value,
  onChange,
  testId,
  groupRef,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  testId?: string;
  groupRef?: Ref<HTMLDivElement>;
}) {
  const id = useId();
  return (
    <div className={styles.segmentedRow} data-settings-row>
      <span id={id} className={styles.rowLabel}>
        {label}
      </span>
      <div
        ref={groupRef}
        className={styles.segmented}
        role="radiogroup"
        aria-labelledby={id}
        data-testid={testId}
        data-value={value}
      >
        {options.map((o) => (
          <label key={o.value} className={styles.segment}>
            <input
              type="radio"
              name={id}
              value={o.value}
              checked={o.value === value}
              data-testid={testId ? `${testId}-${o.value.toLowerCase()}` : undefined}
              onChange={() => onChange(o.value)}
            />
            {/* #296 round 7: the chosen segment is a carved piece (its text stays smooth). */}
            <span className={o.value === value ? 'carved' : undefined}>
              {o.value === value && <CarvedEdge seed={70 + options.indexOf(o)} />}
              {o.label}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
