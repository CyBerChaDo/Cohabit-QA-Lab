#!/usr/bin/env node
/**
 * perf:real-data — advisory wall-clock benchmarks over the QA Lab's own reporting operations,
 * measured against the CURRENT REAL local data population.
 *
 * Phase 11 Build 2 (C2): times five read-only reporting operations on real, locally recorded data —
 * history store load + report, trend points, failure clustering over the run-manifest + history,
 * metrics-store validation + alert evaluation over the real rules, and the verify CLI as an
 * end-to-end subprocess (advisory: it measures git + static scan + verification overhead, not an
 * analytics engine). Inputs are the actual current artifacts/metrics/rules — nothing is fabricated,
 * and nothing is written except the evidence record under artifacts/perf/.
 *
 * The verdicts are advisory ratio-based regression signals, never absolute performance guarantees:
 * the command exits 0 by default and prints verdicts. `--baseline=<path>` compares medians against
 * a previous real-data evidence record at the common size, but ONLY when both records measured the
 * SAME dataset population (matching dataset fingerprint); on mismatched data it prints
 * "dataset differs — skipped" and never manufactures a verdict. `--fail-on-regression` is an
 * opt-in gate: exit 1 when a returned comparison verdict is a regression.
 *
 * Safety: the script is read-only against the Lab's data — it never references the history write
 * boundary (recordRunToHistory / defaultHistoryStore / HISTORY_STORE_DIR), never writes a history,
 * metrics or failures store, and cannot mutate source data. Absent or empty required real-data
 * inputs fail loudly with a non-zero exit.
 *
 * Usage:
 *   npm run perf:real-data                                        # measure + write evidence (advisory, exit 0)
 *   npm run perf:real-data -- --baseline=artifacts/perf/evidence-real-<stamp>.json
 *   npm run perf:real-data -- --fail-on-regression
 *
 * Exit: 0 on a successful advisory measure; 1 when a required input is missing/empty/corrupt, the
 * evidence cannot be built, the baseline cannot be read, or (with --fail-on-regression) any
 * returned comparison verdict is a regression.
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { cpus as cpuCount, hostname, platform, arch } from 'node:os';
import { performance } from 'node:perf_hooks';
import { ARTIFACTS_ROOT } from '../configuration/artifacts.ts';
import { historyStoreForMaintenance } from '../reporting/history-boundary.ts';
import { buildHistoryReport, type HistoryEntry } from '../reporting/history.ts';
import { buildTrendPoints } from '../reporting/trend.ts';
import { clusterAllManifests } from '../reporting/failures.ts';
import { MetricsStore, type MetricsRecord } from '../reporting/metrics.ts';
import { evaluateAlertRules, normalizeRules, type MetricsAlertRule } from '../reporting/metrics-alerts.ts';
import { PerfError, compareToBaseline, buildPerfEvidence, PERF_EVIDENCE_SCHEMA_VERSION, type PerfEnvironment, type PerfEvidence } from '../reporting/performance.ts';
import {
  REAL_DATA_RATIO_LIMIT,
  REAL_DATA_READS,
  buildRealDataMetricInputs,
  decideBaselineMode,
  fingerprintDataset,
  type RealDataMetricId,
  type RealDataSetInfo,
} from '../reporting/perf-real-data.ts';

const REPO_ROOT = process.cwd();
const PERF_DIR = join(ARTIFACTS_ROOT, 'perf');
const HISTORY_DIR = join(REPO_ROOT, 'artifacts', 'history');
const MANIFEST_PATH = join(REPO_ROOT, 'artifacts', 'run-manifest.json');
const METRICS_DIR = join(REPO_ROOT, 'reporting', 'metrics');
const RULES_PATH = join(METRICS_DIR, 'rules.json');
const VERIFY_SCRIPT = join(REPO_ROOT, 'scripts', 'verify-catalog.ts');

function die(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function runningCommit(): string | null {
  const result = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8', timeout: 2_000 });
  if (result.error || result.status !== 0) return null;
  const value = (result.stdout ?? '').trim();
  return value === '' ? null : value;
}

function environmentFingerprint(dataset: string): PerfEnvironment {
  const host = hostname();
  return {
    node: process.version,
    platform: platform(),
    arch: arch(),
    cpus: Math.max(1, cpuCount().length),
    commit: runningCommit(),
    host: host === '' ? '(unknown)' : host,
    dataset,
  };
}

interface ReadRunManifest {
  raw: unknown;
  runId: string;
  tests: readonly unknown[];
}

function readRunManifest(): ReadRunManifest {
  let rawText: string;
  try {
    rawText = readFileSync(MANIFEST_PATH, 'utf8');
  } catch {
    die(`perf:real-data failed — ${MANIFEST_PATH} is missing; run "npm run qa:all" (or "npm run qa:smoke") first so real data exists`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    die(`perf:real-data failed — ${MANIFEST_PATH} is not valid JSON`);
  }
  const manifest = raw as { run?: { runId?: unknown }; tests?: unknown };
  const runId = manifest.run?.runId;
  if (typeof runId !== 'string' || runId.trim() === '') {
    die(`perf:real-data failed — ${MANIFEST_PATH} has no run id; refusing to measure an invalid real-data input`);
  }
  if (!Array.isArray(manifest.tests)) {
    die(`perf:real-data failed — ${MANIFEST_PATH} has no tests array; refusing to measure an invalid real-data input`);
  }
  return { raw, runId, tests: manifest.tests };
}

/** One warm-up call, then the pinned number of wall-clock reads. */
function timeOperation(fn: () => unknown): number[] {
  fn();
  const samples: number[] = [];
  for (let index = 0; index < REAL_DATA_READS; index++) {
    const start = performance.now();
    fn();
    const end = performance.now();
    samples.push(end - start);
  }
  return samples;
}

