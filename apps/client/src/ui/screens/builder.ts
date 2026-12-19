import { appearanceFields, type AppearanceField } from '@fch/content';
import { gameContent } from '../../content';

/** The builder's controls, generated from the appearance schema and the preset content. */
let cached: AppearanceField[] | null = null;
export function builderFields(): AppearanceField[] {
  cached ??= appearanceFields(gameContent());
  return cached;
}

/** Fields in display sections: top-level fields under "Body", nested ones under their group. */
export function fieldSections(
  fields: readonly AppearanceField[],
): { title: string; fields: AppearanceField[] }[] {
  const sections: { title: string; fields: AppearanceField[] }[] = [];
  for (const field of fields) {
    const title = field.group ?? 'Body';
    let section = sections.find((s) => s.title === title);
    if (!section) {
      section = { title, fields: [] };
      sections.push(section);
    }
    section.fields.push(field);
  }
  return sections;
}

/** How a range value reads: `1.78 m`, or `3 / 6` for a 0-based integer variant. */
export function formatRange(field: AppearanceField & { kind: 'range' }, value: number): string {
  if (field.step >= 1) return `${value + 1 - field.min} / ${field.max - field.min + 1}`;
  return `${value.toFixed(2)}${field.unit ? ` ${field.unit}` : ''}`;
}
