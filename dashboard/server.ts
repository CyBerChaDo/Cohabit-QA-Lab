/**
 * QA Lab dashboard — local-first, read-only.
 *
 * A tiny zero-dependency HTTP server that presents what the QA Lab knows as a single page an
 * operator or stakeholder can open in a browser. It does not run tests, start browsers, connect to
 * Cohabit or write anywhere: it only reads the authoritative artifacts this repository already
 * produces and serves a static client (dashboard/web/).
 *
 *   - GET /            the dashboard page
 *   - GET /app.js      client-side rendering
 *   - GET /app.css     styling
 *   - GET /api/state   the aggregate: current config, catalog coverage, latest run, history,
 *                      browser verdicts and the environment report
*   - GET /api/trend              pass-rate trend over recorded execution runs, plus the newest run's
*                                   catalog delta against the one before it
*   - GET /api/quality-intelligence AI/trend intelligence: policy thresholds, baseline vs current,
*                                   regressions, introduced/fixed/dropped checks, rollback-review state
*   - GET /api/run/latest      the raw latest run manifest
 *   - GET /api/run/<runId>     the raw recorded manifest for one historical run
 *   - GET /evidence/<path>     a recorded evidence file, served only when the latest run manifest
 *                              explicitly references it (a tight allowlist, never a directory walk)
 *
 * Data-source rule: every value shown comes from the artifacts, the catalog or the configuration
 * modules — never from a second store. Nothing is invented: a missing, corrupt or interrupted run
 * is reported as exactly that, and the history store's own fail-closed rules are respected.
 *
 * Configuration eager-loading is deliberately guarded: configuration/env.ts resolves the process
 * environment the moment it is imported, so a misconfigured shell must not take the whole dashboard
 * down. config/plan imports are loaded lazily for the same reason.
 *
 * IMPORTING THIS FILE IS SIDE-EFFECT FREE
 *
 * This module is also a library. `buildQualityIntelligenceState()` is imported directly by specs
 * (REC-001, RISK-001) to assert on the payload the `/api/quality-intelligence` route serves, and a
 * module that bound port 4180 as a side effect of being imported would hand the first importer a
 * listener nobody asked for. Under a second Playwright worker that is worse than a nuisance: two
 * workers import it concurrently, the second `listen()` collides with EADDRINUSE, and the failure
 * surfaces as an unrelated-looking error in whichever worker lost the race.
 *
 * So the HTTP server is constructed and bound only when this file is the process entry point
 * (`node dashboard/server.ts`, i.e. `npm run dashboard`). Importing it is inert. The port
 * resolution, the localhost-only binding and every read-only guarantee below are unchanged.
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, type ChildProcess } from 'node:child_process';
import { openSync, closeSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';

import { ENVIRONMENTS, PLACEHOLDER_ORIGIN } from '../configuration/environments.ts';
import { ARTIFACTS_ROOT } from '../configuration/artifacts.ts';
import { qaConfig } from '../configuration/env.ts';
import { buildRunPlan } from '../configuration/plan.ts';
import { TEST_CATALOG } from '../test-cases/index.ts';
import { buildCatalogReport } from '../reporting/catalog-report.ts';
import { HISTORY_STORE_DIR, getRunManifest, historyStoreForMaintenance } from '../reporting/history-boundary.ts';
import { buildHistorySummary, classifyHistoryEntries, historyRunKind, latestTwoExecutionRuns, type HistoryEntry } from '../reporting/history.ts';
import {
  buildTrendPoints,
  compareLatestToPrevious,
  summarizeTrend,
  type TrendComparison,
  type TrendPoint,
  type TrendSummary,
} from '../reporting/trend.ts';
import { findRunCompletenessDefect, findRunCoverageDefect, isRunManifest, type RunManifest } from '../reporting/manifest.ts';
import { readLaunchReport } from '../helpers/browser-verdicts.ts';
import { isPlaceholderOrigin } from '../helpers/origin.ts';
import type { QaConfig } from '../configuration/env.ts';
import type { RunPlan } from '../configuration/plan.ts';
import { buildTrendPolicy, type TrendPolicyReport } from '../reporting/trend-policy.ts';
import { evaluateHistoryFailureGate, type HistoryFailureGate } from '../reporting/history.ts';
import { SLO_ERROR_BUDGET_PERCENT, SLO_TARGET_PASS_RATE_PERCENT, buildSloAnalytics, buildSloPointStatus, type SloAnalytics } from '../reporting/slo.ts';
import {
  analyzeFlakes,
  loadQuarantineRegistry,
  type FlakeQuarantineRegistry,
} from '../reporting/flake.ts';
import { FailuresStore } from '../reporting/failures.ts';
import { buildFailureRecurrence, type RecurrenceEntry } from '../reporting/failure-recurrence.ts';
import { MetricsStore, type MetricsRecord } from '../reporting/metrics.ts';
import {
  METRICS_ALERT_SCHEMA_VERSION,
  evaluateAlertRules,
  loadAlertRules,
  type MetricsAlertRecord,
} from '../reporting/metrics-alerts.ts';
import { buildRecommendations, type Recommendation } from '../reporting/recommendations.ts';
import { buildRiskScores, detectAnomalies, type Anomaly, type PerTestRisk } from '../reporting/risk.ts';
import { ok, unseeded, failed, type Signal } from './signal.ts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = join(SERVER_DIR, 'web');
const ARTIFACTS_DIR = resolve(REPO_ROOT, ARTIFACTS_ROOT);
const HISTORY_DIR = resolve(REPO_ROOT, HISTORY_STORE_DIR);
const LATEST_MANIFEST_PATH = join(ARTIFACTS_DIR, 'run-manifest.json');
const FAILURES_DIR = join(REPO_ROOT, 'reporting', 'failures');
const QUARANTINE_PATH = join(REPO_ROOT, 'reporting', 'flake', 'quarantine.json');
const ALERT_RULES_PATH = join(REPO_ROOT, 'reporting', 'metrics', 'rules.json');
const METRICS_DIR = join(REPO_ROOT, 'reporting', 'metrics');

const DEFAULT_PORT = 4180;
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

/**
 * Evidence the dashboard never serves, whatever the manifest references: artifact classes that are
 * A3-secret by the project's own table (credential-equivalent state, traces, HAR, video) and any
 * environment file. The allowlist already only contains what an environment's artifact policy
 * permitted, so this is defence in depth, not the primary gate.
 */
const FORBIDDEN_EVIDENCE: Readonly<RegExp[]> = [
  /(^|\/)\.auth\//,
  /\.storagestate\.json$/i,
  /\.zip$/i,
  /\.har$/i,
  /\.webm$/i,
  /(^|\/)\.env(\.|$)/,
];