function timeVerifyCli(): number[] {
  spawnSync('node', [VERIFY_SCRIPT], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 120_000, cwd: REPO_ROOT });
  const samples: number[] = [];
  for (let index = 0; index < REAL_DATA_READS; index++) {
    const start = performance.now();
    spawnSync('node', [VERIFY_SCRIPT], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 120_000, cwd: REPO_ROOT });
    const end = performance.now();
    samples.push(end - start);
  }
  return samples;
}

interface ParsedArgs {
  baselinePath: string | null;
  failOnRegression: boolean;
}

function parseArgs(args: readonly string[]): ParsedArgs {
  const BASELINE_PREFIX = '--baseline=';
  let baselinePath: string | null = null;
  for (const arg of args) {
    if (arg.startsWith(BASELINE_PREFIX)) {
      baselinePath = arg.slice(BASELINE_PREFIX.length);
      continue;
    }
    if (arg === '--fail-on-regression') continue;
    die(`perf:real-data: unknown argument "${arg}"; the only supported options are --baseline=<path> and --fail-on-regression`);
  }
  if (baselinePath !== null && baselinePath.trim() === '') {
    die('perf:real-data: --baseline= requires a path to a previous real-data evidence file');
  }
  return { baselinePath, failOnRegression: args.includes('--fail-on-regression') };
}

/** Validate the metrics store, then return its record count and the real rule set. */
function readLatestMetricsState(): { recordCount: number; rules: MetricsAlertRule[] } {
  const metricsStore = new MetricsStore(METRICS_DIR);
  const storeFailures = metricsStore.validateStore();
  if (storeFailures.length > 0) {
    die(`perf:real-data failed — corrupt metrics store:\n${storeFailures.join('\n')}`);
  }
  const records = metricsStore.loadRecords();
  if (records.length === 0) {
    die('perf:real-data failed — the metrics store has no records; there is no real metrics data to measure');
  }
  let rulesRaw: unknown;
  try {
    rulesRaw = JSON.parse(readFileSync(RULES_PATH, 'utf8'));
  } catch {
    die(`perf:real-data failed — ${RULES_PATH} is missing or not valid JSON`);
  }
  return { recordCount: records.length, rules: normalizeRules(rulesRaw).rules };
}

