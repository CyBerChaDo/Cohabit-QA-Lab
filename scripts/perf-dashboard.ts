#!/usr/bin/env node
/**
 * perf:dashboard — advisory wall-clock timing of the QA Lab's own read-only dashboard route.
 *
 * Phase 11 Build 3 (C3): measures how fast the dashboard's operator-visible route becomes ready —
 * document + /app.js + /app.css + client bootstrap + the /api/state round-trip + the synchronous
 * aggregate render — by actually navigating a real Chromium page to GET / and waiting for the
 * dashboard's own readiness signature. Navigation happens AFTER a `GET /api/state` probe that must
 * answer with the repo dashboard's known shape (an object carrying a string `generatedAt`), so an
 * unrelated server answering on the port is refused loudly rather than measured.
 *
 * The measurement is over the CURRENT real local data population: the run-manifest, recorded history
 * and metrics store are health-checked before the run, and the evidence environment records the same
 * deterministic dataset fingerprint C2 uses, so a baseline comparison is fair only on an identical
 * population (`dataset differs — skipped`, never a manufactured verdict). Nothing external is contacted
 * and nothing is written except the evidence record under artifacts/perf/.
 *
 * The verdicts are advisory ratio-based regression signals, never absolute performance guarantees:
 * the command exits 0 by default and prints verdicts, noting that browser/system variance on a single
 * host is expected. `--baseline=<path>` compares medians against a previous evidence record at the
 * common size; `--fail-on-regression` is an opt-in gate: exit 1 when a returned comparison verdict is
 * a regression.
 *
 * Safety: the script is read-only against the Lab's data — it never references the history write
 * boundary (recordRunToHistory / defaultHistoryStore / HISTORY_STORE_DIR), never writes a history,
 * metrics or failures store, never runs the QA suite or the Playwright test runner, and never
 * contacts Cohabit. A dashboard that is not running, a browser that cannot launch, a read that
 * times out, or absent/empty/corrupt required real-data inputs all fail loudly with a non-zero exit.
 *
 * Usage:
 *   npm run dashboard                                        # in a separate shell — the script requires it running
 *   npm run perf:dashboard                                   # measure + write evidence (advisory, exit 0)
 *   npm run perf:dashboard -- --baseline=artifacts/perf/evidence-dashboard-<stamp>.json
 *   npm run perf:dashboard -- --fail-on-regression
 *
 * Exit: 0 on a successful advisory measure; 1 when the dashboard is absent/foreign, a required
 * real-data input is missing/empty/corrupt, the browser cannot launch, a navigation or readiness
 * wait times out, the evidence cannot be built, the baseline cannot be read, or (with
 * --fail-on-regression) any returned comparison verdict is a regression.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { cpus as cpuCount, hostname, platform, arch } from 'node:os';
import { performance } from 'node:perf_hooks';
import { chromium, type Browser, type Page } from '@playwright/test';
import { ARTIFACTS_ROOT } from '../configuration/artifacts.ts';
import { historyStoreForMaintenance } from '../reporting/history-boundary.ts';
import type { HistoryEntry } from '../reporting/history.ts';
import { MetricsStore } from '../reporting/metrics.ts';
import { loadAlertRules, type MetricsAlertRule } from '../reporting/metrics-alerts.ts';
import { PerfError, compareToBaseline, buildPerfEvidence, PERF_EVIDENCE_SCHEMA_VERSION, type PerfEnvironment, type PerfEvidence } from '../reporting/performance.ts';
import {
  REAL_DATA_RATIO_LIMIT,
  decideBaselineMode,
  fingerprintDataset,
  type RealDataSetInfo,
} from '../reporting/perf-real-data.ts';
import {
  DASHBOARD_READS,
  DASHBOARD_ROUTE,
  buildDashboardMetricInputs,
} from '../reporting/perf-dashboard.ts';

const DEFAULT_PORT = 4180;
const REPO_ROOT = process.cwd();
const PERF_DIR = join(ARTIFACTS_ROOT, 'perf');
const HISTORY_DIR = join(REPO_ROOT, 'artifacts', 'history');
const MANIFEST_PATH = join(REPO_ROOT, 'artifacts', 'run-manifest.json');
const METRICS_DIR = join(REPO_ROOT, 'reporting', 'metrics');
const RULES_PATH = join(METRICS_DIR, 'rules.json');
const READ_TIMEOUT_MS = 30_000;
const STATE_PROBE_TIMEOUT_MS = 10_000;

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
    die(`perf:dashboard: unknown argument "${arg}"; the only supported options are --baseline=<path> and --fail-on-regression`);
  }
  if (baselinePath !== null && baselinePath.trim() === '') {
    die('perf:dashboard: --baseline= requires a path to a previous dashboard evidence file');
  }
  return { baselinePath, failOnRegression: args.includes('--fail-on-regression') };
}

/** The dashboard the CLI targets must answer `/api/state` with the repo dashboard's own shape. */
function dashboardPort(): number {
  const raw = process.env.DASHBOARD_PORT;
  if (raw === undefined || raw.trim() === '') return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    die(`perf:dashboard: DASHBOARD_PORT="${raw}" is not a valid port; refusing to probe an unknown listener`);
  }
  return port;
}