function resolveDashboardPort(): number {
  const raw = process.env.DASHBOARD_PORT;
  if (raw === undefined || raw.trim() === '') return DEFAULT_PORT;
  const parsed = Number(raw);
  // 0 is legal: it asks the OS for an ephemeral free port (the isolated test dashboards use it so
  // they can never collide with an unrelated service on a fixed port).
  return Number.isInteger(parsed) && parsed >= 0 && parsed < 65_536 ? parsed : DEFAULT_PORT;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function num(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

function asArray(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value : null;
}

/** Read and validate a JSON artifact; null when absent or malformed. */
function readJsonFile(absPath: string, guard: (value: unknown) => boolean): unknown | null {
  let raw: string;
  try {
    raw = readFileSync(absPath, 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return guard(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Parse and validate observatory path overrides from query parameters.
 * Only allows paths under /tmp/cohabit-obs-* for test isolation safety.
 * Returns undefined for any parameter not provided or invalid.
 */
function parseObservatoryOverrides(query: string): {
  historyDir?: string;
  metricsDir?: string;
  failuresDir?: string;
  quarantinePath?: string;
} {
  const params = new URLSearchParams(query);
  const overrides: {
    historyDir?: string;
    metricsDir?: string;
    failuresDir?: string;
    quarantinePath?: string;
  } = {};

  const TEST_PATH_PREFIX = '/tmp/cohabit-obs-';

  function validateTestPath(value: string | null): string | undefined {
    if (value === null || value === '') return undefined;
    const resolved = resolve(value);
    if (!resolved.startsWith(TEST_PATH_PREFIX)) return undefined;
    return resolved;
  }

  overrides.historyDir = validateTestPath(params.get('historyDir'));
  overrides.metricsDir = validateTestPath(params.get('metricsDir'));
  overrides.failuresDir = validateTestPath(params.get('failuresDir'));
  overrides.quarantinePath = validateTestPath(params.get('quarantinePath'));

  return overrides;
}

function readLatestManifest(): RunManifest | null {
  const value = readJsonFile(LATEST_MANIFEST_PATH, isRunManifest);
  return value === null ? null : (value as RunManifest);
}

function latestManifestError(): string {
  try {
    readFileSync(LATEST_MANIFEST_PATH, 'utf8');
    return 'latest run manifest (artifacts/run-manifest.json) is present but unreadable or malformed';
  } catch {
    return 'no run recorded yet — run "npm run qa:all" (or "npm run qa:smoke") first';
  }
}

/* ---------------------------------------------------------------- catalog --- */

interface CatalogState {
  catalogTotal: number;
  nonRetiredTotal: number;
  automatedTotal: number;
  nonAutomatedTotal: number;
  byStatus: Record<string, number>;
  byDomain: { code: string; title: string; automated: number; total: number }[];
  byRisk: { risk: string; count: number }[];
}

// Phase 18.4 (S3): catalog math lives in reporting/catalog-report.ts — the dashboard projects
// the fields its payload owns, never recomputes them. Shape is unchanged.
function buildCatalogState(): CatalogState {
  const report = buildCatalogReport();
  return {
    catalogTotal: report.catalogTotal,
    nonRetiredTotal: report.nonRetiredTotal,
    automatedTotal: report.automatedTotal,
    nonAutomatedTotal: report.nonAutomatedTotal,
    byStatus: report.byStatus,
    byDomain: report.byDomain.map(({ code, title, automated, total }) => ({ code, title, automated, total })),
    byRisk: report.byRisk.map(({ risk, count }) => ({ risk, count })),
  };
}

/* ----------------------------------------------------------- current run config --- */

type ConfigLoad = { kind: 'ok'; config: QaConfig } | { kind: 'unavailable'; error: string };

async function loadCurrentConfig(): Promise<ConfigLoad> {
  try {
    const mod = await import('../configuration/env.ts');
    return { kind: 'ok', config: mod.qaConfig };
  } catch (error) {
    return { kind: 'unavailable', error: error instanceof Error ? error.message : String(error) };
  }
}

async function loadPlan(config: QaConfig): Promise<RunPlan | null> {
  try {
    const mod = await import('../configuration/plan.ts');
    return mod.buildRunPlan(config, TEST_CATALOG);
  } catch {
    return null;
  }
}

interface PlanState {
  executionHost: string;
  environmentName: string;
  projects: string[];
  browsers: string[];
  setupProjects: string[];
  authenticatedVariants: string[];
  plannedEligible: number;
  excludedByPolicy: number;
  nonAutomated: number;
  estimatedTestExecutions: number;
  notes: string[];
}

function planState(plan: RunPlan): PlanState {
  return {
    executionHost: plan.executionHost,
    environmentName: plan.environmentName,
    projects: plan.projects.map((project) => project.name),
    browsers: [...new Set(plan.projects.map((project) => project.browser))],
    setupProjects: plan.setupProjects,
    authenticatedVariants: plan.authenticatedVariants,
    plannedEligible: plan.counts.automatedEligible,
    excludedByPolicy: plan.counts.excludedByPolicy,
    nonAutomated: plan.counts.nonAutomated,
    estimatedTestExecutions: plan.counts.estimatedTestExecutions,
    notes: plan.notes,
  };
}

interface CurrentState {
  available: boolean;
  error: string | null;
  environment: string | null;
  safetyClass: string | null;
  baseUrl: string | null;
  baseUrlHost: string | null;
  baseUrlSource: string | null;
  isPlaceholderTarget: boolean;
  permitsMutation: boolean | null;
  isCi: boolean | null;
  runSeed: string | null;
  allowedHosts: string[] | null;
  warnings: string[];
  artifactPolicy: {
    name: string;
    trace: string;
    screenshot: string;
    video: string;
    storageState: string;
    consoleLogs: string;
  } | null;
  plan: PlanState | null;
}

async function buildCurrentState(): Promise<CurrentState> {
  const load = await loadCurrentConfig();
  if (load.kind === 'unavailable') {
    return {
      available: false,
      error: load.error,
      environment: null,
      safetyClass: null,
      baseUrl: null,
      baseUrlHost: null,
      baseUrlSource: null,
      isPlaceholderTarget: false,
      permitsMutation: null,
      isCi: null,
      runSeed: null,
      allowedHosts: null,
      warnings: [],
      artifactPolicy: null,
      plan: null,
    };
  }
  const config = load.config;
  const plan = await loadPlan(config);
  return {
    available: true,
    error: null,
    environment: config.environmentName,
    safetyClass: config.environment.safetyClass,
    baseUrl: config.baseUrl,
    baseUrlHost: config.baseUrlHost,
    baseUrlSource: config.baseUrlSource,
    isPlaceholderTarget: isPlaceholderOrigin(config.baseUrl),
    permitsMutation: config.environment.permitsMutation,
    isCi: config.isCi,
    runSeed: config.runSeed,
    allowedHosts: config.allowedHosts,
    warnings: config.warnings,
    artifactPolicy: {
      name: config.artifactPolicy.name,
      trace: config.artifactPolicy.trace,
      screenshot: config.artifactPolicy.screenshot,
      video: config.artifactPolicy.video,
      storageState: config.artifactPolicy.storageState,
      consoleLogs: config.artifactPolicy.consoleLogs,
    },
    plan: plan === null ? null : planState(plan),
  };
}

/* ---------------------------------------------------------------- latest run --- */

interface LatestState {
  available: boolean;
  error: string | null;
  runId: string | null;
  startedAt: string | null;
  durationMs: number | null;
  status: string | null;
  environment: string | null;
  safetyClass: string | null;
  baseUrlHost: string | null;
  isProductionTarget: boolean;
  gitCommit: string | null;
  projects: string[];
  totals: { total: number; passed: number; failed: number; timedOut: number; skipped: number; interrupted: number; flaky: number } | null;
  setupTotals: { total: number; passed: number; failed: number } | null;
  coverage: { catalogTotal: number; nonRetiredTotal: number; automatedTotal: number; nonAutomated: number; plannedEligible: number; excludedByPolicy: number; plannedExecuted: number } | null;
  completeness: string | null;
  coverageGap: string | null;
  policyViolations: number;
  failedTests: { catalogId: string | null; title: string; project: string; outcome: string; failureSummary: string | null; failureClass: string | null; evidencePaths: string[] }[];
  testCountByOutcome: Record<string, number>;
  evidenceAllowlist: string[];
}

function buildLatestState(): LatestState {
  const manifest = readLatestManifest();
  const empty: LatestState = {
    available: false,
    error: latestManifestError(),
    runId: null,
    startedAt: null,
    durationMs: null,
    status: null,
    environment: null,
    safetyClass: null,
    baseUrlHost: null,
    isProductionTarget: false,
    gitCommit: null,
    projects: [],
    totals: null,
    setupTotals: null,
    coverage: null,
    completeness: null,
    coverageGap: null,
    policyViolations: 0,
    failedTests: [],
    testCountByOutcome: {},
    evidenceAllowlist: [],
  };
  if (manifest === null) return empty;

  const totals = manifest.totals;
  const coverage = manifest.coverage;
  const plannedIds = asArray(coverage?.plannedCatalogIds);
  const plannedSet = new Set<string>(plannedIds?.filter((value): value is string => typeof value === 'string') ?? []);
  const plannedExecuted = manifest.tests.filter(
    (record) => record.kind === 'test' && record.catalogId !== null && plannedSet.has(record.catalogId),
  ).length;

  const testCountByOutcome: Record<string, number> = {};
  for (const record of manifest.tests) {
    testCountByOutcome[record.outcome] = (testCountByOutcome[record.outcome] ?? 0) + 1;
  }

  const failedTests = manifest.tests
    .filter((record) => record.outcome === 'failed' || record.outcome === 'timedOut')
    .map((record) => ({
      catalogId: record.catalogId,
      title: record.title,
      project: record.project,
      outcome: record.outcome,
      failureSummary: record.failureSummary,
      failureClass: record.failureClass ?? null,
      evidencePaths: record.evidencePaths ?? [],
    }));

  return {
    available: true,
    error: null,
    runId: manifest.run.runId,
    startedAt: manifest.run.startedAt,
    durationMs: manifest.run.durationMs,
    status: manifest.run.status,
    environment: manifest.target.environment,
    safetyClass: manifest.target.safetyClass,
    baseUrlHost: manifest.target.baseUrlHost,
    isProductionTarget: manifest.target.production,
    gitCommit: manifest.gitCommit,
    projects: manifest.projects,
    totals: {
      total: totals.total,
      passed: totals.passed,
      failed: totals.failed,
      timedOut: totals.timedOut,
      skipped: totals.skipped,
      interrupted: totals.interrupted,
      flaky: totals.flaky,
    },
    setupTotals: { total: manifest.setup.totals.total, passed: manifest.setup.totals.passed, failed: manifest.setup.totals.failed },
    coverage: {
      catalogTotal: coverage.catalogTotal,
      nonRetiredTotal: coverage.nonRetiredTotal,
      automatedTotal: coverage.automatedTotal,
      nonAutomated: coverage.nonAutomated,
      plannedEligible: coverage.plannedEligible,
      excludedByPolicy: coverage.excludedByPolicy,
      plannedExecuted,
    },
    completeness: findRunCompletenessDefect(manifest),
    coverageGap: findRunCoverageDefect(manifest),
    policyViolations: manifest.policyViolations.length,
    failedTests,
    testCountByOutcome,
    evidenceAllowlist: [...new Set(manifest.tests.flatMap((record) => record.evidencePaths ?? []))].sort(),
  };
}

/* ------------------------------------------------------------------- history --- */

interface HistoryEntryBrief {
  runId: string;
  startedAt: string;
  status: string;
  environment: string;
  baseUrlHost: string;
  production: boolean;
  kind: 'execution' | 'invocation';
  totals: { total: number; passed: number; failed: number; timedOut: number; flaky: number };
  completeness: string | null;
  coverageGap: string | null;
  policyViolations: number;
}

function historyEntryBrief(entry: HistoryEntry): HistoryEntryBrief {
  const manifest = entry.manifest;
  return {
    runId: entry.runId,
    startedAt: entry.startedAt,
    status: manifest.run.status,
    environment: manifest.target.environment,
    baseUrlHost: manifest.target.baseUrlHost,
    production: manifest.target.production,
    kind: historyRunKind(entry),
    totals: {
      total: manifest.totals.total,
      passed: manifest.totals.passed,
      failed: manifest.totals.failed,
      timedOut: manifest.totals.timedOut,
      flaky: manifest.totals.flaky,
    },
    completeness: findRunCompletenessDefect(manifest),
    coverageGap: findRunCoverageDefect(manifest),
    policyViolations: manifest.policyViolations.length,
  };
}

interface HistoryState {
  available: boolean;
  error: string | null;
  totalEntries: number;
  executions: number;
  invocations: number;
  cumulative: { runs: number; tests: number; passed: number; failed: number; timedOut: number; flaky: number };
  recent: HistoryEntryBrief[];
}

const HISTORY_RECENT_LIMIT = 15;

/**
 * History state for the dashboard.
 *
 * `historyDir` is an optional override defaulting to the repository store, mirroring
 * `buildTrendState`: Phase 18.4 (S4) tests drive this from an isolated temp directory without
 * touching real history; every zero-argument caller keeps reading `HISTORY_DIR` as before.
 */
export function buildHistoryState(historyDir: string = HISTORY_DIR): HistoryState {
  const empty: HistoryState = {
    available: false,
    error: 'history store could not be read',
    totalEntries: 0,
    executions: 0,
    invocations: 0,
    cumulative: { runs: 0, tests: 0, passed: 0, failed: 0, timedOut: 0, flaky: 0 },
    recent: [],
  };
  let entries: HistoryEntry[];
  try {
    entries = historyStoreForMaintenance(historyDir).loadHistory();
  } catch (error) {
    return { ...empty, error: `history store is corrupt or unreadable: ${error instanceof Error ? error.message : String(error)}` };
  }

  // Phase 18.4 (S4): counts come from the history engine — the dashboard projects them here,
  // never recomputes them. The recent window stays dashboard presentation (briefs + limit).
  const summary = buildHistorySummary(entries);

  const recent = [...entries]
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
    .slice(0, HISTORY_RECENT_LIMIT)
    .map(historyEntryBrief);

  return {
    available: true,
    error: null,
    totalEntries: summary.totalEntries,
    executions: summary.executions,
    invocations: summary.invocations,
    cumulative: summary.cumulative,
    recent,
  };
}

/* --------------------------------------------------------------------- trend --- */

interface TrendState {
  available: boolean;
  error: string | null;
  generatedAt: string;
  summary: TrendSummary;
  points: TrendPoint[];
  /** Catalog-level delta of the newest execution run against the one before it, or null when there are fewer than two. */
  comparison: TrendComparison | null;
  /** What the comparison is against, stated so the UI cannot imply a pinned baseline it does not have. */
  baselineBasis: string;
}

const EMPTY_TREND_SUMMARY: TrendSummary = {
  runs: 0,
  firstRunId: null,
  lastRunId: null,
  latestPassRate: null,
  averagePassRate: null,
  totalFlaky: 0,
  greenRuns: 0,
  consecutiveGreen: 0,
};

// The dashboard asks several read-only endpoints for the same history-derived trend during one
// paint. A short cache collapses that duplicate work without changing the underlying engine or
// making evidence persistent/stale beyond a single UI refresh window.
const TREND_CACHE_MS = 30000;
let trendCache: { historyDir: string; historyMtimeMs: number; generatedAtMs: number; state: TrendState } | null = null;

/**
 * Trend state over the history store.
 *
 * `historyDir` is an optional override defaulting to the repository store. It exists so Phase 18.3
 * can drive this from an isolated temp directory in tests without mutating real history; every
 * zero-argument caller keeps reading `HISTORY_DIR` exactly as before.
 */
function buildTrendState(historyDir: string = HISTORY_DIR): TrendState {
  const now = Date.now();
  const historyMtimeMs = historyDir === HISTORY_DIR
    ? statSync(historyDir).mtimeMs
    : 0;
  if (
    historyDir === HISTORY_DIR &&
    trendCache &&
    trendCache.historyMtimeMs === historyMtimeMs &&
    now - trendCache.generatedAtMs < TREND_CACHE_MS
  ) {
    return trendCache.state;
  }

  try {
    const entries = historyStoreForMaintenance(historyDir).loadHistory();
    const points = buildTrendPoints(entries);
    const state: TrendState = {
      available: true,
      error: null,
      generatedAt: new Date().toISOString(),
      summary: summarizeTrend(points),
      points,
      comparison: compareLatestToPrevious(entries),
      baselineBasis: 'previous execution run',
    };
    if (historyDir === HISTORY_DIR) trendCache = { historyDir, historyMtimeMs, generatedAtMs: now, state };
    return state;
  } catch (error) {
    const state: TrendState = {
      available: false,
      error: `history store is corrupt or unreadable: ${error instanceof Error ? error.message : String(error)}`,
      generatedAt: new Date().toISOString(),
      summary: EMPTY_TREND_SUMMARY,
      points: [],
      comparison: null,
      baselineBasis: 'previous execution run',
    };
    if (historyDir === HISTORY_DIR) trendCache = { historyDir, historyMtimeMs, generatedAtMs: now, state };
    return state;
  }
}

/* ---------------------------------------------------------------- quality-intel --- */

/**
 * Signals whose failure blanks the whole Quality Intelligence panel.
 *
 * These are the load-bearing ones: without them there is no comparison to make and nothing to gate
 * on. Advisory signals (everything else) degrade on their own and are reported through `degraded`
 * plus their own envelope, so one corrupt advisory artifact costs exactly one panel rather than the
 * entire view.
 */
const REQUIRED_QI_SIGNALS = ['policy', 'failureGate', 'slo', 'trend'] as const;

export type QiDefectDensity = {
  observedDefectDensityProxyPer100Tests: number | null;
  failureClusterDensityPer100Tests: number | null;
};

export type QiFlake = {
  flakeRatePercent: number | null;
  quarantinedIds: string[];
};

export type QiSlo = {
  targetPassRatePercent: number;
  currentPassRate: number | null;
  met: boolean | null;
  errorBudgetPercent: number;
  errorBudgetConsumedPercent: number | null;
  errorBudgetRemainingPercent: number | null;
  /**
   * Advisory. `null` when defect density is unseeded or its evidence is unreadable; the reason lives
   * on the `slo.defectDensity` entry in `degraded` and on the envelope's own `error`.
   */
  defectDensity: QiDefectDensity | null;
  /** Advisory. `null` under the same conditions, reported as `slo.flake`. */
  flake: QiFlake | null;
};

export type QiFailureCluster = {
  clusterId: string;
  catalogId: string | null;
  failureClass: string | null;
  occurrenceCount: number;
  affectedTests: string[];
  sampleFailureSummary: string | null;
};

export type QiRecurrence = {
  schemaVersion: number;
  generatedAt: string;
  latestRunId: string | null;
  runCount: number;
  clusterCount: number;
  maxEntries: number;
  entries: RecurrenceEntry[];
};

export type QiAlerts = {
  schemaVersion: typeof METRICS_ALERT_SCHEMA_VERSION;
  checked: number;
  /** Fired alerts verbatim from the pure engine, in rules-config order. */
  fired: MetricsAlertRecord[];
};

export type QiMetrics = {
  points: Array<{
    runId: string;
    passed: number;
    failed: number;
    evaluated: number;
  }>;
};

/**
 * Phase 18.4 (S7) — single-source QI payload types.
 *
 * These three signals reuse the authoritative engine types verbatim instead of maintaining
 * widened mirrors (`kind`/`severity`/`factors`/`observedFacts` as `string`/`Record<string, …>`).
 * A mirror could not catch a new engine kind or a reshaped facts payload; an alias cannot drift.
 * The remaining `Qi*` types are documented display projections (subsets), not copies.
 */
export type QiRecommendation = Recommendation;

export type QiRisk = PerTestRisk;

export type QiAnomaly = Anomaly;

/** `TrendState` minus the status fields, which the `Signal` envelope now owns. */
export type QiTrend = Omit<TrendState, 'available' | 'error'>;

/**
 * Phase 18.3 (F7) — the Quality Intelligence payload.
 *
 * Every signal is a `Signal<T>` envelope rather than `T | null`. The old shape could not tell three
 * situations apart: a resolved signal with empty content, evidence that was never recorded, and
 * evidence that exists but is corrupt. `unseeded()` marks the second and `failed()` the third, so a
 * fresh checkout is never reported as broken and a broken store is never rendered as blank.
 */
export interface QualityIntelligenceState {
  /** True only when every required signal resolved. Advisory failures do not clear this. */
  available: boolean;
  /** Aggregated required-signal failure reason, or null when nothing failed. */
  error: string | null;
  generatedAt: string;
  /** Names of advisory signals that failed against evidence. Empty when nothing degraded. */
  degraded: string[];
  policy: Signal<TrendPolicyReport>;
  failureGate: Signal<HistoryFailureGate>;
  slo: Signal<QiSlo>;
  failureClusters: Signal<QiFailureCluster[]>;
  recurrence: Signal<QiRecurrence>;
  alerts: Signal<QiAlerts>;
  metrics: Signal<QiMetrics>;
  recommendations: Signal<QiRecommendation[]>;
  risks: Signal<QiRisk[]>;
  anomalies: Signal<QiAnomaly[]>;
  trend: Signal<QiTrend>;
}

/**
 * Evidence locations for Quality Intelligence assembly.
 *
 * Every field is optional and defaults to the repository path, so existing zero-argument callers of
 * `buildQualityIntelligenceState()` are unchanged. Overrides exist so a test can point the builder
 * at isolated temp directories and assert the unseeded/corrupt distinction without touching real
 * history, failure clusters or metrics records. Nothing here is ever written to.
 */
export interface QualityIntelligencePaths {
  historyDir?: string;
  failuresDir?: string;
  metricsDir?: string;
  quarantinePath?: string;
  alertRulesPath?: string;
}

/** Deterministic error text for a caught value, so diagnostics never embed a stack or `[object]`. */
function failureMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const FAILURES_INDEX_FILENAME = 'cluster-index.json';
const METRICS_INDEX_FILENAME = 'metrics-store.json';

/**
 * Resolve an advisory signal, keeping "never recorded" separate from "unreadable".
 *
 * `present` decides between `unseeded()` and an attempted read; `label` names the artifact so a
 * failure message points at the file to fix. Absence is never reported as corruption, and a failed
 * read is never silently downgraded to absence.
 */
function resolveAdvisory<T>(present: boolean, label: string, read: () => T): Signal<T> {
  if (!present) return unseeded<T>();
  try {
    return ok(read());
  } catch (error) {
    return failed<T>(`${label} is corrupt or unreadable: ${failureMessage(error)}`);
  }
}

/**
 * Project one signal into another, carrying its state across unchanged.
 *
 * Keeps the three-state discipline intact through a derivation: an unreadable input produces an
 * unreadable output carrying the same reason, and an unseeded input stays unseeded rather than being
 * promoted to a failure.
 */
function derive<T, R>(source: Signal<T>, read: (data: T) => R): Signal<R> {
  if (source.available) return ok(read(source.data));
  return source.unseeded ? unseeded<R>() : failed<R>(source.error);
}

/** Move a `TrendState`'s status fields into the envelope so status lives in exactly one place. */
function wrapTrend(state: TrendState): Signal<QiTrend> {
  const { available, error, ...data } = state;
  return available ? ok(data) : failed(error ?? 'history store is corrupt or unreadable');
}

type QiSignalSet = Omit<QualityIntelligenceState, 'available' | 'error' | 'generatedAt' | 'degraded'>;

/**
 * Assemble the payload.
 *
 * `available` is decided solely by the required signals, so one unreadable advisory artifact costs
 * one panel instead of the whole view. Advisory failures are still reported twice over: in `degraded`
 * (so nothing is swallowed) and in their own envelope's `error` (so the panel can say why).
 */
function assembleQi(signals: QiSignalSet, extraDegraded: string[] = []): QualityIntelligenceState {
  const requiredErrors: string[] = [];
  for (const name of REQUIRED_QI_SIGNALS) {
    const signal = signals[name] as Signal<unknown>;
    if (signal.error !== null) requiredErrors.push(`${name}: ${signal.error}`);
  }

  const degraded = [
    ...Object.entries(signals)
      .filter(([name]) => !(REQUIRED_QI_SIGNALS as readonly string[]).includes(name))
      .filter(([, signal]) => (signal as Signal<unknown>).error !== null)
      .map(([name]) => name),
    ...extraDegraded,
  ];

  return {
    available: requiredErrors.length === 0,
    error: requiredErrors.length > 0 ? `quality intelligence is unavailable: ${requiredErrors.join('; ')}` : null,
    generatedAt: new Date().toISOString(),
    degraded,
    ...signals,
  };
}

/**
 * Total failure: every signal is `failed` with the same reason.
 *
 * Used when history itself cannot be read. Because history is the input to everything else, there is
 * nothing meaningful to compute — but every signal still carries the envelope so a consumer never
 * has to handle a bare `null` next to an envelope.
 */
function unavailableQi(reason: string): QualityIntelligenceState {
  return assembleQi({
    policy: failed(reason),
    failureGate: failed(reason),
    slo: failed(reason),
    failureClusters: failed(reason),
    recurrence: failed(reason),
    alerts: failed(reason),
    metrics: failed(reason),
    recommendations: failed(reason),
    risks: failed(reason),
    anomalies: failed(reason),
    trend: failed(reason),
  });
}

export function buildQualityIntelligenceState(paths: QualityIntelligencePaths = {}): QualityIntelligenceState {
  const historyDir = paths.historyDir ?? HISTORY_DIR;
  const failuresDir = paths.failuresDir ?? FAILURES_DIR;
  const metricsDir = paths.metricsDir ?? METRICS_DIR;
  const quarantinePath = paths.quarantinePath ?? QUARANTINE_PATH;
  const alertRulesPath = paths.alertRulesPath ?? ALERT_RULES_PATH;

  try {
    // ---- history (required) ---------------------------------------------------------------
    // A corrupt history store fails the whole panel: without it there is nothing to compare.
    let entries: HistoryEntry[];
    try {
      entries = historyStoreForMaintenance(historyDir).loadHistory();
    } catch (error) {
      return unavailableQi(`history store is corrupt or unreadable: ${failureMessage(error)}`);
    }

    const trend = wrapTrend(buildTrendState(historyDir));

    // ---- failure gate (required) ----------------------------------------------------------
    let failureGate: Signal<HistoryFailureGate>;
    try {
      failureGate = ok(evaluateHistoryFailureGate(entries));
    } catch (error) {
      failureGate = failed(`failure gate could not be evaluated: ${failureMessage(error)}`);
    }

    // ---- insufficient evidence: unseeded, never corrupt -------------------------------------
    // Fewer than two usable executions means there is no baseline to compare against. That is a
    // fresh checkout, so every signal below is `unseeded()` — carrying no error, because nothing is
    // wrong. The gate still reports, since it needs no baseline.
    // Phase 18.4 (S2): the latest-two-execution selection lives in reporting/history.ts — the
    // dashboard consumes it here, never reimplements it.
    const { baseline, current } = latestTwoExecutionRuns(entries);
    if (baseline === null || current === null) {
      return assembleQi({
        policy: unseeded(),
        failureGate,
        slo: unseeded(),
        failureClusters: unseeded(),
        recurrence: unseeded(),
        alerts: unseeded(),
        metrics: unseeded(),
        recommendations: unseeded(),
        risks: unseeded(),
        anomalies: unseeded(),
        trend,
      });
    }

    // ---- policy (required) ----------------------------------------------------------------
    let policy: Signal<TrendPolicyReport>;
    try {
      policy = ok(buildTrendPolicy(entries, baseline, current));
    } catch (error) {
      policy = failed(`trend policy could not be computed: ${failureMessage(error)}`);
    }

    const trendPoints = trend.available ? trend.data.points : [];
    const currentTrendPoint = trendPoints.length > 0 ? trendPoints[trendPoints.length - 1] : null;
    // Phase 18.4 (S1): the single-point SLO status lives in reporting/slo.ts — the dashboard
    // projects it here, never recomputes it.
    const sloPointStatus = buildSloPointStatus(currentTrendPoint?.passRate ?? null);

    // ---- SLO advisory signals: defect density and flake --------------------------------------
    // These two used to share one bare catch, so a corrupt flake registry silently removed the
    // defect-density card too. They are now resolved independently, and each names its own artifact.
    const executionHistory = classifyHistoryEntries(entries).executions;
    const failuresIndexPath = join(failuresDir, FAILURES_INDEX_FILENAME);
    const failuresStoreSeeded = existsSync(failuresIndexPath);

    // An absent quarantine file is a legitimate empty registry — nothing is quarantined — not missing
    // evidence, so flake analytics still resolve. Only a present-but-unreadable file is a failure.
    // Phase 18.4 (S8): the file is read through reporting/flake.ts, never directly.
    const quarantineRegistry: Signal<FlakeQuarantineRegistry> = resolveAdvisory(
      true,
      `quarantine registry (${quarantinePath})`,
      () => loadQuarantineRegistry(quarantinePath),
    );

    const sloAnalytics: Signal<SloAnalytics> = quarantineRegistry.available
      ? resolveAdvisory(failuresStoreSeeded, `failure cluster store index (${failuresIndexPath})`, () => {
          const failuresStore = new FailuresStore(failuresDir);
          const failureClusterObservations = failuresStore
            .loadAllClusters()
            .reduce((sum, cluster) => sum + cluster.occurrenceCount, 0);
          return buildSloAnalytics(
            executionHistory,
            analyzeFlakes(executionHistory, quarantineRegistry.data),
            failureClusterObservations,
            failuresStore.loadIndex().runCount,
          );
        })
      : failed(quarantineRegistry.error ?? 'quarantine registry is corrupt or unreadable');

    const defectDensity: Signal<QiDefectDensity> = derive(sloAnalytics, (analytics) => ({
      observedDefectDensityProxyPer100Tests: analytics.defectDensity.observedDefectDensityProxyPer100Tests,
      failureClusterDensityPer100Tests: analytics.defectDensity.failureClusterDensityPer100Tests,
    }));

    // Flake reads the registry directly, so an unseeded failure store never suppresses it — the two
    // advisory signals are independent by design.
    const flake: Signal<QiFlake> = derive(
      derive(quarantineRegistry, (registry) => analyzeFlakes(executionHistory, registry)),
      (flakeAnalytics) => ({
        flakeRatePercent: sloAnalytics.available ? sloAnalytics.data.flake.flakeRatePercent : null,
        quarantinedIds: flakeAnalytics.quarantinedIds,
      }),
    );

    // ---- top failure clusters (advisory) ---------------------------------------------------
    const failureClusters: Signal<QiFailureCluster[]> = resolveAdvisory(
      failuresStoreSeeded,
      `failure cluster store index (${failuresIndexPath})`,
      () =>
        new FailuresStore(failuresDir)
          .loadAllClusters()
          .sort((a, b) => b.occurrenceCount - a.occurrenceCount)
          .slice(0, 5)
          .map((cluster) => ({
            clusterId: cluster.clusterId,
            catalogId: cluster.catalogId,
            failureClass: cluster.failureClass,
            occurrenceCount: cluster.occurrenceCount,
            affectedTests: cluster.affectedTests,
            sampleFailureSummary: cluster.evidence.sampleFailureSummary,
          })),
    );

    // ---- cross-run failure recurrence (advisory), from the immutable cluster records ---------
    const recurrence: Signal<QiRecurrence> = resolveAdvisory(
      failuresStoreSeeded,
      `failure cluster store index (${failuresIndexPath})`,
      () => buildFailureRecurrence(new FailuresStore(failuresDir).loadAllRecords()),
    );

    // ---- metrics history (advisory) ---------------------------------------------------------
    // The latest record is kept for alert evaluation below so both consumers — this dashboard and
    // `scripts/eval-alerts.ts` — evaluate the identical record and therefore produce identical fired
    // alerts from the identical rules config. One store read serves both panels.
    const metricsIndexPath = join(metricsDir, METRICS_INDEX_FILENAME);
    let latestMetricsRecord: MetricsRecord | undefined;
    const metrics: Signal<QiMetrics> = resolveAdvisory(
      existsSync(metricsIndexPath),
      `metrics store index (${metricsIndexPath})`,
      () => {
        const records = new MetricsStore(metricsDir).loadRecords();
        if (records.length > 0) latestMetricsRecord = records[records.length - 1];
        return {
          points: records.map((record) => ({
            runId: record.runId,
            passed: record.suite.passed,
            failed: record.suite.failed,
            evaluated: record.suite.total,
          })),
        };
      },
    );

    // ---- alert rules (advisory), through the pure engine (reporting/metrics-alerts.ts) --------
    // This module is the single source of truth for rule normalization, field resolution and
    // comparison. It is deliberately evaluation only — no filesystem output and no exit-code
    // decision, both of which remain the CLI's responsibility.
    //
    // An absent rules file is unseeded config, not corruption: the store is healthy, there is simply
    // nothing configured to evaluate. Previously that case and a corrupt file both produced a bare
    // `null`, which is the conflation Phase 18.3 exists to remove.
    // Phase 18.4 (S8): rules are read through reporting/metrics-alerts.ts, never directly.
    // Absent config is unseeded (nothing configured to evaluate); present-but-unreadable is a
    // named failure. The messages match the previous resolveAdvisory wording exactly.
    const alerts: Signal<QiAlerts> = (() => {
      let loaded: ReturnType<typeof loadAlertRules>;
      try {
        loaded = loadAlertRules(alertRulesPath);
      } catch (error) {
        return failed<QiAlerts>(`alert rules (${alertRulesPath}) is corrupt or unreadable: ${failureMessage(error)}`);
      }
      if (loaded === null || latestMetricsRecord === undefined) return unseeded<QiAlerts>();
      return ok<QiAlerts>({
        schemaVersion: METRICS_ALERT_SCHEMA_VERSION,
        checked: loaded.rules.length,
        fired: evaluateAlertRules(latestMetricsRecord!, loaded.rules),
      });
    })();

    // ---- slo (required) ---------------------------------------------------------------------
    // The SLO itself needs only the trend point, so it stays available even when the advisory
    // defect-density and flake signals do not resolve. Those two ride along as nullable payloads,
    // exactly as before, so the panel keeps its existing shape.
    const slo: Signal<QiSlo> = ok({
      targetPassRatePercent: SLO_TARGET_PASS_RATE_PERCENT,
      currentPassRate: sloPointStatus.currentPassRate,
      met: sloPointStatus.met,
      errorBudgetPercent: SLO_ERROR_BUDGET_PERCENT,
      errorBudgetConsumedPercent: sloPointStatus.errorBudgetConsumedPercent,
      errorBudgetRemainingPercent: sloPointStatus.errorBudgetRemainingPercent,
      defectDensity: defectDensity.available ? defectDensity.data : null,
      flake: flake.available ? flake.data : null,
    });

    // Build deterministic QA recommendations (AI-ready, safety-controlled, evidence-backed)
    // The envelopes are unwrapped here, at the boundary: an unresolved signal is handed to the pure
    // module as `null`, which is the shape it already understands, so no rule has to learn about them.
    let recommendations: Signal<QiRecommendation[]>;
    try {
      recommendations = ok(
        buildRecommendations({
          policy: policy.available ? policy.data : null,
          failureGate: failureGate.available ? failureGate.data : null,
          slo: slo.available ? slo.data : null,
          failureClusters: failureClusters.available ? failureClusters.data : null,
          alerts: alerts.available ? alerts.data : null,
          metrics: metrics.available ? metrics.data : null,
          trend: trend.available ? trend.data : null,
        }),
      );
    } catch (error) {
      // `buildRecommendations` is documented never to throw, so this is a genuine unexpected fault.
      recommendations = failed(`recommendations could not be computed: ${failureMessage(error)}`);
    }

    // Per-test risk scores and anomaly detection (deterministic, reuse existing evidence).
    // Resolved independently: previously one shared catch let a risk-score failure blank the anomaly
    // panel as well, so a single bad manifest cost two panels and reported neither.
    const risks: Signal<QiRisk[]> = resolveAdvisory(true, 'risk scores', () =>
      buildRiskScores(entries).slice(0, 20),
    );

    const anomalies: Signal<QiAnomaly[]> = resolveAdvisory(true, 'anomaly detection', () =>
      detectAnomalies(
        trendPoints.map((point) => ({ runId: point.runId, passRate: point.passRate })),
        metrics.available ? metrics.data.points.map((point) => ({ runId: point.runId, evaluated: point.evaluated })) : null,
      ),
    );

    return assembleQi(
      { policy, failureGate, slo, failureClusters, recurrence, alerts, metrics, recommendations, risks, anomalies, trend },
      // `defectDensity` and `flake` are advisory and ride inside the slo payload, so they are reported
      // through `degraded` under their dotted names rather than as top-level signals.
      [
        ...(defectDensity.error === null ? [] : ['slo.defectDensity']),
        ...(flake.error === null ? [] : ['slo.flake']),
      ],
    );
  } catch (error) {
    // Defensive net: nothing above is expected to throw now that every signal is wrapped, but an
    // unexpected fault must still fail closed rather than escaping to the HTTP layer as a 500.
    return unavailableQi(`quality intelligence is unavailable: ${failureMessage(error)}`);
  }
}

/* -------------------------------------------------------------------- system --- */

interface BrowserState {
  available: boolean;
  results: { browser: string; verdict: string; errorSignature: string | null }[];
}

function buildBrowserState(): BrowserState {
  const report = readLaunchReport(REPO_ROOT);
  if (report === null) return { available: false, results: [] };
  return {
    available: true,
    results: report.results.map((result) => ({
      browser: result.browser,
      verdict: result.verdict,
      errorSignature: result.errorSignature,
    })),
  };
}

interface EnvironmentState {
  available: boolean;
  generatedAt: string | null;
  phase: string | null;
  distro: string | null;
  arch: string | null;
  cpuCount: number | null;
  nodeVersion: string | null;
  playwrightVersion: string | null;
  browsersPath: string | null;
  warnings: string[];
}

function buildEnvironmentState(): EnvironmentState {
  const empty: EnvironmentState = {
    available: false,
    generatedAt: null,
    phase: null,
    distro: null,
    arch: null,
    cpuCount: null,
    nodeVersion: null,
    playwrightVersion: null,
    browsersPath: null,
    warnings: [],
  };
  const report = readJsonFile(join(ARTIFACTS_DIR, 'env', 'env-report.json'), isRecord);
  if (!isRecord(report)) return empty;
  const host = asRecord(report.host);
  const os = asRecord(report.os);
  const runtime = asRecord(report.runtime);
  const playwright = asRecord(report.playwright);
  const warningsRaw = asArray(report.warnings);
  const distroName = os === null ? null : str(os.distroName);
  const distroVersion = os === null ? null : str(os.distroVersion);
  return {
    available: true,
    generatedAt: str(report.generatedAt),
    phase: str(report.phase),
    distro: distroName !== null && distroVersion !== null ? `${distroName} ${distroVersion}` : null,
    arch: host === null ? null : str(host.arch),
    cpuCount: host === null ? null : num(host.cpuCount),
    nodeVersion: runtime === null ? null : str(runtime.node),
    playwrightVersion: playwright === null ? null : str(playwright.version),
    browsersPath: playwright === null ? null : str(playwright.browsersPath),
    warnings: warningsRaw?.map((value) => str(value)).filter((value): value is string => value !== null) ?? [],
  };
}

/* -------------------------------------------------------------------- routes --- */

interface StateRoot {
  generatedAt: string;
  placeholderOrigin: string;
  placeholderIsPlaceholder: boolean;
  current: CurrentState;
  catalog: CatalogState;
  latest: LatestState;
  history: HistoryState;
  browsers: BrowserState;
  environmentReport: EnvironmentState;
}

async function buildState(): Promise<StateRoot> {
  const current = await buildCurrentState();
  return {
    generatedAt: new Date().toISOString(),
    placeholderOrigin: PLACEHOLDER_ORIGIN,
    placeholderIsPlaceholder: true,
    current,
    catalog: buildCatalogState(),
    latest: buildLatestState(),
    history: buildHistoryState(),
    browsers: buildBrowserState(),
    environmentReport: buildEnvironmentState(),
  };
}

function contentTypeFor(filePath: string): string {
  return CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body, null, 2));
}

function sendFile(res: ServerResponse, absPath: string, contentType: string): void {
  let raw: Buffer;
  try {
    raw = readFileSync(absPath);
  } catch {
    sendJson(res, 404, { error: 'file not found' });
    return;
  }
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'Content-Length': String(raw.byteLength),
  });
  res.end(raw);
}

/** Normalize a requested evidence path to a stable relative form, or null when it cannot be one. */
function normalizeRelativePath(requested: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(requested);
  } catch {
    return null;
  }
  if (decoded === '' || decoded.startsWith('/') || decoded.includes('\0') || decoded.includes('\\')) return null;
  const segments = decoded.split('/');
  if (segments.some((segment) => segment === '..')) return null;
  const flattened = segments.filter((segment) => segment !== '' && segment !== '.').join('/');
  return flattened === '' ? null : flattened;
}

function resolveEvidencePath(requested: string, allowlist: ReadonlySet<string>): string | null {
  const normalized = normalizeRelativePath(requested);
  if (normalized === null || !allowlist.has(normalized)) return null;
  if (FORBIDDEN_EVIDENCE.some((pattern) => pattern.test(normalized))) return null;
  const absolute = resolve(ARTIFACTS_DIR, normalized);
  const rootPrefix = ARTIFACTS_DIR.endsWith(sep) ? ARTIFACTS_DIR : `${ARTIFACTS_DIR}${sep}`;
  if (!absolute.startsWith(rootPrefix)) return null;
  return absolute;
}

/* ------------------------------------------------ Phase 16.1: readiness & smoke run --- */

const LOCK_FILE = '/tmp/qa_run.lock';
const METADATA_FILE = '/tmp/qa_run_metadata.json';
const SMOKE_RUN_TIMEOUT_MS = 300_000; // 5 minutes

/** Active smoke-run child process, so the cancel endpoint can kill it. */
let activeChild: ChildProcess | null = null;
/** Lock fd held for the full active smoke-run lifetime; released only on run end. */
let activeLockFd: number | null = null;
/** Base metadata of the active run; terminal patches are merged onto it. */
interface ActiveRunMetadata {
  runId: string;
  pid: number;
  startTime: string;
  status: string;
  phase: string;
}
let activeRunMetadata: ActiveRunMetadata | null = null;
/** True once a terminal status has been recorded for the active run; first write wins. */
let activeRunSettled = false;

/**
 * Record the terminal status of the active run, retained until the next run
 * overwrites it. The first terminal write wins (e.g. an operator cancel is not
 * overwritten by the child's subsequent exit). Never deletes the metadata file.
 */
function writeTerminalMetadata(patch: Record<string, unknown>): boolean {
  if (activeRunSettled) return false;
  activeRunSettled = true;
  if (activeRunMetadata === null) return false;
  try {
    writeFileSync(METADATA_FILE, JSON.stringify({ ...activeRunMetadata, ...patch }));
  } catch {
    // Best-effort: the status file is advisory, the lock release below is what matters.
  }
  return true;
}

/**
 * Release the smoke-run lock without touching the metadata file, so the
 * terminal status survives for buildRunStatus() until the next run. Idempotent.
 */
function releaseSmokeRunLock(): void {
  activeChild = null;
  if (activeLockFd !== null) {
    try {
      closeSync(activeLockFd);
    } catch {
      // Best-effort cleanup
    }
    activeLockFd = null;
  }
  try {
    unlinkSync(LOCK_FILE);
  } catch {
    // Best-effort cleanup
  }
}

interface RunStatus {
  running: boolean;
  runId: string | null;
  status: string | null;
  phase: string | null;
  startTime: string | null;
  endTime: string | null;
  error: string | null;
}

function buildRunStatus(): RunStatus {
  // First, check if there's an active run (metadata file exists).
  try {
    const raw = readFileSync(METADATA_FILE, 'utf8');
    const data = JSON.parse(raw);
    if (data.status === 'running') {
      // A "running" record is only truthful while its owner is alive: the lock
      // is released exactly once, at run end. If the lock is absent or stale,
      // the owner died (crash/restart) and the run can never complete — report
      // it as interrupted. Read-only: the retained file is never rewritten here.
      const lockInfo = readLockInfo();
      if (!lockInfo.held || lockInfo.stale) {
        return {
          running: false,
          runId: data.runId ?? null,
          status: 'failed',
          phase: data.phase ?? null,
          startTime: data.startTime ?? null,
          endTime: data.endTime ?? null,
          error: 'interrupted (owner process gone)',
        };
      }
    }
    return {
      running: data.status === 'running',
      runId: data.runId ?? null,
      status: data.status ?? null,
      phase: data.phase ?? null,
      startTime: data.startTime ?? null,
      endTime: data.endTime ?? null,
      error: data.error ?? null,
    };
  } catch {
    // No active run — fall back to the latest recorded run manifest.
    const manifest = readLatestManifest();
    if (manifest !== null) {
      return {
        running: false,
        runId: manifest.run.runId,
        status: manifest.run.status,
        phase: 'cleanup',
        startTime: manifest.run.startedAt,
        endTime: manifest.run.startedAt,
        error: null,
      };
    }
    return {
      running: false,
      runId: null,
      status: null,
      phase: null,
      startTime: null,
      endTime: null,
      error: null,
    };
  }
}
interface ReadinessState {
  ready: boolean;
  placeholderServer: boolean;
  placeholderOrigin: string;
  lockHeld: boolean;
  lockOwner: string | null;
  lockStale: boolean;
  browserAvailable: boolean;
  plan: PlanState | null;
}

function buildReadinessState(): ReadinessState {
  const placeholderServer = isPlaceholderServerReachable();
  const lockInfo = readLockInfo();
  const launchReport = readLaunchReport();
  const browserAvailable = launchReport !== null && launchReport.results.some((r) => r.verdict === 'runs');

  let plan: PlanState | null = null;
  try {
    const config = qaConfig;
    const runPlan = buildRunPlan(config, TEST_CATALOG);
    plan = planState(runPlan);
  } catch {
    // Plan unavailable
  }

  return {
    ready: placeholderServer && (!lockInfo.held || lockInfo.stale) && browserAvailable,
    placeholderServer,
    placeholderOrigin: PLACEHOLDER_ORIGIN,
    lockHeld: lockInfo.held,
    lockOwner: lockInfo.owner,
    lockStale: lockInfo.stale,
    browserAvailable,
    plan,
  };
}

function isPlaceholderServerReachable(): boolean {
  // The placeholder server is configured to run on 127.0.0.1:4173 when
  // the baseUrl is the placeholder origin. We check the configuration.
  return isPlaceholderOrigin(qaConfig.baseUrl);
}

interface LockInfo {
  held: boolean;
  owner: string | null;
  stale: boolean;
}

function isLockStale(lockInfo: LockInfo): boolean {
  if (!lockInfo.held || lockInfo.owner === null) return false;
  const ownerPid = Number(lockInfo.owner);
  if (!Number.isInteger(ownerPid) || ownerPid <= 0) return false;
  // The dashboard's own live lock is never stale.
  if (ownerPid === process.pid) return false;
  try {
    // Signal 0 checks process existence without sending a signal.
    process.kill(ownerPid, 0);
    return false;
  } catch (err: unknown) {
    if (err instanceof Error && 'code' in err && (err as NodeJS.ErrnoException).code === 'ESRCH') {
      return true;
    }
    // EPERM (and any other error): a process exists that we cannot signal — treat as alive.
    return false;
  }
}

function readLockInfo(): LockInfo {
  let raw: string;
  try {
    raw = readFileSync(LOCK_FILE, 'utf8');
  } catch {
    return { held: false, owner: null, stale: false };
  }
  // Valid contract: JSON containing a numeric pid.
  try {
    const data: unknown = JSON.parse(raw);
    if (isRecord(data) && typeof data.pid === 'number' && Number.isInteger(data.pid) && data.pid > 0) {
      const info: LockInfo = { held: true, owner: String(data.pid), stale: false };
      info.stale = isLockStale(info);
      return info;
    }
    if (isRecord(data) && typeof data.pid === 'string' && data.pid.trim() !== '') {
      const pidNum = Number(data.pid.trim());
      if (Number.isInteger(pidNum) && pidNum > 0) {
        const info: LockInfo = { held: true, owner: String(pidNum), stale: false };
        info.stale = isLockStale(info);
        return info;
      }
    }
    // JSON but no usable pid — fail closed: held, unknown owner, never stale.
    return { held: true, owner: null, stale: false };
  } catch {
    // Not JSON: accept empty/plain-legacy content (bare pid string).
    const trimmed = raw.trim();
    if (trimmed !== '') {
      const pidNum = Number(trimmed);
      if (Number.isInteger(pidNum) && pidNum > 0) {
        const info: LockInfo = { held: true, owner: String(pidNum), stale: false };
        info.stale = isLockStale(info);
        return info;
      }
    }
    // Empty or corrupt lock content — fail closed: held, unknown owner, never stale.
    return { held: true, owner: null, stale: false };
  }
}

async function handleSmokeRun(res: ServerResponse): Promise<void> {
  // Check readiness first (before lock acquisition) — failed pre-launch validation
  // cannot leave a stale lock because the lock is not yet acquired.
  const readiness = buildReadinessState();
  if (!readiness.ready) {
    sendJson(res, 409, { error: 'not ready', readiness });
    return;
  }

  // Clean up stale lock if present — the owner process is dead.
  // Only the lock file is removed; the retained terminal metadata stays until
  // the new run below overwrites it.
  const lockInfo = readLockInfo();
  if (lockInfo.stale) {
    try { unlinkSync(LOCK_FILE); } catch { /* best-effort */ }
  }

  // Acquire lock atomically — only the dashboard owns the lock for the entire run lifetime.
  // The lock file always contains valid JSON with the numeric owner pid, written
  // immediately after the atomic O_CREAT|O_EXCL create. The fd stays open until
  // the child exits so the lock lifetime matches the run lifetime.
  let lockFd: number | null = null;
  try {
    lockFd = openSync(LOCK_FILE, 'wx');
  } catch (err: unknown) {
    if (err instanceof Error && 'code' in err && err.code === 'EEXIST') {
      sendJson(res, 409, { error: 'concurrent run in progress' });
      return;
    }
    sendJson(res, 500, { error: 'lock acquisition failed' });
    return;
  }
  try {
    writeSync(lockFd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
    activeLockFd = lockFd;
  } catch {
    try {
      if (lockFd !== null) closeSync(lockFd);
    } catch { /* best-effort */ }
    try { unlinkSync(LOCK_FILE); } catch { /* best-effort */ }
    sendJson(res, 500, { error: 'lock acquisition failed' });
    return;
  }

  // Lock acquired - write metadata (overwrites any retained terminal status).
  const runId = `smoke-${Date.now()}`;
  const metadata: ActiveRunMetadata = {
    runId,
    pid: process.pid,
    startTime: new Date().toISOString(),
    status: 'running',
    phase: 'health',
  };
  activeRunMetadata = metadata;
  activeRunSettled = false;
  let child: ChildProcess;
  try {
    writeFileSync(METADATA_FILE, JSON.stringify(metadata));
    // Spawn the smoke run (fixed approved configuration; no request-derived input).
    child = spawn('npx', ['playwright', 'test', '--project=chromium-desktop'], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      detached: false,
    });
  } catch {
    // Fail safely without bricking future triggers: drop the partially
    // initialized run state, release the lock via the standard lifecycle,
    // and report a clean error. The retained terminal metadata is untouched.
    activeRunMetadata = null;
    activeRunSettled = false;
    releaseSmokeRunLock();
    sendJson(res, 500, { error: 'smoke run failed to start' });
    return;
  }

  activeChild = child;

  // Wait for completion and update status — the lock is retained until the
  // child exits, and the terminal metadata is retained after that until the
  // next run overwrites it. Lock release and metadata retention are separate.
  // Handlers attach before the 202 is sent so even a response-write failure
  // cannot leave the child untracked with the lock held.
  const serverTimeout = setTimeout(() => {
    try { child.kill('SIGTERM'); } catch { /* best-effort */ }
    setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* best-effort */ } }, 5000);
    writeTerminalMetadata({ status: 'failed', phase: 'cleanup', error: 'timeout', endTime: new Date().toISOString() });
    releaseSmokeRunLock();
  }, SMOKE_RUN_TIMEOUT_MS);

  child.on('close', (code) => {
    clearTimeout(serverTimeout);
    const finalStatus = code === 0 ? 'passed' : 'failed';
    writeTerminalMetadata({ status: finalStatus, phase: 'cleanup', endTime: new Date().toISOString() });
    releaseSmokeRunLock();
  });

  child.on('error', (err) => {
    clearTimeout(serverTimeout);
    writeTerminalMetadata({ status: 'failed', phase: 'cleanup', error: String(err), endTime: new Date().toISOString() });
    releaseSmokeRunLock();
  });

  sendJson(res, 202, { runId, status: 'started', pid: child.pid });
}