function compareAgainstBaseline(evidence: PerfEvidence, baselinePath: string, dataset: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(baselinePath, 'utf8'));
  } catch {
    die(`perf:real-data: baseline file "${baselinePath}" could not be read as JSON`);
  }
  const baseline = parsed as {
    schemaVersion?: unknown;
    environment?: { dataset?: unknown };
    metrics?: Array<{ metricId?: unknown; sizes?: unknown; results?: Array<{ medianMs?: unknown }> }>;
  };
  if (baseline === null || typeof baseline !== 'object') {
    die(`perf:real-data: baseline file "${baselinePath}" is not an evidence record`);
  }
  if (baseline.schemaVersion !== PERF_EVIDENCE_SCHEMA_VERSION) {
    die(`perf:real-data: baseline schemaVersion is ${String(baseline.schemaVersion)}, expected ${PERF_EVIDENCE_SCHEMA_VERSION}`);
  }
  if (!Array.isArray(baseline.metrics)) {
    die(`perf:real-data: baseline file "${baselinePath}" has no metrics array`);
  }
  const baselineDataset = typeof baseline.environment?.dataset === 'string' ? baseline.environment.dataset : null;

  process.stdout.write(`perf:real-data — baseline comparison against ${baselinePath}\n`);
  if (decideBaselineMode(dataset, baselineDataset) === 'dataset-differs') {
    process.stdout.write(`  dataset differs — skipped\n`);
    if (baselineDataset === null) {
      process.stdout.write('  (the baseline evidence carries no dataset fingerprint; comparisons are only meaningful on identical real-data populations)\n');
    } else {
      process.stdout.write(`  (current dataset ${dataset} vs baseline dataset ${baselineDataset}; refusing an unproven comparison)\n`);
    }
    return false;
  }

  let regression = false;
  for (const metric of evidence.metrics) {
    const base = baseline.metrics.find((candidate) => candidate.metricId === metric.metricId);
    if (base === undefined) {
      process.stdout.write(`  ${metric.metricId}: not present in the baseline, skipped\n`);
      continue;
    }
    const baseSizes = Array.isArray(base.sizes) ? base.sizes : [];
    const commonIndex = baseSizes.indexOf(1);
    if (commonIndex < 0) {
      process.stdout.write(`  ${metric.metricId}: no common size with the baseline, skipped\n`);
      continue;
    }
    const current = metric.results[0];
    const baseSummary = Array.isArray(base.results) ? base.results[commonIndex] : undefined;
    const baselineMedian = baseSummary?.medianMs;
    if (current === undefined || typeof baselineMedian !== 'number') {
      process.stdout.write(`  ${metric.metricId}: baseline lacks a summary at the common size, skipped\n`);
      continue;
    }
    const verdict = compareToBaseline(current.medianMs, baselineMedian, REAL_DATA_RATIO_LIMIT);
    const ratio = verdict.ratio === null ? '-' : verdict.ratio.toFixed(3);
    process.stdout.write(
      `  ${metric.metricId} size=1 medianMs=${current.medianMs.toFixed(3)} ` +
        `baselineMs=${baselineMedian.toFixed(3)} ratio=${ratio} verdict=${verdict.kind}\n`,
    );
    if (verdict.kind === 'regression') regression = true;
  }
  return regression;
}

