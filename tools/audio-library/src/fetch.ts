/**
 * pnpm audio:fetch — download every recording in SOURCES into `_source/` and verify its SHA-256.
 * The files are untrusted data: they are only ever decoded by ffmpeg, never executed.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { SOURCES } from './library';
import { SOURCE_DIR, sourcePath } from './paths';

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

await mkdir(SOURCE_DIR, { recursive: true });
let failed = false;
for (const source of Object.values(SOURCES)) {
  const target = sourcePath(source);
  if (existsSync(target) && sha(await readFile(target)) === source.sha256) {
    console.log(`ok       ${source.id} ${source.title}`);
    continue;
  }
  const res = await fetch(source.url);
  if (!res.ok) {
    console.error(`FAILED   ${source.id}: HTTP ${res.status} from ${source.url}`);
    failed = true;
    continue;
  }
  const body = new Uint8Array(await res.arrayBuffer());
  if (sha(body) !== source.sha256) {
    console.error(`FAILED   ${source.id}: SHA-256 mismatch for ${source.url}`);
    failed = true;
    continue;
  }
  await writeFile(target, body);
  console.log(`fetched  ${source.id} ${source.title}`);
}
if (failed) process.exit(1);
