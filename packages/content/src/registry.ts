import type { z } from 'zod';
import { CONTENT_TYPE_NAME_PATTERN, ContentId, contentTypeOf } from './schema/primitives';
import { withKnownIds } from './schema/refs';

/** Fields every definition has, added by `defineContentType`. */
type BaseFields<N extends string> = { id: z.ZodType<ContentId & `${N}.${string}`, string> };

/** A problem a collection rule found; `id` names the definition it is about, if any. */
export interface RuleViolation {
  readonly id?: string;
  readonly path?: readonly PropertyKey[];
  readonly message: string;
}

export interface ContentTypeOptions<Def> {
  /**
   * A rule over every definition of the type together, for invariants no single definition
   * can check (e.g. "exactly one gore policy per age band"). Runs in `validate()`. `content` is
   * the whole registry, for rules that read other types (a start scenario's items must fit their
   * equipment slots); it is read only, and references are already checked when the rule runs.
   */
  check?(defs: readonly Def[], content: ContentRegistry): readonly RuleViolation[];
}

export interface ContentType<N extends string = string, S extends z.ZodObject = z.ZodObject> {
  readonly name: N;
  /** Full schema: the author's fields plus `id`. */
  readonly schema: z.ZodObject<S['shape'] & BaseFields<N>>;
  /** Identity helper that type-checks a definition at authoring time. */
  define(def: ContentInput<ContentType<N, S>>): ContentInput<ContentType<N, S>>;
  /** The type's collection rule, if any (see `ContentTypeOptions.check`). */
  readonly check?: (defs: readonly unknown[], content: ContentRegistry) => readonly RuleViolation[];
}

/** The authored (input) shape of a content type. */
export type ContentInput<T extends ContentType> = z.input<T['schema']>;
/** The validated (output) shape stored in the registry. */
export type ContentOf<T extends ContentType> = z.output<T['schema']>;

export interface ContentDef {
  readonly id: ContentId;
  readonly [key: string]: unknown;
}

/**
 * Declare a content type. `name` is kebab-case and is also the ID namespace:
 * definitions of type `item` have IDs like `item.stick`.
 * The schema lists the type's fields; `id` is added automatically.
 */
export function defineContentType<const N extends string, S extends z.ZodObject>(
  name: N,
  schema: S,
  options: ContentTypeOptions<z.output<S> & { id: string }> = {},
): ContentType<N, S> {
  if (!CONTENT_TYPE_NAME_PATTERN.test(name)) {
    throw new Error(`Content type name "${name}" must be one kebab-case segment`);
  }
  if ('id' in schema.shape) {
    throw new Error(`Content type "${name}" must not declare "id"; it is added automatically`);
  }
  const id = ContentId.refine((value) => contentTypeOf(value) === name, {
    message: `ID must start with "${name}."`,
  }) as unknown as BaseFields<N>['id'];
  const full = schema.extend({ id }) as ContentType<N, S>['schema'];
  const check = options.check as ContentType['check'];
  return { name, schema: full, define: (def) => def, ...(check ? { check } : {}) };
}

export type ContentIssueKind =
  | 'UNKNOWN_TYPE'
  | 'DUPLICATE_TYPE'
  | 'DUPLICATE_ID'
  | 'MISSING_ID'
  | 'SCHEMA'
  | 'DANGLING_REFERENCE'
  /** A content type's collection rule (`ContentTypeOptions.check`) failed. */
  | 'RULE';

export interface ContentIssue {
  readonly kind: ContentIssueKind;
  /** The definition's ID, when it has one. */
  readonly id?: string;
  /** Path to the offending field inside the definition. */
  readonly path: readonly PropertyKey[];
  readonly message: string;
}

export function formatIssue(issue: ContentIssue): string {
  const where = issue.path.length ? ` at ${issue.path.map(String).join('.')}` : '';
  return `[${issue.kind}] ${issue.id ?? '(no id)'}${where}: ${issue.message}`;
}

export class ContentValidationError extends Error {
  readonly issues: readonly ContentIssue[];
  constructor(issues: readonly ContentIssue[]) {
    super(`Content validation failed:\n${issues.map((i) => `  ${formatIssue(i)}`).join('\n')}`);
    this.name = 'ContentValidationError';
    this.issues = issues;
  }
}

function toIssues(id: string | undefined, error: z.ZodError): ContentIssue[] {
  return error.issues.map((issue) => ({
    kind:
      issue.code === 'custom' &&
      (issue as { params?: { kind?: string } }).params?.kind === 'DANGLING_REFERENCE'
        ? 'DANGLING_REFERENCE'
        : 'SCHEMA',
    ...(id === undefined ? {} : { id }),
    path: issue.path,
    message: issue.message,
  }));
}