/**
 * Require a running repo dashboard and refuse a foreign listener. The port must answer GET /api/state
 * with a 200 and a JSON object whose generatedAt is a non-empty string — the dashboard's own
 * serialization. Anything else (unreachable, non-200, malformed, or not shaped like the repo
 * dashboard) fails loudly instead of being measured as "the dashboard".
 */
async function assertRepoDashboard(port: number): Promise<void> {
  const base = `http://127.0.0.1:${port}`;
  let parsed: unknown;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), STATE_PROBE_TIMEOUT_MS);
    let responseText: string;
    try {
      const res = await fetch(`${base}/api/state`, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      responseText = await res.text();
    } finally {
      clearTimeout(timeoutId);
    }
    parsed = JSON.parse(responseText);
  } catch (error) {
    die(
      `perf:dashboard failed — ${base} did not answer a repo-dashboard /api/state probe: ` +
        `${error instanceof Error ? error.message : String(error)}. Run "npm run dashboard" in a separate ` +
        `shell first. Nothing is measured against a listener that does not prove it is the repo dashboard.`,
    );
  }
  const state = parsed as { generatedAt?: unknown };
  const generatedAt = state?.generatedAt;
  if (typeof generatedAt !== 'string' || generatedAt.trim() === '') {
    die(
      `perf:dashboard failed — ${base}/api/state is not shaped like the repo dashboard ` +
        `(expected an object with a string generatedAt); refusing to time an unproven foreign listener`,
    );
  }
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
    die(`perf:dashboard failed — ${MANIFEST_PATH} is missing; run "npm run qa:all" (or "npm run qa:smoke") first so real data exists`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    die(`perf:dashboard failed — ${MANIFEST_PATH} is not valid JSON`);
  }
  const manifest = raw as { run?: { runId?: unknown }; tests?: unknown };
  const runId = manifest.run?.runId;
  if (typeof runId !== 'string' || runId.trim() === '') {
    die(`perf:dashboard failed — ${MANIFEST_PATH} has no run id; refusing to measure an invalid real-data input`);
  }
  if (!Array.isArray(manifest.tests)) {
    die(`perf:dashboard failed — ${MANIFEST_PATH} has no tests array; refusing to measure an invalid real-data input`);
  }
  return { raw, runId, tests: manifest.tests };
}

/** Validate the metrics store, then return its record count and the real rule set. */
function readMetricsState(): { recordCount: number; rules: MetricsAlertRule[] } {
  const metricsStore = new MetricsStore(METRICS_DIR);
  const storeFailures = metricsStore.validateStore();
  if (storeFailures.length > 0) {
    die(`perf:dashboard failed — corrupt metrics store:\n${storeFailures.join('\n')}`);
  }
  const records = metricsStore.loadRecords();
  if (records.length === 0) {
    die('perf:dashboard failed — the metrics store has no records; there is no real metrics data to fingerprint');
  }
  // Phase 18.4 (S8): rules are read through reporting/metrics-alerts.ts. A missing or
  // unreadable config keeps the established fatal behavior and message, byte-for-byte.
  let loadedRules: ReturnType<typeof loadAlertRules>;
  try {
    loadedRules = loadAlertRules(RULES_PATH);
  } catch {
    die(`perf:dashboard failed — ${RULES_PATH} is missing or not valid JSON`);
  }
  if (loadedRules === null) {
    die(`perf:dashboard failed — ${RULES_PATH} is missing or not valid JSON`);
  }
  return { recordCount: records.length, rules: loadedRules.rules };
}

/** Real-data population counts, health-checked before any fingerprint is computed. */
function collectRealDataset(): RealDataSetInfo {
  const historyEntries: HistoryEntry[] = historyStoreForMaintenance(HISTORY_DIR).loadHistory();
  if (historyEntries.length === 0) {
    die(`perf:dashboard failed — no real run history recorded yet in ${HISTORY_DIR}; run "npm run qa:all" first`);
  }
  const manifest = readRunManifest();
  const { recordCount, rules } = readMetricsState();
  return {
    historyEntries: historyEntries.length,
    runManifestTests: manifest.tests.length,
    metricsRecords: recordCount,
    alertRules: rules.length,
  };
}

/** Launch chromium from @playwright/test; a failure fails loudly with the exact fix hints. */
async function launchChromium(): Promise<Browser> {
  try {
    return await chromium.launch();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    die(
      `perf:dashboard failed — could not launch chromium:\n${message}\n` +
        `Run "npm run probe:browsers" to diagnose, and "npm run browsers:install" (or ` +
        `"npx playwright install chromium") if the browser is not downloaded.`,
    );
  }
}

/**
 * Self-contained readiness signature the timing waits for, mirroring the dashboard client exactly:
 * after a successful /api/state round-trip the client removes #loading and renders all sections
 * synchronously; a failed round-trip reports fatal by leaving an .alert.alert-bad in #overview,
 * which must never be measured as readiness.
 */
