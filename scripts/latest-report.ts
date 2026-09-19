/**
 * Latest run report — `npm run report`.
 *
 * Prints where the most recent run report lives and a quick readout of it, so an operator can
 * answer "what happened last time?" without opening the dashboard or hunting through artifacts.
 *
 * A missing manifest is reported as a statement, not a failure: no run yet is a fact, not an
 * error. A present-but-unreadable manifest is reported loudly (exit 2) because evidence that
 * cannot be read must not be silently ignored. The same completeness and coverage rules the
 * history gate uses are applied, so the terminal and the dashboard cannot disagree about whether
 * the latest run was green.
 *
 * Exit codes: 0 = printed; 2 = the latest manifest exists but could not be read (corruption).
 */

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findRunCompletenessDefect, findRunCoverageDefect, type RunManifest } from '../reporting/manifest.ts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST_PATH = join(REPO_ROOT, 'artifacts', 'run-manifest.json');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isRunManifest(value: unknown): value is RunManifest {
  if (!isRecord(value)) return false;
  if (!isRecord(value.run) || typeof value.run.runId !== 'string' || value.run.runId === '') return false;
  if (!Array.isArray(value.tests)) return false;
  if (!isRecord(value.totals)) return false;
  return true;
}

type ReadManifest = { kind: 'missing' } | { kind: 'malformed' } | { kind: 'ok'; manifest: RunManifest };

function readManifest(): ReadManifest {
  let raw: string;
  try {
    raw = readFileSync(MANIFEST_PATH, 'utf8');
  } catch {
    return { kind: 'missing' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { kind: 'malformed' };
  }
  if (!isRunManifest(parsed)) {
    return { kind: 'malformed' };
  }
  return { kind: 'ok', manifest: parsed };
}

function main(): number {
  const read = readManifest();
  if (read.kind === 'missing') {
    process.stdout.write('no run recorded yet — run "npm run qa:all" (or "npm run qa:smoke") first.\n');
    return 0;
  }
  if (read.kind === 'malformed') {
    process.stderr.write(`latest run report could not be read: ${MANIFEST_PATH} is malformed or corrupted.\n`);
    return 2;
  }
  const manifest = read.manifest;

  const run = manifest.run;
  const target = manifest.target;
  const totals = manifest.totals;
  const setup = manifest.setup.totals;
  const completeness = findRunCompletenessDefect(manifest);
  const coverageGap = findRunCoverageDefect(manifest);

  const lines: string[] = [
    '',
    '=== LATEST RUN REPORT ===',
    '',
    `  file        : artifacts/run-manifest.json`,
    `  run id      : ${run.runId}`,
    `  started     : ${run.startedAt}`,
    `  duration    : ${run.durationMs} ms`,
    `  status      : ${run.status}`,
    `  environment : ${target.environment} (${target.safetyClass})`,
    `  base URL    : ${target.baseUrlHost}`,
    `  totals      : ${totals.passed} passed, ${totals.failed} failed, ${totals.timedOut} timed out, ${totals.skipped} skipped`,
    `  flaky       : ${totals.flaky} (passed after a retry)`,
    `  setup       : ${setup.passed}/${setup.total} passed`,
    `  policy      : ${manifest.policyViolations.length} violation(s)`,
  ];
  if (completeness !== null) lines.push(`  complete    : NO — ${completeness}`);
  if (coverageGap !== null) lines.push(`  coverage    : NO — ${coverageGap}`);
  if (completeness === null && coverageGap === null) lines.push('  complete    : yes (every intended test reported and coverage reconciles with the plan)');
  lines.push('', '  open the dashboard with "npm run dashboard".', '');

  process.stdout.write(lines.join('\n'));
  return 0;
}

process.exitCode = main();