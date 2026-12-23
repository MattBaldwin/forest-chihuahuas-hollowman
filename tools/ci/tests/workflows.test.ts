/**
 * Actions budget guards (#224, docs/ci.md, ADR 0051). GitHub disabled Actions on the owner's
 * account after a burst of runs from temporary workflows, so the set of workflow files is fixed,
 * and the rules that keep each push cheap are checked here rather than trusted to review.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const WORKFLOWS = join(REPO, '.github', 'workflows');

/**
 * The only workflow files allowed. Adding one needs a discussion issue a human approves first:
 * never a temporary workflow, a bisect workflow, or CI used as spare compute.
 */
const ALLOWED_WORKFLOWS = ['ci.yml', 'deploy.yml', 'preview-pages.yml'];

const read = (file: string) => readFileSync(join(WORKFLOWS, file), 'utf8');

/** The text of one top-level job (`  name:` under `jobs:`) up to the next job. */
function jobBlock(workflow: string, job: string): string {
  const jobs = workflow.slice(workflow.indexOf('\njobs:\n'));
  const start = jobs.indexOf(`\n  ${job}:\n`);
  if (start < 0) throw new Error(`no job ${job}`);
  const rest = jobs.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[A-Za-z_][\w-]*:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

/** The text of one trigger (`  name:` under `on:`) up to the next trigger. */
function triggerBlock(workflow: string, trigger: string): string | null {
  const section = workflow.slice(workflow.indexOf('\non:\n') + 1);
  const end = section.slice(1).search(/\n[A-Za-z]/);
  const body = end < 0 ? section : section.slice(0, end + 1);
  const start = body.indexOf(`\n  ${trigger}:`);
  if (start < 0) return null;
  const rest = body.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[A-Za-z_]/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

const DRAFT_GUARD = '!github.event.pull_request.draft';
const DRAFT_GUARD_CI = "!(github.event_name == 'pull_request' && github.event.pull_request.draft)";

describe('workflow allowlist', () => {
  it('has only the allowlisted workflow files', () => {
    expect(readdirSync(WORKFLOWS).sort()).toEqual([...ALLOWED_WORKFLOWS].sort());
  });

  it('runs push-triggered workflows on main only (no throwaway branches as CI compute)', () => {
    for (const file of ALLOWED_WORKFLOWS) {
      const push = triggerBlock(read(file), 'push');
      expect(push, file).not.toBeNull();
      expect(push, file).toMatch(/branches: \[main\]/);
    }
  });
});

describe('ci.yml budget', () => {
  const ci = read('ci.yml');

  it('starts the heavy jobs when a draft is marked ready', () => {
    expect(triggerBlock(ci, 'pull_request')).toContain('ready_for_review');
  });

  it('always runs verify (lint, typecheck, test, build) as the one job every run reports', () => {
    const verify = jobBlock(ci, 'verify');
    expect(verify).not.toMatch(/\n {4}if:/);
    for (const step of ['pnpm lint', 'pnpm typecheck', 'pnpm test', 'pnpm build']) {
      expect(verify).toContain(step);
    }
    expect(verify).toContain('node tools/ci/src/ci-scope.mjs');
  });

  /** Every job in ci.yml: the two-space keys under `jobs:`. */
  const jobs = [...ci.slice(ci.indexOf('\njobs:\n')).matchAll(/\n {2}([A-Za-z_][\w-]*):\n/g)].map(
    (m) => m[1]!,
  );

  it('has the jobs this file gates (a new job needs a row in docs/ci.md and a gate)', () => {
    expect(jobs.sort()).toEqual(['docker', 'e2e', 'perf', 'verify', 'webkit']);
  });

  it.each(jobs.filter((job) => job !== 'verify'))(
    'gates %s on verify, the full scope and a ready PR',
    (job) => {
      const block = jobBlock(ci, job);
      expect(block).toContain('needs: verify');
      expect(block).toContain("needs.verify.outputs.full == 'true'");
      expect(block).toContain(DRAFT_GUARD_CI);
    },
  );
});

describe('preview-pages.yml budget', () => {
  const preview = read('preview-pages.yml');

  it('builds pull requests only once they are ready', () => {
    expect(triggerBlock(preview, 'pull_request')).toContain('ready_for_review');
    expect(jobBlock(preview, 'build')).toContain(DRAFT_GUARD);
  });

  it('still deploys every push to main', () => {
    expect(triggerBlock(preview, 'push')).toMatch(/branches: \[main\]/);
    expect(jobBlock(preview, 'deploy')).toContain("github.ref == 'refs/heads/main'");
  });
});

describe('deploy.yml budget', () => {
  const deploy = read('deploy.yml');

  it('runs on pull requests only for deploy-relevant paths', () => {
    const pr = triggerBlock(deploy, 'pull_request') ?? '';
    expect(pr).toContain('paths:');
    for (const path of ['infra/**', 'apps/server/**', '.github/workflows/deploy.yml']) {
      expect(pr).toContain(path);
    }
    expect(pr).toContain('ready_for_review');
  });

  it('runs the PR smoke test only once the pull request is ready', () => {
    expect(jobBlock(deploy, 'smoke')).toContain(DRAFT_GUARD);
  });
});
