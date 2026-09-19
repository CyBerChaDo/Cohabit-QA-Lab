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
 *   - GET /api/trend   pass-rate trend over recorded execution runs, plus the newest run's
 *                      catalog delta against the one before it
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
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ENVIRONMENTS, PLACEHOLDER_ORIGIN } from '../configuration/environments.ts';
import { ARTIFACTS_ROOT } from '../configuration/artifacts.ts';
import { TEST_CATALOG } from '../test-cases/index.ts';
import { countsTowardTotalCoverage, isAutomated } from '../test-cases/types.ts';
import { DOMAINS } from '../test-cases/domains.ts';
import { HISTORY_STORE_DIR, historyStoreForMaintenance } from '../reporting/history-boundary.ts';
import { classifyHistoryEntries, historyRunKind, type HistoryEntry } from '../reporting/history.ts';
import {
  buildTrendPoints,
  compareLatestToPrevious,
  summarizeTrend,
  type TrendComparison,
  type TrendPoint,
  type TrendSummary,
} from '../reporting/trend.ts';
import { findRunCompletenessDefect, findRunCoverageDefect, type RunManifest } from '../reporting/manifest.ts';
import { readLaunchReport } from '../helpers/browser-verdicts.ts';
import { isPlaceholderOrigin } from '../helpers/origin.ts';
import type { QaConfig } from '../configuration/env.ts';
import type { RunPlan } from '../configuration/plan.ts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_DIR = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = join(SERVER_DIR, 'web');
const ARTIFACTS_DIR = resolve(REPO_ROOT, ARTIFACTS_ROOT);
const HISTORY_DIR = resolve(REPO_ROOT, HISTORY_STORE_DIR);
const LATEST_MANIFEST_PATH = join(ARTIFACTS_DIR, 'run-manifest.json');

const DEFAULT_PORT = 4180;
const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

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
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65_536 ? parsed : DEFAULT_PORT;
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

function isRunManifest(value: unknown): value is RunManifest {
  if (!isRecord(value)) return false;
  if (!isRecord(value.run) || typeof value.run.runId !== 'string' || value.run.runId === '') return false;
  if (!Array.isArray(value.tests)) return false;
  if (!isRecord(value.totals)) return false;
  return true;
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

function buildCatalogState(): CatalogState {
  const live = TEST_CATALOG.filter(countsTowardTotalCoverage);
  const automated = live.filter(isAutomated);
  const byStatus: Record<string, number> = {};
  for (const status of ['automated', 'manual', 'planned', 'blocked', 'retired'] as const) {
    byStatus[status] = TEST_CATALOG.filter((testCase) => testCase.status === status).length;
  }
  const byDomain = DOMAINS.map((domain) => {
    const inDomain = live.filter((testCase) => testCase.feature === domain.code);
    return { code: domain.code, title: domain.title, automated: inDomain.filter(isAutomated).length, total: inDomain.length };
  });
  const byRisk = (['read-only', 'mutating', 'destructive'] as const).map((risk) => ({
    risk,
    count: live.filter((testCase) => testCase.riskClass === risk).length,
  }));
  return {
    catalogTotal: TEST_CATALOG.length,
    nonRetiredTotal: live.length,
    automatedTotal: automated.length,
    nonAutomatedTotal: live.length - automated.length,
    byStatus,
    byDomain,
    byRisk,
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

function buildHistoryState(): HistoryState {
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
    entries = historyStoreForMaintenance(HISTORY_DIR).loadHistory();
  } catch (error) {
    return { ...empty, error: `history store is corrupt or unreadable: ${error instanceof Error ? error.message : String(error)}` };
  }

  const { executions, invocations } = classifyHistoryEntries(entries);
  const cumulative = executions.reduce(
    (acc, entry) => ({
      runs: acc.runs + 1,
      tests: acc.tests + entry.manifest.tests.length,
      passed: acc.passed + entry.manifest.totals.passed,
      failed: acc.failed + entry.manifest.totals.failed,
      timedOut: acc.timedOut + entry.manifest.totals.timedOut,
      flaky: acc.flaky + entry.manifest.totals.flaky,
    }),
    { runs: 0, tests: 0, passed: 0, failed: 0, timedOut: 0, flaky: 0 },
  );

  const recent = [...entries]
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
    .slice(0, HISTORY_RECENT_LIMIT)
    .map(historyEntryBrief);

  return {
    available: true,
    error: null,
    totalEntries: entries.length,
    executions: executions.length,
    invocations: invocations.length,
    cumulative,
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

function buildTrendState(): TrendState {
  try {
    const entries = historyStoreForMaintenance(HISTORY_DIR).loadHistory();
    const points = buildTrendPoints(entries);
    return {
      available: true,
      error: null,
      generatedAt: new Date().toISOString(),
      summary: summarizeTrend(points),
      points,
      comparison: compareLatestToPrevious(entries),
      baselineBasis: 'previous execution run',
    };
  } catch (error) {
    return {
      available: false,
      error: `history store is corrupt or unreadable: ${error instanceof Error ? error.message : String(error)}`,
      generatedAt: new Date().toISOString(),
      summary: EMPTY_TREND_SUMMARY,
      points: [],
      comparison: null,
      baselineBasis: 'previous execution run',
    };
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

function readRecordedManifest(runId: string): RunManifest | null {
  if (!RUN_ID_PATTERN.test(runId)) return null;
  const value = readJsonFile(join(HISTORY_DIR, `${runId}.manifest.json`), isRunManifest);
  return value === null ? null : (value as RunManifest);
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

async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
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

  if (pathname === '/api/state') {
    sendJson(res, 200, await buildState());
    return;
  }

  if (pathname === '/api/trend') {
    sendJson(res, 200, buildTrendState());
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

  if (pathname.startsWith('/api/run/')) {
    const runId = pathname.slice('/api/run/'.length);
    const manifest = readRecordedManifest(runId);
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

  sendJson(res, 404, { error: 'not found — the dashboard serves /, /app.js, /app.css, /api/* and /evidence/*' });
}

const server = createServer((req: IncomingMessage, res: ServerResponse): void => {
  handleRequest(req, res).catch((error: unknown) => {
    process.stderr.write(`dashboard: unhandled request error: ${String(error)}\n`);
    if (!res.headersSent) sendJson(res, 500, { error: 'internal dashboard error' });
  });
});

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
      '  The dashboard is READ-ONLY and LOCAL-FIRST. It never runs tests, never starts',
      '  a browser, and never contacts Cohabit — it presents the evidence the QA Lab',
      '  already records (artifacts/run-manifest.json, artifacts/history, the catalog).',
      '',
      '  To run the suite from here instead, use the npm scripts in a terminal:',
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
  server.listen(port, '127.0.0.1');
}

void main();