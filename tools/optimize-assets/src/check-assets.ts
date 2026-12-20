/**
 * pnpm assets:check — every file under apps/client/public/assets must appear in
 * the ASSETS.md table (bible Non-Negotiable #12), and every model and texture must be
 * within its texture budget with no Draco (`texture-budget.ts`, #161). Exits 1 otherwise.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAssetTextures } from './texture-budget';

export async function listFiles(dir: string): Promise<string[]> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const entry of entries.sort()) {
    const full = join(dir, entry);
    if ((await stat(full)).isDirectory()) out.push(...(await listFiles(full)));
    else out.push(full);
  }
  return out;
}

/** Paths (relative to public/, e.g. `assets/core/models/lantern.glb`) found in ASSETS.md table rows. */
export function listedPaths(markdown: string): Set<string> {
  const listed = new Set<string>();
  for (const line of markdown.split('\n')) {
    if (!line.trimStart().startsWith('|')) continue;
    for (const match of line.matchAll(/`([^`]+)`/g))
      listed.add((match[1] as string).replace(/^\/+/, ''));
  }
  return listed;
}

export function unlistedFiles(files: readonly string[], markdown: string): string[] {
  const listed = listedPaths(markdown);
  return files.filter((f) => !listed.has(f));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const repo = fileURLToPath(new URL('../../../', import.meta.url));
  const publicDir = join(repo, 'apps/client/public');
  const files = (await listFiles(join(publicDir, 'assets'))).map((f) =>
    relative(publicDir, f).split(sep).join('/'),
  );
  const missing = unlistedFiles(files, await readFile(join(repo, 'ASSETS.md'), 'utf8'));
  if (missing.length) {
    console.error('These asset files are not listed in ASSETS.md (source, author, license, URL):');
    for (const m of missing) console.error(`  ${m}`);
  }
  const overBudget: string[] = [];
  for (const file of files) {
    const bytes = new Uint8Array(await readFile(join(publicDir, file)));
    overBudget.push(...checkAssetTextures(file.replace(/^assets\//, ''), bytes));
  }
  if (overBudget.length) {
    console.error('Over the texture budget (tools/optimize-assets/src/texture-budget.ts):');
    for (const p of overBudget) console.error(`  ${p}`);
  }
  if (missing.length || overBudget.length) process.exit(1);
  console.log(
    `ASSETS.md lists all ${files.length} asset file(s); every model and texture is within its texture budget.`,
  );
}
