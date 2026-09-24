#!/usr/bin/env node
/**
 * perf:measure — synthetic performance benchmarks over the QA Lab's own engines.
 *
 * Phase 11 Build 1 (C1): measures a fixed set of pure analytics engines on
 * deterministic in-process synthetic inputs at several input sizes, derives
 * median/p95-based summaries and cross-size regression verdicts via the pure
 * engine (reporting/performance.ts, pinned by PERF-001/PERF-002), and writes a
 * schema-versioned evidence record under artifacts/perf/.
 *
 * What is measured: the QA Lab's own machinery only. The target is never a
 * browser, a server or any external application; nothing here claims anything
 * about Cohabit. Inputs are generated in-process (no files are written except the
 * evidence JSON) and no analytics store, metrics record or history is touched.
 *
 * The verdicts are advisory ratio-based regression signals, not absolute
 * performance guarantees. The command exits 1 only when an evident
 * super-linear blowup is detected across the synthetic sizes, when an optional
 * `--baseline <path>` comparison flags a regression, or when the evidence cannot
 * be built. It is on-demand like failures:cluster and is not part of npm run ci.
 *
 * Usage:
 *   npm run perf:measure                      # measure + write evidence
 *   npm run perf:measure -- --baseline=artifacts/perf/evidence-<stamp>.json
 *
 * Exit: 0 on success with nominal verdicts; 1 on a regression signal or on invalid evidence.
 */

import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { cpus as cpuCount, hostname, platform, arch } from 'node:os';
import { performance } from 'node:perf_hooks';
import { ARTIFACTS_ROOT } from '../configuration/artifacts.ts';
import { buildFailureRecurrence } from '../reporting/failure-recurrence.ts';
import {
  FAILURES_STORE_SCHEMA_VERSION,
  clusterRunManifest,
  type FailureCluster,
  type FailureRunRecord,
} from '../reporting/failures.ts';
import { buildMetricsRecord, type MetricsRecord } from '../reporting/metrics.ts';
import { evaluateAlertRules, type MetricsAlertRule } from '../reporting/metrics-alerts.ts';
import {
  PERF_EVIDENCE_SCHEMA_VERSION,
  DEFAULT_RATIO_LIMIT,
  buildPerfEvidence,
  compareToBaseline,
  PerfError,
  type PerfEnvironment,
  type PerfEvidence,
  type PerfMetricInput,
} from '../reporting/performance.ts';

const PERF_DIR = join(ARTIFACTS_ROOT, 'perf');
const REPEATS = 5;
const SYNTHETIC_RUN_ID = 'sync-run-000001';

function die(msg: string): never {
  process.stderr.write(`${msg}\n`);
  process.exit(1);
}

function runningCommit(): string | null {
  const result = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8', timeout: 2_000 });
  if (result.error || result.status !== 0) return null;
  const value = (result.stdout ?? '').trim();
  return value === '' ? null : value;
}

function environmentFingerprint(): PerfEnvironment {
  const host = hostname();
  return {
    node: process.version,
    platform: platform(),
    arch: arch(),
    cpus: Math.max(1, cpuCount().length),
    commit: runningCommit(),
    host: host === '' ? '(unknown)' : host,
  };
}

function buildRecurrenceRecords(size: number): FailureRunRecord[] {
  const records: FailureRunRecord[] = [];
  for (let recordIndex = 0; recordIndex < size; recordIndex++) {
    const runId = `sync-run-${String(recordIndex).padStart(6, '0')}`;
    const clusters: FailureCluster[] = [];
    for (let clusterIndex = 0; clusterIndex < 3; clusterIndex++) {
      const signature =
        `synthetic recurrence signature for run ${recordIndex} cluster ${clusterIndex} ` +
        `(key ${recordIndex % 17} / ${clusterIndex})`;
      clusters.push({
        clusterId: `PERF-C-${recordIndex}-${clusterIndex}`,
        signature,
        catalogId: 'PERF-001',
        failureClass: 'assertion',
        affectedTests: [runId],
        affectedProjects: ['chromium-desktop'],
        affectedBrowsers: ['chromium'],
        runId,
        occurrenceCount: 1,
        evidence: {
          sampleFailureSummary: `Assertion failed: expected true to equal false (run ${recordIndex}, cluster ${clusterIndex})`,
          sampleTitles: [],
          sharedPatterns: [signature],
        },
        similarity: { method: 'normalized-signature', strength: 'exact', basis: signature },
      });
    }
    records.push({
      schemaVersion: FAILURES_STORE_SCHEMA_VERSION,
      runId,
      generatedAt: `2026-09-24T00:00:${String(recordIndex % 60).padStart(2, '0')}.000Z`,
      clusters,
    });
  }
  return records;
}

