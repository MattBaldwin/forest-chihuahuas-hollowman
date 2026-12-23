// @ts-check
/**
 * CI scope (#224, ADR 0051): decides whether a CI run needs the full suite or only the
 * lightweight docs check.
 *
 * It is plain JavaScript with no dependencies on purpose: ci.yml runs it on the runner's own Node
 * right after checkout, before anything is installed.
 *
 *   node tools/ci/src/ci-scope.mjs
 *
 * On a pull request it lists the files the PR changes (the checkout is the PR's merge commit with
 * `fetch-depth: 2`, so `HEAD^1` is the base branch and `HEAD^1..HEAD` is exactly the PR's diff)
 * and writes `full=true|false` and `docs_only=true|false` to `$GITHUB_OUTPUT`. Any other event, or
 * any doubt (no parent commit, an empty diff), means the full suite.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

/**
 * Markdown files that code or tests read, so changing one must run the full suite:
 * `pnpm assets:check` and the audio-library tests read ASSETS.md, and a content test checks that
 * the generated chihuahua roster doc is current.
 */
export const DOCS_READ_BY_CODE = ['ASSETS.md', 'docs/design/chihuahuas.md'];

/**
 * True for a path that only documentation lives at: anything under `docs/`, or a Markdown file at
 * the repository root, except the files in {@link DOCS_READ_BY_CODE}. Markdown inside a package
 * (a README next to code, a fixture) is not docs-only: tests may read it.
 *
 * @param {string} path a repository-relative path with `/` separators
 */
export function isDocsPath(path) {
  if (DOCS_READ_BY_CODE.includes(path)) return false;
  if (path.startsWith('docs/')) return true;
  return !path.includes('/') && path.toLowerCase().endsWith('.md');
}

/**
 * True when every changed file is documentation. An empty list is not docs-only: with nothing to
 * go on, run everything.
 *
 * @param {readonly string[]} files
 */
export function isDocsOnly(files) {
  return files.length > 0 && files.every(isDocsPath);
}

/**
 * The scope for one CI run.
 *
 * @param {{ event: string; files: readonly string[] | null }} input `files` is null when the
 *   diff could not be read
 * @returns {{ full: boolean; docsOnly: boolean }}
 */
export function ciScope({ event, files }) {
  const docsOnly = event === 'pull_request' && files !== null && isDocsOnly(files);
  return { full: !docsOnly, docsOnly };
}

/** @returns {string[] | null} the files the checked-out merge commit changes, or null */
function changedFiles() {
  try {
    const out = execFileSync('git', ['diff', '--name-only', '-z', 'HEAD^1', 'HEAD'], {
      encoding: 'utf8',
    });
    return out.split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

function main() {
  const event = process.env.GITHUB_EVENT_NAME ?? '';
  const files = event === 'pull_request' ? changedFiles() : null;
  const { full, docsOnly } = ciScope({ event, files });
  const summary =
    `CI scope: **${full ? 'full suite' : 'docs only'}** (event \`${event || 'none'}\`, ` +
    `${files === null ? 'diff not used' : `${files.length} changed file(s)`}).`;
  process.stdout.write(`${summary}\n`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `full=${full}\ndocs_only=${docsOnly}\n`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
