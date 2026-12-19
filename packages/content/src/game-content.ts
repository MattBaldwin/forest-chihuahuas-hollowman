import { CONTENT_DEFS, CONTENT_TYPES } from './generated/content-index';
import { ContentRegistry, type ContentIssue } from './registry';

/**
 * Build a registry with every content type and definition in this package.
 * Throws `ContentValidationError` on schema or ID problems.
 */
export function loadGameContent(): ContentRegistry {
  return new ContentRegistry().addTypes(CONTENT_TYPES).register(CONTENT_DEFS).assertValid();
}

/** Every problem in the package's content, without throwing (used by the CLI and tests). */
export function validateGameContent(): ContentIssue[] {
  const registry = new ContentRegistry();
  try {
    registry.addTypes(CONTENT_TYPES).register(CONTENT_DEFS);
  } catch (error) {
    if (error instanceof Error && 'issues' in error) {
      return [...(error.issues as ContentIssue[]), ...registry.validate()];
    }
    throw error;
  }
  return registry.validate();
}
