import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Source } from './library';

export const TOOL_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const REPO_ROOT = resolve(TOOL_ROOT, '../..');
/** Downloaded source recordings (git-ignored; `pnpm audio:fetch` restores them). */
export const SOURCE_DIR = join(TOOL_ROOT, '_source');
/** Scratch renders and the listening page (git-ignored). */
export const OUT_DIR = join(TOOL_ROOT, 'out');
export const PUBLIC_DIR = join(REPO_ROOT, 'apps/client/public');
export const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';

export const sourcePath = (source: Source) => join(SOURCE_DIR, `freesound-${source.id}.mp3`);
