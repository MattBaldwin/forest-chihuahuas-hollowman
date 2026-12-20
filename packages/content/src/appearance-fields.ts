import { sanitizeAppearance, type Appearance as AppearanceData } from '@fch/protocol';
import type { ContentRegistry } from './registry';
import { Appearance } from './schema/appearance';
import AppearancePresetType from './types/appearance-preset';

/** Where a field lives in an `Appearance`: `['height']` or `['hair', 'color']`. */
export type AppearancePath = readonly [string] | readonly [string, string];

interface FieldBase {
  path: AppearancePath;
  /** Dotted path, a stable key: `hair.color`. */
  key: string;
  title: string;
  /** Title of the enclosing group (`Hair`), if the field is nested. */
  group?: string;
}

export interface ChoiceField extends FieldBase {
  kind: 'choice';
  options: { value: string; label: string }[];
  /** `toggle`: a few options shown side by side (the body frame); otherwise a list. */
  control?: 'toggle';
}

export interface RangeField extends FieldBase {
  kind: 'range';
  min: number;
  max: number;
  step: number;
  unit?: string;
}

export interface ColorField extends FieldBase {
  kind: 'color';
  /**
   * Suggested colours: the schema's own palette (if it has one), then every other value the
   * presets use for this field, in first-seen order.
   */
  swatches: string[];
}

export type AppearanceField = ChoiceField | RangeField | ColorField;

interface FieldMeta {
  title?: string;
  labels?: Record<string, string>;
  control?: string;
  unit?: string;
  swatches?: readonly string[];
}

interface AnySchema {
  def: { type: string };
  meta(): unknown;
  shape?: Record<string, AnySchema>;
  options?: readonly string[];
  minValue?: number | null;
  maxValue?: number | null;
  isInt?: boolean;
}

/** `FULL_BEARD` → `Full beard`. */
export function humanize(value: string): string {
  const words = value.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function describe(
  schema: AnySchema,
  path: AppearancePath,
  group: string | undefined,
): AppearanceField | null {
  const meta = (schema.meta() ?? {}) as FieldMeta;
  const key = path.join('.');
  const title = meta.title ?? humanize(path[path.length - 1] as string);
  const base: FieldBase = { path, key, title, ...(group ? { group } : {}) };
  if (schema.def.type === 'enum' && schema.options) {
    return {
      ...base,
      kind: 'choice',
      options: schema.options.map((value) => ({
        value,
        label: meta.labels?.[value] ?? humanize(value),
      })),
      ...(meta.control === 'toggle' ? { control: 'toggle' as const } : {}),
    };
  }
  if (schema.def.type === 'number') {
    const min = schema.minValue ?? 0;
    const max = schema.maxValue ?? min + 1;
    return {
      ...base,
      kind: 'range',
      min,
      max,
      step: schema.isInt ? 1 : 0.01,
      ...(meta.unit ? { unit: meta.unit } : {}),
    };
  }
  if (meta.control === 'color')
    return { ...base, kind: 'color', swatches: [...(meta.swatches ?? [])] };
  return null;
}

/**
 * Every editable appearance field, generated from the content `Appearance` schema in schema
 * order. Colour fields carry the schema's palette as swatches and, with content, every other
 * colour the presets use.
 */
export function appearanceFields(content?: ContentRegistry): AppearanceField[] {
  const fields: AppearanceField[] = [];
  const shape = (Appearance as unknown as AnySchema).shape ?? {};
  for (const [name, schema] of Object.entries(shape)) {
    if (schema.def.type === 'object' && schema.shape) {
      const group = (schema.meta() as FieldMeta | undefined)?.title ?? humanize(name);
      for (const [child, childSchema] of Object.entries(schema.shape)) {
        const field = describe(childSchema, [name, child], group);
        if (field) fields.push(field);
      }
    } else {
      const field = describe(schema, [name], undefined);
      if (field) fields.push(field);
    }
  }
  if (content) {
    const presets = content.all(AppearancePresetType);
    for (const field of fields) {
      if (field.kind !== 'color') continue;
      const seen = new Set<string>(field.swatches);
      for (const preset of presets) seen.add(readField(preset.appearance, field.path) as string);
      field.swatches = [...seen];
    }
  }
  return fields;
}

/** The value of one field. */
export function readField(appearance: AppearanceData, path: AppearancePath): unknown {
  const top = (appearance as unknown as Record<string, unknown>)[path[0]];
  return path.length === 1 ? top : (top as Record<string, unknown>)[path[1] as string];
}

/** A copy of `appearance` with one field changed, then sanitized (invalid values are ignored). */
export function writeField(
  appearance: AppearanceData,
  path: AppearancePath,
  value: unknown,
): AppearanceData {
  const copy = structuredClone(appearance) as unknown as Record<string, Record<string, unknown>>;
  if (path.length === 1) (copy as Record<string, unknown>)[path[0]] = value;
  else (copy[path[0]] as Record<string, unknown>)[path[1] as string] = value;
  return sanitizeAppearance(copy, appearance);
}
