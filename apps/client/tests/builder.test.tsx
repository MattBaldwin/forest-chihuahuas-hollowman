import { appearanceFields, readField } from '@fch/content';
import { BODY_FRAMES, DEFAULT_APPEARANCE, HAIR_STYLES, sanitizeAppearance } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { presetAppearance } from '../src/characters/presets';
import { randomAppearance } from '../src/characters/randomize';
import { builderReturn } from '../src/scenes/builder-scene';
import { createAppStore } from '../src/state/app-store';
import { profileParams, presetOptions } from '../src/ui/screens/profile';
import { BuilderView } from '../src/ui/screens/BuilderScreen';
import { builderFields, fieldSections, formatRange } from '../src/ui/screens/builder';
import { AppStoreContext } from '../src/ui/app-context';
import { App } from '../src/ui/App';

describe('randomAppearance', () => {
  const fields = builderFields();

  it('is deterministic for a seed and always valid', () => {
    const a = randomAppearance(fields, createRng('look-1'), DEFAULT_APPEARANCE);
    const b = randomAppearance(fields, createRng('look-1'), DEFAULT_APPEARANCE);
    expect(a).toEqual(b);
    for (let i = 0; i < 50; i++) {
      const look = randomAppearance(fields, createRng(`look-${i}`), DEFAULT_APPEARANCE);
      expect(sanitizeAppearance(look)).toEqual(look);
    }
  });

  it('draws from what the builder offers, covering every option over many rolls', () => {
    const seen = new Map<string, Set<unknown>>();
    for (let i = 0; i < 300; i++) {
      const look = randomAppearance(fields, createRng(`roll-${i}`), DEFAULT_APPEARANCE);
      for (const field of fields) {
        const values = seen.get(field.key) ?? new Set();
        values.add(readField(look, field.path));
        seen.set(field.key, values);
      }
    }
    for (const field of fields) {
      const values = seen.get(field.key) ?? new Set();
      if (field.kind === 'choice') expect(values.size).toBe(field.options.length);
      if (field.kind === 'color') {
        for (const v of values) expect(field.swatches).toContain(v);
      }
      if (field.kind === 'range') expect(values.size).toBeGreaterThan(1);
    }
  });

  it('pairs either body frame with every hairstyle', () => {
    const pairs = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const look = randomAppearance(fields, createRng(`pair-${i}`), DEFAULT_APPEARANCE);
      pairs.add(`${look.bodyFrame}/${look.hair.style}`);
    }
    for (const frame of BODY_FRAMES) {
      for (const style of HAIR_STYLES) expect(pairs).toContain(`${frame}/${style}`);
    }
  });

  it('makes up colours when a field has no swatches', () => {
    const bare = appearanceFields();
    const look = randomAppearance(bare, createRng('bare'), DEFAULT_APPEARANCE);
    expect(look.skinTone).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('builder', () => {
  it('returns to the lobby only when opened from it', () => {
    expect(builderReturn({ returnTo: 'LOBBY' })).toBe('LOBBY');
    expect(builderReturn({ returnTo: 'MENU' })).toBe('MENU');
    expect(builderReturn({})).toBe('MENU');
  });

  it('groups fields into sections and formats ranges', () => {
    const sections = fieldSections(builderFields()).map((s) => s.title);
    expect(sections).toEqual(['Body', 'Hair', 'Facial hair', 'Clothing', 'Clothing colours']);
    const height = builderFields().find((f) => f.key === 'height');
    const face = builderFields().find((f) => f.key === 'face');
    if (height?.kind !== 'range' || face?.kind !== 'range') throw new Error('expected ranges');
    expect(formatRange(height, 1.8)).toBe('1.80 m');
    expect(formatRange(face, 0)).toBe('1 / 6');
  });

  it('renders presets and a generated control for every field, age band included', () => {
    const look = presetAppearance('appearance-preset.junior-camper');
    const html = renderToStaticMarkup(
      <AppStoreContext.Provider value={createAppStore({ scene: 'BUILDER' })}>
        <BuilderView
          appearance={look}
          presetId="appearance-preset.junior-camper"
          presets={presetOptions()}
          fields={builderFields()}
          doneLabel="Done"
          onPreset={() => {}}
          onField={() => {}}
          onRandomize={() => {}}
          onDone={() => {}}
        />
      </AppStoreContext.Provider>,
    );
    expect(html.match(/data-testid="builder-preset"/g)).toHaveLength(presetOptions().length);
    expect(html).toMatch(/aria-pressed="true"[^>]*data-preset="appearance-preset.junior-camper"/);
    for (const field of builderFields()) {
      expect(html).toContain(`data-testid="builder-${field.key.replace('.', '-')}"`);
    }
    expect(html).toContain('<option value="TEEN" selected="">Teen (13–17)</option>');
    // The Male / Female toggle sits at the top, above the presets.
    expect(html.indexOf('data-testid="builder-bodyFrame"')).toBeLessThan(
      html.indexOf('data-testid="builder-presets"'),
    );
    expect(html).toMatch(
      /role="radio"[^>]*aria-checked="true"[^>]*data-testid="builder-bodyFrame-MASCULINE"[^>]*>Male</,
    );
    expect(html).toMatch(
      /role="radio"[^>]*aria-checked="false"[^>]*data-testid="builder-bodyFrame-FEMININE"[^>]*>Female</,
    );
    expect(html).toContain('data-testid="builder-randomize"');
    expect(html).toContain('data-testid="builder-done"');
  });

  it('is the BUILDER scene screen, reachable from the main menu', () => {
    const render = (scene: 'MENU' | 'BUILDER') =>
      renderToStaticMarkup(
        <AppStoreContext.Provider value={createAppStore({ scene })}>
          <App />
        </AppStoreContext.Provider>,
      );
    expect(render('BUILDER')).toContain('data-testid="builder"');
    expect(render('MENU')).toContain('data-testid="menu-character"');
  });

  it('sends the built look when joining or starting a game', () => {
    const store = createAppStore();
    const look = { ...DEFAULT_APPEARANCE, ageBand: 'ELDERLY' as const };
    store.getState().updateSettings({ appearance: look, appearancePreset: null });
    expect(profileParams(store.getState().settings).appearance).toEqual(look);
  });
});