async function handleSmokeRunCancel(res: ServerResponse): Promise<void> {
  const lockInfo = readLockInfo();
  if (!lockInfo.held || lockInfo.stale) {
    sendJson(res, 404, { error: 'no active run to cancel' });
    return;
  }

  if (activeChild === null) {
    // No tracked child: never touch a live foreign lock, or mutual exclusion
    // breaks and two smoke runs could overlap. Only our own untracked lock
    // may be released; anything else is reported as a conflict with the lock
    // preserved byte-for-byte. Metadata is always retained.
    if (lockInfo.owner !== null && lockInfo.owner === String(process.pid)) {
      releaseSmokeRunLock();
      sendJson(res, 404, { error: 'no active run to cancel' });
      return;
    }
    sendJson(res, 409, { error: 'concurrent run in progress' });
    return;
  }

  // Record the cancellation first so the child's subsequent exit cannot
  // overwrite it, then kill with SIGTERM and a 5s SIGKILL fallback.
  // The child's close handler releases the lock.
  writeTerminalMetadata({ status: 'cancelled', phase: 'cleanup', error: 'cancelled by operator', endTime: new Date().toISOString() });
  try { activeChild.kill('SIGTERM'); } catch { /* best-effort */ }
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(() => {
      try { activeChild?.kill('SIGKILL'); } catch { /* best-effort */ }
      resolve();
    }, 5000);
    activeChild!.once('close', () => {
      clearTimeout(timeout);
      resolve();
    });
  });

  sendJson(res, 200, { runId: 'cancelled', status: 'cancelled' });
}

