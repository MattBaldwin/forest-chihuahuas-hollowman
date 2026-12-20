import { readField, writeField, type AppearanceField } from '@fch/content';
import type { Appearance } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { useRef } from 'react';
import { presetAppearance } from '../../characters/presets';
import { randomAppearance } from '../../characters/randomize';
import { builderReturn } from '../../scenes/builder-return';
import { useApp } from '../app-context';
import styles from './BuilderScreen.module.css';
import { builderFields, fieldSections, formatRange } from './builder';
import { presetOptions, type PresetOption } from './profile';

export function BuilderScreen() {
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const goTo = useApp((s) => s.goTo);
  const params = useApp((s) => s.sceneParams);
  const rolls = useRef(0);
  const returnTo = builderReturn(params);
  const fields = builderFields();

  return (
    <BuilderView
      appearance={settings.appearance}
      presetId={settings.appearancePreset}
      presets={presetOptions()}
      fields={fields}
      doneLabel={returnTo === 'LOBBY' ? 'Back to lobby' : 'Done'}
      onPreset={(id) => updateSettings({ appearance: presetAppearance(id), appearancePreset: id })}
      onField={(field, value) =>
        updateSettings({
          appearance: writeField(settings.appearance, field.path, value),
          appearancePreset: null,
        })
      }
      onRandomize={() => {
        // A fresh seeded stream per roll: reproducible from its key, different every click.
        const rng = createRng(`builder-randomize/${Date.now()}/${rolls.current++}`);
        updateSettings({
          appearance: randomAppearance(fields, rng, settings.appearance),
          appearancePreset: null,
        });
      }}
      onDone={() => goTo(returnTo, returnTo === 'LOBBY' ? { attach: true } : {})}
    />
  );
}

export interface BuilderViewProps {
  appearance: Appearance;
  presetId: string | null;
  presets: readonly PresetOption[];
  fields: readonly AppearanceField[];
  doneLabel: string;
  onPreset(id: string): void;
  onField(field: AppearanceField, value: unknown): void;
  onRandomize(): void;
  onDone(): void;
}

/** The builder panel, presentational (the 3D preview is the BUILDER scene behind it). */
export function BuilderView(props: BuilderViewProps) {
  const { appearance, presetId, presets, fields, doneLabel } = props;
  // Toggles (the Male / Female body frame) sit at the top, above the presets.
  const toggles = fields.filter((f) => f.kind === 'choice' && f.control === 'toggle');
  const rest = fields.filter((f) => !toggles.includes(f));
  return (
    <div className={styles.root} data-testid="builder">
      <aside className={`${styles.panel} ui-interactive`}>
        <header className={styles.header}>
          <p className={styles.kicker}>Character</p>
          <h1 className={styles.title}>Who are you?</h1>
        </header>

        {toggles.map((field) => (
          <FieldControl
            key={field.key}
            field={field}
            value={readField(appearance, field.path)}
            onChange={(value) => props.onField(field, value)}
          />
        ))}

        <section aria-labelledby="builder-presets" className={styles.section}>
          <h2 id="builder-presets" className={styles.sectionTitle}>
            Presets
          </h2>
          <div className={styles.presets} data-testid="builder-presets">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                className={styles.preset}
                aria-pressed={p.id === presetId}
                title={p.description}
                data-testid="builder-preset"
                data-preset={p.id}
                onClick={() => props.onPreset(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </section>

        {fieldSections(rest).map((section) => (
          <section key={section.title} className={styles.section}>
            <h2 className={styles.sectionTitle}>{section.title}</h2>
            {section.fields.map((field) => (
              <FieldControl
                key={field.key}
                field={field}
                value={readField(appearance, field.path)}
                onChange={(value) => props.onField(field, value)}
              />
            ))}
          </section>
        ))}

        <footer className={styles.footer}>
          <button
            type="button"
            className="btn"
            data-testid="builder-randomize"
            onClick={props.onRandomize}
          >
            Randomize
          </button>
          <button
            type="button"
            className={`btn ${styles.done}`}
            data-testid="builder-done"
            onClick={props.onDone}
          >
            {doneLabel}
          </button>
        </footer>
      </aside>
    </div>
  );
}

function FieldControl({
  field,
  value,
  onChange,
}: {
  field: AppearanceField;
  value: unknown;
  onChange(value: unknown): void;
}) {
  const id = `builder-${field.key.replace('.', '-')}`;
  switch (field.kind) {
    case 'choice':
      if (field.control === 'toggle') {
        return (
          <div
            className={styles.toggle}
            role="radiogroup"
            aria-label={field.title}
            data-testid={id}
          >
            {field.options.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                className={styles.toggleOption}
                aria-checked={o.value === value}
                data-testid={`${id}-${o.value}`}
                onClick={() => onChange(o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>
        );
      }
      return (
        <label className={styles.row} htmlFor={id}>
          <span className={styles.label}>{field.title}</span>
          <select
            id={id}
            data-testid={id}
            value={value as string}
            onChange={(e) => onChange(e.target.value)}
          >
            {field.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      );
    case 'range':
      return (
        <label className={styles.row} htmlFor={id}>
          <span className={styles.label}>{field.title}</span>
          <span className={styles.range}>
            <input
              id={id}
              data-testid={id}
              type="range"
              min={field.min}
              max={field.max}
              step={field.step}
              value={value as number}
              onChange={(e) => onChange(Number(e.target.value))}
            />
            <output className={styles.value} htmlFor={id}>
              {formatRange(field, value as number)}
            </output>
          </span>
        </label>
      );
    case 'color':
      return (
        <div className={styles.row} role="group" aria-labelledby={`${id}-label`}>
          <span id={`${id}-label`} className={styles.label}>
            {field.title}
          </span>
          <span className={styles.swatches}>
            {field.swatches.map((c) => (
              <button
                key={c}
                type="button"
                className={styles.swatch}
                style={{ background: c }}
                aria-label={c}
                aria-pressed={c === value}
                onClick={() => onChange(c)}
              />
            ))}
            <input
              type="color"
              data-testid={id}
              aria-label={`${field.title}: any colour`}
              className={styles.picker}
              value={value as string}
              onChange={(e) => onChange(e.target.value)}
            />
          </span>
        </div>
      );
  }
}
