import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateIndex, isIndexCurrent } from '../scripts/content-index';
import { formatIssue } from '../src/registry';
import { loadGameContent, validateGameContent } from '../src/game-content';

describe('game content', () => {
  // This is the `pnpm content:validate` check, run as part of `pnpm test` in CI.
  it('has no schema, ID or reference problems', () => {
    expect(validateGameContent().map(formatIssue)).toEqual([]);
    expect(() => loadGameContent()).not.toThrow();
  });

  it('has an up-to-date generated index (run `pnpm content:index`)', () => {
    expect(isIndexCurrent()).toBe(true);
  });
});

describe('generateIndex', () => {
  it('imports every type and definition file, sorted, skipping tests', () => {
    const root = mkdtempSync(join(tmpdir(), 'fch-content-'));
    mkdirSync(join(root, 'src', 'types'), { recursive: true });
    mkdirSync(join(root, 'src', 'defs', 'item'), { recursive: true });
    writeFileSync(join(root, 'src', 'types', 'item.ts'), '');
    writeFileSync(join(root, 'src', 'types', 'item.test.ts'), '');
    writeFileSync(join(root, 'src', 'defs', 'item', 'torch.ts'), '');
    writeFileSync(join(root, 'src', 'defs', 'item', 'stick.ts'), '');
    const out = generateIndex(root);
    expect(out).toContain("import type0 from '../types/item';");
    expect(out).not.toContain('item.test');
    expect(out.indexOf('defs/item/stick')).toBeLessThan(out.indexOf('defs/item/torch'));
    expect(out).toContain('  def1,');
  });

  it('handles a package with no content directories', () => {
    const root = mkdtempSync(join(tmpdir(), 'fch-content-empty-'));
    expect(generateIndex(root)).toContain('CONTENT_TYPES');
  });
});