async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const allowedMethods = ['GET', 'HEAD', 'POST'];
  if (!allowedMethods.includes(req.method ?? '')) {
    sendJson(res, 405, { error: 'method not allowed; the dashboard is read-only' });
    return;
  }
  let url: URL;
  try {
    url = new URL(req.url ?? '/', 'http://dashboard.local');
  } catch {
    sendJson(res, 400, { error: 'bad request' });
    return;
  }
  const { pathname } = url;

  if (pathname === '/') {
    sendFile(res, join(WEB_DIR, 'index.html'), contentTypeFor('index.html'));
    return;
  }
  if (pathname === '/app.js') {
    sendFile(res, join(WEB_DIR, 'app.js'), contentTypeFor('app.js'));
    return;
  }
  if (pathname === '/app.css') {
    sendFile(res, join(WEB_DIR, 'app.css'), contentTypeFor('app.css'));
    return;
  }

  if (pathname === '/arrival-assembly.js') {
    sendFile(res, join(WEB_DIR, 'arrival-assembly.js'), contentTypeFor('arrival-assembly.js'));
    return;
  }
  if (pathname === '/launch-space.js') {
    sendFile(res, join(WEB_DIR, 'launch-space.js'), contentTypeFor('launch-space.js'));
    return;
  }
  if (pathname === '/three.module.js') {
    sendFile(res, join(WEB_DIR, 'three.module.js'), contentTypeFor('three.module.js'));
    return;
  }
  if (pathname === '/three.core.js') {
    sendFile(res, join(WEB_DIR, 'three.core.js'), contentTypeFor('three.core.js'));
    return;
  }

  if (pathname === '/api/state') {
    sendJson(res, 200, await buildState());
    return;
  }

  if (pathname === '/api/trend') {
    sendJson(res, 200, buildTrendState());
    return;
  }

  if (pathname === '/api/quality-intelligence') {
    sendJson(res, 200, buildQualityIntelligenceState());
    return;
  }

  // --- Phase 19: Observatory read-only API ---

  if (pathname === '/api/observatory/runs') {
    const overrides = parseObservatoryOverrides(url.search);
    const historyDir = overrides.historyDir ?? HISTORY_DIR;
    sendJson(res, 200, wrapTrend(buildTrendState(historyDir)));
    return;
  }

  if (pathname === '/api/observatory/catalog') {
    try {
      const report = buildCatalogReport();
      sendJson(res, 200, ok(report));
    } catch (error) {
      sendJson(res, 200, failed(`catalog report could not be computed: ${failureMessage(error)}`));
    }
    return;
  }

  if (pathname === '/api/observatory/metrics') {
    const overrides = parseObservatoryOverrides(url.search);
    const metricsDir = overrides.metricsDir ?? METRICS_DIR;
    const metricsIndexPath = join(metricsDir, METRICS_INDEX_FILENAME);
    const metrics: Signal<QiMetrics> = resolveAdvisory(
      existsSync(metricsIndexPath),
      `metrics store index (${metricsIndexPath})`,
      () => {
        const records = new MetricsStore(metricsDir).loadRecords();
        return {
          points: records.map((record) => ({
            runId: record.runId,
            passed: record.suite.passed,
            failed: record.suite.failed,
            evaluated: record.suite.total,
          })),
        };
      },
    );
    sendJson(res, 200, metrics);
    return;
  }

  if (pathname === '/api/observatory/baseline') {
    const overrides = parseObservatoryOverrides(url.search);
    const historyDir = overrides.historyDir ?? HISTORY_DIR;
    const trend = buildTrendState(historyDir);
    if (!trend.available) {
      sendJson(res, 200, failed(trend.error ?? 'history store is corrupt or unreadable'));
      return;
    }
    const points = trend.points;
    const latestPoint = points.length > 0 ? points[points.length - 1] : null;
    const status = buildSloPointStatus(latestPoint?.passRate ?? null);
    sendJson(res, 200, ok(status));
    return;
  }

  if (pathname === '/api/observatory/quarantine') {
    const overrides = parseObservatoryOverrides(url.search);
    const quarantinePath = overrides.quarantinePath ?? QUARANTINE_PATH;
    const registry: Signal<FlakeQuarantineRegistry> = resolveAdvisory(
      true,
      `quarantine registry (${quarantinePath})`,
      () => loadQuarantineRegistry(quarantinePath),
    );
    sendJson(res, 200, registry);
    return;
  }

  if (pathname === '/api/observatory/failure-clusters') {
    const overrides = parseObservatoryOverrides(url.search);
    const failuresDir = overrides.failuresDir ?? FAILURES_DIR;
    const failuresIndexPath = join(failuresDir, FAILURES_INDEX_FILENAME);
    const clusters: Signal<QiFailureCluster[]> = resolveAdvisory(
      existsSync(failuresIndexPath),
      `failure cluster store index (${failuresIndexPath})`,
      () => {
        const store = new FailuresStore(failuresDir);
        // Fail-closed on a present-but-corrupt index via the Phase 18 store loader.
        // loadAllClusters() derives from records/ and never opens the index, so without
        // this the corrupt file above would be ignored and reported as a resolved empty list.
        store.loadIndex();
        return store
          .loadAllClusters()
          .sort((a, b) => b.occurrenceCount - a.occurrenceCount)
          .slice(0, 5)
          .map((cluster) => ({
            clusterId: cluster.clusterId,
            catalogId: cluster.catalogId,
            failureClass: cluster.failureClass,
            occurrenceCount: cluster.occurrenceCount,
            affectedTests: cluster.affectedTests,
            sampleFailureSummary: cluster.evidence.sampleFailureSummary,
          }));
      },
    );
    sendJson(res, 200, clusters);
    return;
  }

  if (pathname === '/api/run/latest') {
    const manifest = readLatestManifest();
    if (manifest === null) {
      sendJson(res, 404, { error: latestManifestError() });
      return;
    }
    sendJson(res, 200, manifest);
    return;
  }

  // Phase 16.1: run status endpoint
  if (pathname === '/api/run/status') {
    sendJson(res, 200, buildRunStatus());
    return;
  }

   // Phase 16.1: smoke run trigger — must be before the generic /api/run/:runId route.
   if (pathname === '/api/run/smoke' && req.method === 'POST') {
     await handleSmokeRun(res);
     return;
   }

   // Phase 16.2: smoke run cancel
   if (pathname === '/api/run/smoke/cancel' && req.method === 'POST') {
     await handleSmokeRunCancel(res);
     return;
   }

   if (pathname.startsWith('/api/run/')) {
    const runId = pathname.slice('/api/run/'.length);
    const manifest = getRunManifest(HISTORY_DIR, runId);
    if (manifest === null) {
      sendJson(res, 404, { error: `no recorded run for id "${runId}"` });
      return;
    }
    sendJson(res, 200, manifest);
    return;
  }

  if (pathname.startsWith('/evidence/')) {
    const latest = readLatestManifest();
    const allowlist = new Set<string>(latest?.tests.flatMap((record) => record.evidencePaths ?? []) ?? []);
    const requested = pathname.slice('/evidence/'.length);
    const absPath = resolveEvidencePath(requested, allowlist);
    if (absPath === null) {
      sendJson(res, 404, { error: 'no recorded evidence at that path' });
      return;
    }
    sendFile(res, absPath, contentTypeFor(absPath));
    return;
  }

  // --- Phase 16.1: Guided First-Run & Safe-Run Trigger ---

  if (pathname === '/api/readiness') {
    sendJson(res, 200, buildReadinessState());
    return;
  }

  sendJson(res, 404, { error: 'not found — the dashboard serves /, /app.js, /app.css, /launch-space.js, /api/* and /evidence/*' });
}