function buildSyntheticManifest(size: number): unknown {
  return {
    run: { runId: SYNTHETIC_RUN_ID },
    tests: Array.from({ length: size }, (_, index) => ({
      catalogId: 'PERF-001',
      title: `synthetic failure ${index}`,
      file: `/tmp/perf-sync/tests/synthetic-${index}.spec.ts`,
      project: 'chromium-desktop',
      browser: 'chromium',
      outcome: 'failed',
      failureClass: 'assertion',
      failureSummary:
        `Assertion failed: expected value ${index} to equal ${index + 1} at ` +
        `/tmp/perf-sync/tests/synthetic-${index}.spec.ts:${index + 1}`,
      retry: 0,
      durationMs: index,
      evidencePaths: [],
      tags: [],
    })),
  };
}

function buildSyntheticRules(size: number): MetricsAlertRule[] {
  return Array.from({ length: size }, (_, index) => ({
    id: `sync-alert-${index}`,
    description: `synthetic alert rule ${index}`,
    severity: 'warning',
    field: 'suite.failed',
    op: '>',
    threshold: 0,
  }));
}

function buildSyntheticAlertRecord(): MetricsRecord {
  return buildMetricsRecord(
    {
      run: { runId: SYNTHETIC_RUN_ID, startedAt: '2026-09-24T00:00:00.000Z', durationMs: 1, expectedTests: 1, status: 'passed' },
      gitCommit: 'synthetic',
      target: { environment: 'local', baseUrlHost: '127.0.0.1:4173' },
      totals: { total: 1, passed: 1, failed: 1, timedOut: 0, skipped: 0, interrupted: 0, flaky: 0, expectedTests: 1 },
      setup: { total: 1, passed: 1, failed: 0 },
      policyViolations: [],
    },
    { generatedAt: '2026-09-24T00:01:00.000Z', results: [] },
  );
}

function timeRuns(fn: () => unknown, repeats: number): number[] {
  // One warm-up call so JIT and module cold-start breathing are not part of the evidence.
  fn();
  const samples: number[] = [];
  for (let index = 0; index < repeats; index++) {
    const start = performance.now();
    fn();
    const end = performance.now();
    samples.push(end - start);
  }
  return samples;
}

interface BenchmarkSpec {
  metricId: string;
  description: string;
  sizes: readonly number[];
  make: (size: number) => () => unknown;
}

const BENCHMARKS: readonly BenchmarkSpec[] = [
  {
    metricId: 'recurrence',
    description: 'buildFailureRecurrence over N synthetic failure-run records (3 clusters each)',
    sizes: [50, 200, 800],
    make: (size) => {
      const data = buildRecurrenceRecords(size);
      return () => buildFailureRecurrence(data);
    },
  },
  {
    metricId: 'clustering',
    description: 'clusterRunManifest over one synthetic manifest with N failed tests',
    sizes: [50, 200, 800],
    make: (size) => {
      const manifest = buildSyntheticManifest(size);
      return () => clusterRunManifest(manifest, SYNTHETIC_RUN_ID);
    },
  },
  {
    metricId: 'alerts',
    description: 'evaluateAlertRules over N synthetic rules against one failing record',
    sizes: [50, 200, 800],
    make: (size) => {
      const rules = buildSyntheticRules(size);
      const record = buildSyntheticAlertRecord();
      return () => evaluateAlertRules(record, rules);
    },
  },
];

function collectMetrics(): PerfMetricInput[] {
  const metrics: PerfMetricInput[] = [];
  for (const benchmark of BENCHMARKS) {
    const samplesMs: number[][] = [];
    for (const size of benchmark.sizes) {
      samplesMs.push(timeRuns(benchmark.make(size), REPEATS));
    }
    metrics.push({
      metricId: benchmark.metricId,
      description: benchmark.description,
      ratioLimit: DEFAULT_RATIO_LIMIT,
      sizes: [...benchmark.sizes],
      samplesMs,
    });
  }
  return metrics;
}

function parseBaselineFlag(args: readonly string[]): string | null {
  for (const arg of args) {
    if (!arg.startsWith('--baseline=')) {
      die(`perf:measure: unknown argument "${arg}"; the only supported option is --baseline=<path>`);
    }
  }
  const match = args.find((arg) => arg.startsWith('--baseline='));
  return match === undefined ? null : match.slice('--baseline='.length);
}

interface BaselineMetric {
  metricId?: string;
  sizes?: number[];
  results?: ReadonlyArray<{ medianMs?: number }>;
}