/**
 * Holds content types and definitions.
 *
 * - `register()` checks each definition's schema and ID uniqueness, and throws
 *   a `ContentValidationError` listing every problem in the batch.
 * - `validate()` checks every cross-reference once all content is registered.
 */
export class ContentRegistry {
  private readonly types = new Map<string, ContentType>();
  private readonly defs = new Map<string, ContentDef>();
  /** Raw authored objects, re-parsed by `validate()` with reference checking on. */
  private readonly raw = new Map<string, unknown>();

  addTypes(types: readonly ContentType[]): this {
    const issues: ContentIssue[] = [];
    for (const type of types) {
      if (this.types.has(type.name)) {
        issues.push({
          kind: 'DUPLICATE_TYPE',
          path: [],
          message: `Content type "${type.name}" is defined twice`,
        });
        continue;
      }
      this.types.set(type.name, type);
    }
    if (issues.length) throw new ContentValidationError(issues);
    return this;
  }

  register(defs: readonly unknown[]): this {
    const issues: ContentIssue[] = [];
    for (const def of defs) {
      const id = (def as { id?: unknown } | null)?.id;
      if (typeof id !== 'string') {
        issues.push({ kind: 'MISSING_ID', path: ['id'], message: 'Definition has no string "id"' });
        continue;
      }
      const type = this.types.get(contentTypeOf(id));
      if (!type) {
        issues.push({
          kind: 'UNKNOWN_TYPE',
          id,
          path: ['id'],
          message: `No content type "${contentTypeOf(id)}" is defined`,
        });
        continue;
      }
      if (this.defs.has(id)) {
        issues.push({ kind: 'DUPLICATE_ID', id, path: ['id'], message: `Duplicate ID "${id}"` });
        continue;
      }
      const parsed = type.schema.safeParse(def);
      if (!parsed.success) {
        issues.push(...toIssues(id, parsed.error));
        continue;
      }
      this.defs.set(id, parsed.data as ContentDef);
      this.raw.set(id, def);
    }
    if (issues.length) throw new ContentValidationError(issues);
    return this;
  }

  /**
   * Check every reference between definitions, then every content type's collection rule.
   * Returns the problems found (empty when valid).
   */
  validate(): ContentIssue[] {
    const known = new Map([...this.defs.keys()].map((id) => [id, contentTypeOf(id)]));
    const issues: ContentIssue[] = [];
    withKnownIds(known, () => {
      for (const [id, def] of this.raw) {
        const type = this.types.get(contentTypeOf(id)) as ContentType;
        const parsed = type.schema.safeParse(def);
        if (!parsed.success) issues.push(...toIssues(id, parsed.error));
      }
    });
    for (const type of this.types.values()) {
      if (!type.check) continue;
      for (const v of type.check(this.all(type.name), this)) {
        issues.push({
          kind: 'RULE',
          ...(v.id ? { id: v.id } : {}),
          path: [...(v.path ?? [])],
          message: `${type.name}: ${v.message}`,
        });
      }
    }
    return issues;
  }

  /** `validate()`, throwing when anything is wrong. */
  assertValid(): this {
    const issues = this.validate();
    if (issues.length) throw new ContentValidationError(issues);
    return this;
  }

  has(id: string): boolean {
    return this.defs.has(id);
  }

  get<T extends ContentType>(type: T, id: string): ContentOf<T> | undefined;
  get(id: string): ContentDef | undefined;
  get(typeOrId: ContentType | string, maybeId?: string): unknown {
    if (typeof typeOrId === 'string') return this.defs.get(typeOrId);
    const id = maybeId as string;
    return contentTypeOf(id) === typeOrId.name ? this.defs.get(id) : undefined;
  }

  /** Like `get`, but throws for an unknown ID. */
  require<T extends ContentType>(type: T, id: string): ContentOf<T> {
    const def = this.get(type, id);
    if (!def) throw new Error(`No ${type.name} with ID "${id}"`);
    return def;
  }

  /** Every definition of a type, in ID order (stable across runs and machines). */
  all<T extends ContentType>(type: T): ContentOf<T>[];
  all(type: string): ContentDef[];
  all(type: ContentType | string): unknown[] {
    const name = typeof type === 'string' ? type : type.name;
    return [...this.defs.values()]
      .filter((def) => contentTypeOf(def.id) === name)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  typeNames(): string[] {
    return [...this.types.keys()].sort();
  }

  get size(): number {
    return this.defs.size;
  }
}

export function createContentRegistry(): ContentRegistry {
  return new ContentRegistry();
}
