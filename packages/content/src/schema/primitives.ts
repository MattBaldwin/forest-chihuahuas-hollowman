import { z } from 'zod';

/** One kebab-case segment: `crossbow-rusty`, `mohawk`, `zone-1`. */
const SEGMENT = '[a-z0-9]+(?:-[a-z0-9]+)*';

/** `namespace.name[.more]`, every segment kebab-case. The namespace is the content type name. */
export const CONTENT_ID_PATTERN = new RegExp(`^${SEGMENT}(?:\\.${SEGMENT})+$`);

/** A content type name: one kebab-case segment, e.g. `item`, `appearance-preset`. */
export const CONTENT_TYPE_NAME_PATTERN = new RegExp(`^${SEGMENT}$`);

/** Asset references look like `models/humanoid-base` or `audio/growls/low-01`. */
export const ASSET_REF_PATTERN = new RegExp(`^${SEGMENT}(?:/${SEGMENT})+$`);

/**
 * A namespaced content ID such as `item.stick` or `chihuahua.mohawk`.
 * The first segment is the content type the definition belongs to.
 */
export const ContentId = z
  .string()
  .regex(CONTENT_ID_PATTERN, 'Content IDs are namespaced kebab-case, e.g. "item.crossbow-rusty"')
  .brand<'ContentId'>();
export type ContentId = z.infer<typeof ContentId>;

/** The namespace (content type name) of a content ID. */
export function contentTypeOf(id: string): string {
  const dot = id.indexOf('.');
  return dot === -1 ? id : id.slice(0, dot);
}

/** Rarity scale shared by chihuahuas and gear (bible → Game structure). */
export const RARITIES = ['NORMAL', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY'] as const;
export const Rarity = z.enum(RARITIES);
export type Rarity = z.infer<typeof Rarity>;

/**
 * Player-facing text. v1 ships English only, so a plain string is English.
 * The object form adds translations keyed by BCP 47 language tag.
 */
export const LocalizableText = z.union([
  z.string().min(1),
  z.object({ en: z.string().min(1) }).catchall(z.string().min(1)),
]);
export type LocalizableText = z.infer<typeof LocalizableText>;

/** Resolve text for a locale, falling back to English. */
export function resolveText(text: LocalizableText, locale = 'en'): string {
  if (typeof text === 'string') return text;
  return text[locale] ?? text[locale.split('-')[0] ?? 'en'] ?? text.en;
}

/** A reference to a file in the asset manifest (see the asset pipeline). */
export const AssetRef = z
  .string()
  .regex(
    ASSET_REF_PATTERN,
    'Asset refs are slash-separated kebab-case, e.g. "models/humanoid-base"',
  )
  .brand<'AssetRef'>();
export type AssetRef = z.infer<typeof AssetRef>;