function main(): number {
  const { baselinePath, failOnRegression } = parseArgs(process.argv.slice(2));

  // Required real-data inputs must exist and be healthy; absent/empty/corrupt input fails loudly
  // and nothing is fabricated in its place.
  const historyEntries: HistoryEntry[] = historyStoreForMaintenance(HISTORY_DIR).loadHistory();
  if (historyEntries.length === 0) {
    die(`perf:real-data failed — no real run history recorded yet in ${HISTORY_DIR}; run "npm run qa:all" first`);
  }
  const manifest = readRunManifest();
  const { recordCount, rules } = readLatestMetricsState();

  const info: RealDataSetInfo = {
    historyEntries: historyEntries.length,
    runManifestTests: manifest.tests.length,
    metricsRecords: recordCount,
    alertRules: rules.length,
  };
  const dataset = fingerprintDataset(info);
  const environment = environmentFingerprint(dataset);

  const latestMetricsState = (): MetricsRecord => {
    const store = new MetricsStore(METRICS_DIR);
    const failures = store.validateStore();
    if (failures.length > 0) {
      die(`perf:real-data failed during measurement — corrupt metrics store:\n${failures.join('\n')}`);
    }
    const loaded = store.loadRecords();
    const current = loaded[loaded.length - 1];
    if (current === undefined) {
      die('perf:real-data failed during measurement — no latest metrics record available');
    }
    return current;
  };

  const samplesByMetricId: Record<RealDataMetricId, number[]> = {
    'history-report': timeOperation(() => buildHistoryReport(historyStoreForMaintenance(HISTORY_DIR).loadHistory())),
    'trend-points': timeOperation(() => buildTrendPoints(historyEntries)),
    'failure-clustering': timeOperation(() => clusterAllManifests(manifest.raw, manifest.runId, HISTORY_DIR)),
    'metrics-alerts': timeOperation(() => evaluateAlertRules(latestMetricsState(), rules)),
    verify: timeVerifyCli(),
  };

  const recordedAt = new Date().toISOString();
  let evidence: PerfEvidence;
  try {
    evidence = buildPerfEvidence({
      recordedAt,
      environment,
      metrics: buildRealDataMetricInputs(samplesByMetricId),
    });
  } catch (error) {
    if (error instanceof PerfError) die(`perf:real-data failed — ${error.message}`);
    throw error;
  }

  const stamp = recordedAt.replace(/[:.]/g, '-');
  const evidencePath = join(PERF_DIR, `evidence-real-${stamp}.json`);
  mkdirSync(PERF_DIR, { recursive: true });
  writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');

  const env = evidence.environment;
  process.stdout.write(
    [
      'perf:real-data — real-data reporting benchmarks (Phase 11 Build 2, C2)',
      `Environment: node ${env.node} ${env.platform}/${env.arch} ${env.cpus} cpu(s) host=${env.host} commit=${env.commit ?? '(unknown)'}`,
      `Dataset: history entries=${info.historyEntries} run-manifest tests=${info.runManifestTests} metrics records=${info.metricsRecords} alert rules=${info.alertRules} fingerprint=${env.dataset}`,
      `Recorded: ${evidence.recordedAt}`,
      '',
    ].join('\n') + '\n',
  );

  for (const metric of evidence.metrics) {
    const summary = metric.results[0];
    const verdict = metric.verdicts[0];
    if (summary === undefined || verdict === undefined) continue;
    const ratio = verdict.ratio === null ? '-' : verdict.ratio.toFixed(3);
    process.stdout.write(
      `  ${metric.metricId} size=1 medianMs=${summary.medianMs.toFixed(3)} ` +
        `p95Ms=${summary.p95Ms.toFixed(3)} maxMs=${summary.maxMs.toFixed(3)} verdict=${verdict.kind} ratio=${ratio}\n`,
    );
  }

  let regression = false;
  if (baselinePath !== null) {
    regression = compareAgainstBaseline(evidence, baselinePath, dataset);
  }

  process.stdout.write(
    `\nSummary: ${evidence.metrics.length} metric(s) over real data, ` +
      `${evidence.metrics.filter((metric) => metric.flagged).length} flagged; ` +
      `evidence written to ${evidencePath}\n`,
  );

  if (regression && failOnRegression) {
    process.stdout.write('perf:real-data — regression detected against the matching baseline; exiting 1\n');
    return 1;
  }
  process.stdout.write('perf:real-data — advisory verdicts; exit 0\n');
  return 0;
}

process.exitCode = main();