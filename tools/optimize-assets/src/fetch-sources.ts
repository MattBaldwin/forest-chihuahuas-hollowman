/** pnpm assets:fetch — download third-party asset sources listed in assets-src/sources.json. */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

interface SourceEntry {
  path: string;
  url: string;
  sha256: string;
}

const root = fileURLToPath(new URL('../../../assets-src/', import.meta.url));
const entries = JSON.parse(await readFile(join(root, 'sources.json'), 'utf8')) as SourceEntry[];
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

let failed = false;
for (const entry of entries) {
  const target = join(root, entry.path);
  if (existsSync(target) && sha(await readFile(target)) === entry.sha256) {
    console.log(`ok       ${entry.path}`);
    continue;
  }
  const res = await fetch(entry.url);
  if (!res.ok) {
    console.error(`FAILED   ${entry.path}: HTTP ${res.status}`);
    failed = true;
    continue;
  }
  const body = new Uint8Array(await res.arrayBuffer());
  if (sha(body) !== entry.sha256) {
    console.error(`FAILED   ${entry.path}: SHA-256 mismatch`);
    failed = true;
    continue;
  }
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, body);
  console.log(`fetched  ${entry.path}`);
}
if (failed) process.exit(1);