function evaluateAgainstBaseline(evidence: { metrics: ReadonlyArray<{ metricId: string; sizes: number[]; results: ReadonlyArray<{ medianMs: number }>; ratioLimit: number }> }, baselinePath: string): boolean {
  let parsed: { schemaVersion?: number; metrics?: BaselineMetric[] };
  try {
    parsed = JSON.parse(readFileSync(baselinePath, 'utf8')) as { schemaVersion?: number; metrics?: BaselineMetric[] };
  } catch {
    die(`perf:measure: baseline file "${baselinePath}" could not be read as JSON`);
  }
  if (parsed.schemaVersion !== PERF_EVIDENCE_SCHEMA_VERSION) {
    die(`perf:measure: baseline file schemaVersion is ${String(parsed.schemaVersion)}, expected ${PERF_EVIDENCE_SCHEMA_VERSION}`);
  }
  if (!Array.isArray(parsed.metrics)) {
    die('perf:measure: baseline file has no metrics array');
  }

  let regression = false;
  process.stdout.write(`perf:measure — baseline comparison against ${baselinePath}\n`);
  for (const metric of evidence.metrics) {
    const base = parsed.metrics.find((candidate) => candidate.metricId === metric.metricId);
    if (base === undefined) {
      process.stdout.write(`  ${metric.metricId}: not present in the baseline, skipped\n`);
      continue;
    }
    const sizes = base.sizes ?? [];
    let commonIndex = -1;
    for (let index = Math.min(metric.sizes.length, sizes.length) - 1; index >= 0; index--) {
      if (metric.sizes[index] === sizes[index]) {
        commonIndex = index;
        break;
      }
    }
    if (commonIndex < 0) {
      process.stdout.write(`  ${metric.metricId}: no common size with the baseline, skipped\n`);
      continue;
    }
    const current = metric.results[commonIndex];
    const baselineMedian = base.results?.[commonIndex]?.medianMs;
    if (current === undefined || baselineMedian === undefined) {
      process.stdout.write(`  ${metric.metricId}: baseline lacks a summary at size ${metric.sizes[commonIndex]}, skipped\n`);
      continue;
    }
    const verdict = compareToBaseline(current.medianMs, baselineMedian, metric.ratioLimit);
    const ratio = verdict.ratio === null ? '-' : verdict.ratio.toFixed(3);
    process.stdout.write(
      `  ${metric.metricId} size=${metric.sizes[commonIndex]} medianMs=${current.medianMs.toFixed(3)} ` +
        `baselineMs=${baselineMedian.toFixed(3)} ratio=${ratio} verdict=${verdict.kind}\n`,
    );
    if (verdict.kind === 'regression') regression = true;
  }
  return regression;
}

const baselinePath = parseBaselineFlag(process.argv.slice(2));

const recordedAt = new Date().toISOString();
let evidence: PerfEvidence;
try {
  evidence = buildPerfEvidence({
    recordedAt,
    environment: environmentFingerprint(),
    metrics: collectMetrics(),
  });
} catch (error) {
  if (error instanceof PerfError) die(`perf:measure failed — ${error.message}`);
  throw error;
}

const stamp = recordedAt.replace(/[:.]/g, '-');
const evidencePath = join(PERF_DIR, `evidence-${stamp}.json`);
mkdirSync(PERF_DIR, { recursive: true });
writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');

const env = evidence.environment;
process.stdout.write(
  [
    'perf:measure — synthetic engine benchmarks (Phase 11 Build 1, C1)',
    `Environment: node ${env.node} ${env.platform}/${env.arch} ${env.cpus} cpu(s) host=${env.host} commit=${env.commit ?? '(unknown)'}`,
    `Recorded: ${evidence.recordedAt}`,
    '',
  ].join('\n') + '\n',
);

const flagged = evidence.metrics.some((metric) => metric.flagged);
for (const metric of evidence.metrics) {
  metric.sizes.forEach((size, index) => {
    const summary = metric.results[index];
    const verdict = metric.verdicts[index];
    if (summary === undefined || verdict === undefined) return;
    const ratio = verdict.ratio === null ? '-' : verdict.ratio.toFixed(3);
    process.stdout.write(
      `  ${metric.metricId} size=${size} medianMs=${summary.medianMs.toFixed(3)} ` +
        `p95Ms=${summary.p95Ms.toFixed(3)} maxMs=${summary.maxMs.toFixed(3)} verdict=${verdict.kind} ratio=${ratio}\n`,
    );
  });
  if (metric.flagged) {
    process.stdout.write(`  ! ${metric.metricId}: super-linear growth signal across synthetic sizes (early warning)\n`);
  }
}

let baselineRegression = false;
if (baselinePath !== null) {
  baselineRegression = evaluateAgainstBaseline(evidence, baselinePath);
}

process.stdout.write(
  `\nSummary: ${evidence.metrics.length} metric(s), ` +
    `${evidence.metrics.filter((metric) => metric.flagged).length} flagged; ` +
    `evidence written to ${evidencePath}\n`,
);

if (baselineRegression) {
  process.stdout.write('perf:measure — regression detected against the supplied baseline; exiting 1\n');
  process.exit(1);
}
if (flagged) {
  process.stdout.write('perf:measure — super-linear growth signal detected; exiting 1\n');
  process.exit(1);
}
process.exit(0);