/**
 * Whether this file is the process entry point, rather than a module something else imported.
 *
 * ESM has no `require.main`, so the comparison is between this module's own resolved path and the
 * script Node was launched with (`process.argv[1]`). Both sides go through `realpathSync` because a
 * symlinked checkout — a `node_modules/.bin` shim, a pnpm store link, `/tmp` on macOS — resolves to
 * two different absolute paths for the very same file, and a plain string comparison would leave the
 * dashboard refusing to start for a reason that looks like a port conflict.
 *
 * Every failure path resolves to `false`. An entry point that cannot be resolved is treated as "this
 * was imported", because the one thing this guard must never do is bind a port that an importing
 * caller never asked for: a dashboard that stays silent is a smaller failure than a listener that
 * collides with a second worker's.
 */
function isProcessEntryPoint(): boolean {
  const entry = process.argv[1];
  if (entry === undefined || entry === '') return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const HEADLINE = '='.repeat(72);
  const environments = Object.values(ENVIRONMENTS)
    .map((environment) => `${environment.name} (${environment.safetyClass}, ${environment.testScope === 'all' ? 'all tests' : 'read-only health'})`)
    .join('\n  ');
  process.stdout.write(
    [
      '',
      HEADLINE,
      'COHABIT QA LAB — DASHBOARD',
      HEADLINE,
      '',
      `  open:    http://127.0.0.1:${resolveDashboardPort()}`,
      '',
      '  The dashboard is LOCAL-FIRST and safety-scoped. It presents the evidence the QA Lab',
      '  already records (artifacts/run-manifest.json, artifacts/history, the catalog).',
      '',
      '  The dashboard can also launch the single approved safe local Chromium smoke run.',
      '  Full/manual suite execution still uses the npm scripts in a terminal:',
      '    npm run qa:smoke      smoke suite on chromium',
      '    npm run qa:all        every project configured for this host',
      '    npm run report        print the latest run report',
      '    npm run preflight     what a run would do, without running anything',
      '',
      '  Recognised target environments:',
      `    ${environments}`,
      '',
    ].join('\n'),
  );
  const port = resolveDashboardPort();
  // Created here rather than at module scope so that importing this file leaves no server object
  // behind at all, not merely an unlistened one.
  const server = createServer((req: IncomingMessage, res: ServerResponse): void => {
    handleRequest(req, res).catch((error: unknown) => {
      process.stderr.write(`dashboard: unhandled request error: ${String(error)}\n`);
      if (!res.headersSent) sendJson(res, 500, { error: 'internal dashboard error' });
    });
  });
  server.on('error', (error: NodeJS.ErrnoException): void => {
    // Fail loudly with the OS reason (EADDRINUSE, EACCES, …) and a non-zero exit so a caller that
    // spawned this server can distinguish "port taken by someone else" from "never started".
    process.stderr.write(`dashboard: failed to listen on ${port === 0 ? 'an OS-assigned port' : port}: ${error.code ?? ''} ${error.message}\n`);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', (): void => {
    // The bound port is the source of truth: when 0 was requested the OS picked an ephemeral one,
    // and a caller that guessed a fixed port would otherwise talk to the wrong service.
    const address = server.address();
    const boundPort = typeof address === 'object' && address !== null ? address.port : port;
    process.stdout.write(`dashboard: listening on http://127.0.0.1:${boundPort}\n`);
  });
}

if (isProcessEntryPoint()) void main();
