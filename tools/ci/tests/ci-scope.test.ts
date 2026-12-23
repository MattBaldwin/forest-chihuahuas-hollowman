import { describe, expect, it } from 'vitest';
import { ciScope, DOCS_READ_BY_CODE, isDocsOnly, isDocsPath } from '../src/ci-scope.mjs';

describe('isDocsPath', () => {
  it('accepts docs/ and root-level Markdown', () => {
    for (const path of ['docs/ci.md', 'docs/adr/0051-ci-budget.md', 'docs/screenshots/a.png']) {
      expect(isDocsPath(path)).toBe(true);
    }
    for (const path of ['README.md', 'CLAUDE.md', 'bible.md', 'CHANGELOG.MD']) {
      expect(isDocsPath(path)).toBe(true);
    }
  });

  it('rejects code, config and workflows', () => {
    for (const path of [
      'apps/client/src/main.ts',
      'package.json',
      'pnpm-lock.yaml',
      '.github/workflows/ci.yml',
      'tools/ci/src/ci-scope.mjs',
    ]) {
      expect(isDocsPath(path)).toBe(false);
    }
  });

  it('rejects Markdown that code or tests read', () => {
    for (const path of DOCS_READ_BY_CODE) expect(isDocsPath(path)).toBe(false);
    expect(isDocsPath('ASSETS.md')).toBe(false);
    expect(isDocsPath('docs/design/chihuahuas.md')).toBe(false);
  });

  it('rejects Markdown inside packages and tools', () => {
    expect(isDocsPath('tools/demo-video/README.md')).toBe(false);
    expect(isDocsPath('assets-src/README.md')).toBe(false);
  });
});

describe('isDocsOnly', () => {
  it('is true only when every file is docs', () => {
    expect(isDocsOnly(['docs/ci.md', 'README.md'])).toBe(true);
    expect(isDocsOnly(['docs/ci.md', 'apps/client/src/main.ts'])).toBe(false);
  });

  it('treats an empty diff as not docs-only', () => {
    expect(isDocsOnly([])).toBe(false);
  });
});

describe('ciScope', () => {
  it('runs only the docs check for a docs-only pull request', () => {
    expect(ciScope({ event: 'pull_request', files: ['docs/ci.md'] })).toEqual({
      full: false,
      docsOnly: true,
    });
  });

  it('runs the full suite for a pull request that changes code', () => {
    expect(
      ciScope({ event: 'pull_request', files: ['docs/ci.md', 'apps/server/src/a.ts'] }).full,
    ).toBe(true);
  });

  it('runs the full suite on main, whatever changed', () => {
    expect(ciScope({ event: 'push', files: ['docs/ci.md'] }).full).toBe(true);
  });

  it('runs the full suite when the diff could not be read', () => {
    expect(ciScope({ event: 'pull_request', files: null }).full).toBe(true);
  });
});