function readinessPredicate(): boolean {
  const loading = document.querySelector('#loading');
  if (loading !== null) return false;
  const overview = document.querySelector('#overview');
  if (overview === null || overview.querySelector('.alert.alert-bad') !== null) return false;
  const text = (overview.textContent ?? '').trim();
  if (text === '') return false;
  return overview.querySelector('.muted') === null;
}

/** One measured read: navigate, then wait (bounded) for readiness, returning the wall-clock ms. */
async function measureRouteRead(page: Page, url: string, readLabel: number | string): Promise<number> {
  const startedAt = performance.now();
  try {
    await page.goto(url, { waitUntil: 'load', timeout: READ_TIMEOUT_MS });
    await page.waitForFunction(readinessPredicate, undefined, { timeout: READ_TIMEOUT_MS });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    die(
      `perf:dashboard failed — read ${String(readLabel)} did not reach dashboard readiness within ` +
        `${READ_TIMEOUT_MS / 1000}s (${message}); nothing is measured against an unready or fatal dashboard`,
    );
  }
  return performance.now() - startedAt;
}

function compareAgainstBaseline(evidence: PerfEvidence, baselinePath: string, dataset: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(baselinePath, 'utf8'));
  } catch {
    die(`perf:dashboard: baseline file "${baselinePath}" could not be read as JSON`);
  }
  const baseline = parsed as {
    schemaVersion?: unknown;
    environment?: { dataset?: unknown };
    metrics?: Array<{ metricId?: unknown; sizes?: unknown; results?: Array<{ medianMs?: unknown }> }>;
  };
  if (baseline === null || typeof baseline !== 'object') {
    die(`perf:dashboard: baseline file "${baselinePath}" is not an evidence record`);
  }
  if (baseline.schemaVersion !== PERF_EVIDENCE_SCHEMA_VERSION) {
    die(`perf:dashboard: baseline schemaVersion is ${String(baseline.schemaVersion)}, expected ${PERF_EVIDENCE_SCHEMA_VERSION}`);
  }
  if (!Array.isArray(baseline.metrics)) {
    die(`perf:dashboard: baseline file "${baselinePath}" has no metrics array`);
  }
  const baselineDataset = typeof baseline.environment?.dataset === 'string' ? baseline.environment.dataset : null;

  process.stdout.write(`perf:dashboard — baseline comparison against ${baselinePath}\n`);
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

async function main(): Promise<number> {
  const { baselinePath, failOnRegression } = parseArgs(process.argv.slice(2));

  const port = dashboardPort();
  const url = `http://127.0.0.1:${port}${DASHBOARD_ROUTE}`;

  await assertRepoDashboard(port);

  // Required real-data inputs must exist and be healthy; absent/empty/corrupt input fails loudly and
  // nothing is fabricated in its place. The counts also define the dataset fingerprint.
  const info = collectRealDataset();
  const dataset = fingerprintDataset(info);
  const environment = environmentFingerprint(dataset);

  const browser = await launchChromium();
  const samples: number[] = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    // Warm-up read is excluded from the recorded samples; it absorbs per-process JIT/cache setup.
    await measureRouteRead(page, url, 'warm-up');
    for (let index = 0; index < DASHBOARD_READS; index++) {
      samples.push(await measureRouteRead(page, url, index + 1));
    }
  } finally {
    await browser.close();
  }

  const recordedAt = new Date().toISOString();
  let evidence: PerfEvidence;
  try {
    evidence = buildPerfEvidence({
      recordedAt,
      environment,
      metrics: buildDashboardMetricInputs(samples),
    });
  } catch (error) {
    if (error instanceof PerfError) die(`perf:dashboard failed — ${error.message}`);
    throw error;
  }

  const stamp = recordedAt.replace(/[:.]/g, '-');
  const evidencePath = join(PERF_DIR, `evidence-dashboard-${stamp}.json`);
  mkdirSync(PERF_DIR, { recursive: true });
  writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');

  const env = evidence.environment;
  process.stdout.write(
    [
      'perf:dashboard — dashboard route latency (Phase 11 Build 3, C3)',
      `Environment: node ${env.node} ${env.platform}/${env.arch} ${env.cpus} cpu(s) host=${env.host} commit=${env.commit ?? '(unknown)'}`,
      `Target: ${url} (DASHBOARD_PORT=${String(port)})`,
      `Readiness: #loading removed, #overview populated, no fatal alert; quality-intelligence enrichment resolves AFTER this point and is excluded`,
      `Reads: 1 warm-up + ${DASHBOARD_READS} measured navigations (30s timeout each)`,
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
    `\nSummary: ${evidence.metrics.length} metric(s) over the dashboard route, ` +
      `${evidence.metrics.filter((metric) => metric.flagged).length} flagged; ` +
      `evidence written to ${evidencePath}\n`,
  );

  if (regression && failOnRegression) {
    process.stdout.write('perf:dashboard — regression detected against the matching baseline; exiting 1\n');
    return 1;
  }
  process.stdout.write(
    'perf:dashboard — advisory verdicts; local browser/system variance is expected, so compare only ' +
      'dataset-fingerprint-matching evidence; exit 0\n',
  );
  return 0;
}

process.exitCode = await main();