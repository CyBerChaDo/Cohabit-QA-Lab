/**
 * OBS-003 — the observatory read-only API: fail-closed and error-path contract over HTTP.
 *
 * What this spec pins (Phase 19 Build 3, ADR-0042): that `/api/observatory/metrics`,
 * `/baseline`, `/quarantine` and `/failure-clusters` distinguish all three Phase 18.3 signal states
 * over a real socket — resolved, `unseeded` (evidence never recorded) and `failed` (evidence present
 * but unreadable) — and that a request can never mutate anything it read.
 *
 * Why this spec exists alongside OBS-001 and OBS-002, rather than repeating either:
 *
 *   - OBS-001 pins the fail-closed *semantics* in-process, driving `buildQualityIntelligenceState()`
 *     against isolated temp directories. It never binds a port, so the serialization path, the
 *     status codes and the route branches are outside its reach.
 *   - OBS-002 pins the *HTTP* contract against the repository's real evidence paths, which the
 *     observatory routes have no way to redirect. It therefore proves the resolved and naturally
 *     unseeded arms, but cannot manufacture a corrupt artifact without editing real evidence.
 *
 * The gap is exactly the failure arms: a present-but-broken store reaching a consumer as anything
 * other than a named failure. Closing it requires isolated evidence, which requires a way to point
 * the routes at a temporary store. That seam is `parseObservatoryOverrides()` in
 * `dashboard/server.ts`, and it is deliberately narrow: an override is honoured only when the
 * resolved path sits under `/tmp/cohabit-obs-`, the same prefix this spec's fixtures use. Anything
 * else — a repository path, an absolute system path, a relative path — is ignored and the route
 * reads its normal default. The first test below pins that refusal, because a test seam that could
 * be pointed anywhere would be a defect, not a seam.
 *
 * Isolation: the spec spawns its own dashboard child bound to 127.0.0.1 on an OS-assigned
 * ephemeral port (`DASHBOARD_PORT=0`) and reads the bound port back from the child's stdout,
 * so the readiness check can never be aimed at an unrelated service that happens to sit on a
 * fixed port. The child's startup failure (exit code/signal, `EADDRINUSE`, captured stderr)
 * is detected explicitly instead of polling until timeout. The spec launches no browser,
 * contacts no external target and starts no run. Every fixture lives in a `mkdtemp` directory
 * under the accepted prefix and is removed in a `finally`.
 *
 * Read-only is enforced rather than assumed: the temporary evidence trees, the repository's own
 * recorded-evidence trees, and the global run-control paths are content-hashed before and after every
 * request this file makes and must be byte-identical.
 *
 * Expected values come from calling the same engine the route calls. Re-deriving an oracle here
 * would be the second implementation ADR-0042 forbids, and a test that computes its own expectation
 * cannot detect route/engine divergence.
 */

import { test, expect } from '../../fixtures/test.ts';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ARTIFACTS_ROOT } from '../../configuration/artifacts.ts';
import { FailuresStore, generateClusterId, type FailureCluster } from '../../reporting/failures.ts';
import { FLAKE_STORE_SCHEMA_VERSION, loadQuarantineRegistry } from '../../reporting/flake.ts';
import { historyStoreForMaintenance, recordRunToHistory } from '../../reporting/history-boundary.ts';
import { METRICS_STORE_SCHEMA_VERSION, MetricsStore } from '../../reporting/metrics.ts';
import { buildSloPointStatus } from '../../reporting/slo.ts';
import { buildTrendPoints } from '../../reporting/trend.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * The only path prefix `dashboard/server.ts` will accept as an evidence-path override.
 *
 * Mirrored here rather than imported: the server keeps the constant private, and a spec that
 * imported it would be asserting the server against itself. Each fixture asserts this prefix before
 * use, so a host with a non-`/tmp` `TMPDIR` fails with a legible reason instead of silently
 * exercising the default paths.
 */
const OVERRIDE_PREFIX = '/tmp/cohabit-obs-';

/**
 * The child dashboard binds to 127.0.0.1 on an OS-assigned ephemeral port (`DASHBOARD_PORT=0`).
 *
 * A fixed port per project (this file's earlier design, 4401–4403) let an unrelated service
 * squat on the port and answer the readiness probe: the test then mistook that service for its
 * own dashboard. With an OS-assigned port there is nothing to collide with, and the child
 * reports the bound port back on stdout (`dashboard: listening on http://127.0.0.1:<port>`),
 * which is the only address this file ever talks to.
 */

let child: ChildProcess | null = null;
let base = '';

/**
 * Read the port the child actually bound, from its stdout line
 * `dashboard: listening on http://127.0.0.1:<port>`. Resolves only on that line; rejects if the
 * child exits first, with its code/signal and captured stderr so the failure reason is explicit.
 */
function waitForBoundPort(proc: ChildProcess, timeoutMs: number): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    let settled = false;
    let stdout = '';
    let stderr = '';
    const finish = (fn: () => void): void => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        fn();
      }
    };
    const timer = setTimeout(() => {
      finish(() => reject(new Error(`isolated dashboard did not report a bound port within ${timeoutMs}ms\nchild stderr:\n${stderr || '(empty)'}`)));
    }, timeoutMs);
    proc.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
      const match = /dashboard: listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(stdout);
      if (match !== null) finish(() => resolve(Number(match[1])));
    });
    proc.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    proc.once('exit', (code, signal) => {
      finish(() => reject(new Error(`isolated dashboard exited before binding a port (code ${code ?? 'n/a'}, signal ${signal ?? 'n/a'})\nchild stderr:\n${stderr || '(empty)'}`)));
    });
    proc.once('error', (err) => {
      finish(() => reject(new Error(`isolated dashboard process error: ${err.message}`)));
    });
  });
}

/* ------------------------------------------------------------------ fixtures --- */

/** A throwaway evidence directory the override guard will accept. */
function evidenceDir(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `cohabit-obs-${label}-`));
  // Fail loudly and legibly rather than letting every assertion below report the wrong cause.
  expect(
    dir.startsWith(OVERRIDE_PREFIX),
    `fixture ${dir} is outside ${OVERRIDE_PREFIX}; the dashboard would ignore the override and read its default path`,
  ).toBe(true);
  return dir;
}

function quarantinePathFor(label: string): { dir: string; path: string } {
  const dir = evidenceDir(label);
  return { dir, path: join(dir, 'quarantine.json') };
}

/**
 * Seed two green execution runs into an isolated history store.
 *
 * `recordRunToHistory` refuses a manifest with no run id and refuses any record whose spec path is
 * not absolute, so the synthetic records carry an absolute path. The store directory is always
 * passed explicitly, which is also what keeps `findHistoryWriteIsolationViolations` (verify-catalog
 * check #13) satisfied: a test may never reach the production history default.
 */
function seedHistory(dir: string): void {
  const specFile = join(REPO_ROOT, 'tests', 'smoke', 'OBS-003.spec.ts');
  for (const [runId, startedAt] of [
    ['run-1', '2026-10-01T20:00:00.000Z'],
    ['run-2', '2026-10-01T21:00:00.000Z'],
  ] as const) {
    const tests = Array.from({ length: 10 }, (_, i) => ({
      catalogId: `OBS-${String(i + 1).padStart(3, '0')}`,
      kind: 'test' as const,
      title: `Synthetic passed ${i + 1}`,
      file: specFile,
      project: 'chromium-desktop',
      browser: 'chromium',
      tags: [],
      outcome: 'passed' as const,
      expectedStatus: 'passed' as const,
      durationMs: 1,
      retry: 0,
      workerIndex: 0,
      failureSummary: null,
    }));
    recordRunToHistory(
      {
        schemaVersion: 2,
        generatedAt: startedAt,
        run: { runId, startedAt, durationMs: 1, expectedTests: tests.length, status: 'completed' },
        target: { environment: 'local', safetyClass: 'local', baseUrlHost: '127.0.0.1', production: false },
        gitCommit: null,
        catalogSnapshot: { catalogTotal: 1, automatedTotal: 1, nonRetiredTotal: 1, nonAutomated: 0 },
        projects: ['chromium-desktop'],
        artifactPolicy: { name: 'restricted', trace: 'off', screenshot: 'off', video: 'off', storageState: 'forbidden', consoleLogs: 'off', networkBodies: 'off' },
        coverage: { catalogTotal: 1, nonRetiredTotal: 1, automatedTotal: 1, nonAutomated: 0, plannedEligible: 1, excludedByPolicy: 0, plannedCatalogIds: ['OBS-003'] },
        risk: {},
        excludedByPolicy: [],
        nonAutomatedList: [],
        policyViolations: [],
        totals: { total: tests.length, passed: tests.length, failed: 0, timedOut: 0, skipped: 0, interrupted: 0, flaky: 0 },
        setup: { projects: ['chromium-desktop'], authReuseVariants: [], totals: { total: 0, passed: 0, failed: 0 } },
        tests,
      } as never,
      dir,
    );
  }
}

function seedMetrics(dir: string, runId: string, passed: number, failed: number): void {
  const total = passed + failed;
  new MetricsStore(dir).record({
    schemaVersion: METRICS_STORE_SCHEMA_VERSION,
    runId,
    commit: 'obs003fixture',
    source: { manifest: 'artifacts/run-manifest.json', browserReport: 'artifacts/env/browser-launch-report.json' },
    run: { expectedTests: total, status: 'completed' },
    target: { environment: 'local', baseUrlHost: '127.0.0.1' },
    browsers: [{ browser: 'chromium', verdict: 'runs' }],
    suite: { total, passed, failed, timedOut: 0, skipped: 0, interrupted: 0, flaky: 0, expectedTests: total },
    setup: { total: 0, passed: 0, failed: 0 },
    policyViolations: [],
  });
}

function seedQuarantine(path: string): void {
  // Deliberately written out of id order, so a projection that preserved file order would be
  // distinguishable from the engine's own id ordering.
  writeFileSync(
    path,
    `${JSON.stringify(
      {
        schemaVersion: FLAKE_STORE_SCHEMA_VERSION,
        entries: [
          {
            id: 'OBS-002',
            reason: 'observed flaky in two recorded runs',
            evidenceRunIds: ['run-1', 'run-2'],
            approvedBy: 'obs003',
            createdAt: '2026-10-01T00:00:00.000Z',
            expiresAt: null,
          },
          {
            id: 'OBS-001',
            reason: 'observed flaky in two recorded runs',
            evidenceRunIds: ['run-2', 'run-1'],
            approvedBy: 'obs003',
            createdAt: '2026-10-01T00:00:00.000Z',
            expiresAt: null,
          },
        ],
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
}

function cluster(runId: string, catalogId: string, failureClass: string, signature: string, occurrenceCount: number): FailureCluster {
  return {
    clusterId: generateClusterId(catalogId, failureClass, signature),
    signature,
    catalogId,
    failureClass,
    affectedTests: [catalogId],
    affectedProjects: ['chromium-desktop'],
    affectedBrowsers: ['chromium'],
    runId,
    occurrenceCount,
    evidence: { sampleFailureSummary: signature, sampleTitles: [`${catalogId} failed`], sharedPatterns: [signature] },
    similarity: { method: 'normalized-signature', strength: 'exact', basis: 'These failures share the same normalized failure signature.' },
  };
}

/** Seed two clusters with different occurrence counts, so ordering is observable. */
function seedClusters(dir: string): void {
  new FailuresStore(dir).recordRun(
    [
      cluster('run-1', 'OBS-001', 'assertion', 'expected 2 to be 3', 1),
      cluster('run-1', 'OBS-002', 'timeout', 'timed out waiting for selector', 5),
    ],
    'run-1',
    '2026-10-01T20:00:00.000Z',
  );
}

/** Make a store present-but-unreadable: the arm that must never be reported as absence. */
function corruptFile(path: string): void {
  writeFileSync(path, '{ not json', 'utf8');
}

/* --------------------------------------------------------------- http harness --- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

interface HttpResult {
  status: number;
  contentType: string | null;
  body: unknown;
}

async function request(route: string, retries = 1): Promise<HttpResult> {
  let res: Response;
  try {
    res = await fetch(`${base}${route}`);
  } catch (err) {
    // Transport failure only (e.g. a pooled keep-alive socket the server idle-closed between
    // tests): retry exactly once. Any received HTTP response is returned as-is.
    if (retries > 0) return request(route, retries - 1);
    throw err;
  }
  const contentType = res.headers.get('content-type');
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, contentType, body };
}

async function waitForObservatory(timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    try {
      // Pure catalog math over TEST_CATALOG: answers on a checkout with no artifacts at all, so it
      // can never be the thing that is missing.
      const res = await fetch(`${base}/api/observatory/catalog`);
      if (res.ok) {
        // Readiness is the dashboard's expected JSON, not merely an HTTP response: an unrelated
        // service that answers 200 on this port must not be mistaken for the dashboard.
        const body = await res.json();
        if (isRecord(body) && 'available' in body && 'unseeded' in body) return;
        lastError = new Error('observatory readiness body is not a Signal envelope');
      } else {
        lastError = new Error(`observatory readiness returned ${res.status}`);
        await res.arrayBuffer();
      }
    } catch (err) {
      lastError = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`isolated dashboard did not become ready: ${String(lastError)}`);
}

/**
 * Assert a body is a well-formed `Signal<T>` envelope.
 *
 * The Phase 18.3 contract as one invariant rather than three arm-specific assertions: all four keys
 * are always present, `available` and `unseeded` are mutually exclusive, `error` is non-null exactly
 * when the signal failed, and `data` is non-null exactly when it resolved. A reader can therefore
 * never mistake an unseeded store for a corrupt one.
 */
function expectSignalEnvelope(body: unknown, label: string): void {
  expect(isRecord(body), `${label}: body must be a JSON object`).toBe(true);
  if (!isRecord(body)) return;
  expect(Object.keys(body).sort(), `${label}: envelope carries exactly the four Signal keys`).toEqual([
    'available',
    'data',
    'error',
    'unseeded',
  ]);
  expect(typeof body.available, `${label}: available must be a boolean`).toBe('boolean');
  expect(typeof body.unseeded, `${label}: unseeded must be a boolean`).toBe('boolean');
  const available = body.available as boolean;
  const unseeded = body.unseeded as boolean;
  expect(available && unseeded, `${label}: available and unseeded are mutually exclusive`).toBe(false);
  if (available) {
    expect(body.unseeded, `${label}: a resolved signal is never unseeded`).toBe(false);
    expect(body.error, `${label}: a resolved signal carries no error`).toBeNull();
    expect(body.data, `${label}: a resolved signal carries data`).not.toBeNull();
  } else if (unseeded) {
    expect(body.error, `${label}: an unseeded signal is not an error`).toBeNull();
    expect(body.data, `${label}: an unseeded signal carries no data`).toBeNull();
  } else {
    expect(typeof body.error, `${label}: a failed signal must name the artifact`).toBe('string');
    expect((body.error as string).length, `${label}: the failure reason must not be empty`).toBeGreaterThan(0);
    expect(body.data, `${label}: a failed signal carries no data`).toBeNull();
  }
}

/** Assert the `failed` arm specifically, and hand back its reason for the artifact assertion. */
function expectFailed(body: unknown, label: string): string {
  expectSignalEnvelope(body, label);
  if (!isRecord(body)) throw new Error(`${label}: body was not an object`);
  expect(body.available, `${label}: must fail closed`).toBe(false);
  expect(body.unseeded, `${label}: corrupt evidence is never reported as merely absent`).toBe(false);
  expect(body.data, `${label}: a failed signal carries no data`).toBeNull();
  return body.error as string;
}

function expectUnseeded(body: unknown, label: string): void {
  expectSignalEnvelope(body, label);
  if (!isRecord(body)) throw new Error(`${label}: body was not an object`);
  expect(body.available, `${label}: an absent store is not a resolution`).toBe(false);
  expect(body.unseeded, `${label}: an absent store is unseeded, not a failure`).toBe(true);
  expect(body.error, `${label}: nothing is wrong, so there is nothing to report`).toBeNull();
  expect(body.data, `${label}: an unseeded signal carries no data`).toBeNull();
}

/* ---------------------------------------------------------------- fingerprints --- */

/**
 * The recorded-evidence trees the routes can reach: the temporary ones this spec seeds, plus the
 * repository's own. `artifacts/` is deliberately not walked wholesale — only the paths the routes
 * actually open are in scope.
 */
const REPO_EVIDENCE_ROOTS = [
  join(REPO_ROOT, ARTIFACTS_ROOT, 'history'),
  join(REPO_ROOT, ARTIFACTS_ROOT, 'run-manifest.json'),
  join(REPO_ROOT, 'reporting', 'metrics'),
  join(REPO_ROOT, 'reporting', 'failures'),
  join(REPO_ROOT, 'reporting', 'flake'),
] as const;

/** Global run-control paths. A GET on a read-only route must not create, rewrite or remove them. */
const GLOBAL_RUN_PATHS = ['/tmp/qa_run.lock', '/tmp/qa_run_metadata.json'] as const;

/** Content fingerprint of every file under the given roots, plus the global run-control paths. */
function fingerprint(roots: readonly string[]): string {
  const parts: string[] = [];

  const collect = (target: string): string[] => {
    if (!existsSync(target)) return [];
    const stats = statSync(target);
    if (!stats.isDirectory()) return [target];
    const found: string[] = [];
    for (const entry of readdirSync(target, { withFileTypes: true })) {
      found.push(...collect(join(target, entry.name)));
    }
    return found;
  };

  for (const root of roots) {
    for (const file of collect(root).sort()) {
      const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
      parts.push(`${file}:${hash}`);
    }
  }
  for (const path of GLOBAL_RUN_PATHS) {
    const state = existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : 'absent';
    parts.push(`${path}:${state}`);
  }
  return createHash('sha256').update(parts.join('\n')).digest('hex');
}

/* ----------------------------------------------------------------- lifecycle --- */

test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(90_000);
  const dashboardRunner = (process as { features: { typescript?: boolean } }).features.typescript
    ? process.execPath
    : join(REPO_ROOT, 'node_modules', '.bin', 'tsx');
  child = spawn(dashboardRunner, ['dashboard/server.ts'], {
    cwd: REPO_ROOT,
    // 0 = OS-assigned ephemeral port: the child can never collide with an unrelated service, and
    // it reports the bound port back on stdout.
    env: { ...process.env, DASHBOARD_PORT: '0' },
    shell: false,
    stdio: 'pipe',
  });
  try {
    const port = await waitForBoundPort(child, 20_000);
    base = `http://127.0.0.1:${port}`;
    await waitForObservatory(20_000);
  } catch (err) {
    try {
      child.kill('SIGKILL');
    } catch {
      // Best-effort: the child never became reachable.
    }
    child = null;
    throw err;
  }
});

test.afterAll(async () => {
  if (child === null) return;
  const proc = child;
  child = null;
  proc.kill('SIGTERM');
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // Best-effort: the child is already gone.
      }
      resolve();
    }, 5000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
});

/* ---------------------------------------------------------------------- tests --- */

test.describe('OBS-003 observatory fail-closed and error-path contract', () => {
  test('an evidence-path override outside the accepted prefix is ignored, so the seam cannot be aimed anywhere', { tag: ['@OBS-003'] }, async () => {
    const baseline = await request('/api/observatory/metrics');
    expectSignalEnvelope(baseline.body, 'default metrics (no override)');

    // Each of these would point the route at evidence it must never read through a test seam: a
    // system directory, the repository's own stores, and a relative path that `resolve()` would
    // anchor to the server's working directory. All are refused, so each response is the default.
    for (const rejected of ['/etc', '/', join(REPO_ROOT, 'reporting', 'metrics'), 'cohabit-obs-sneaky', '', '/tmp']) {
      const { status, body } = await request(`/api/observatory/metrics?metricsDir=${encodeURIComponent(rejected)}`);
      expect(status, `a refused override must still answer 200`).toBe(200);
      expectSignalEnvelope(body, `refused override ${JSON.stringify(rejected)}`);
      expect(body, `override ${JSON.stringify(rejected)} must not change what the route reads`).toEqual(baseline.body);
    }

    // The same guard covers the runs route, which shares the one parser.
    const runsDefault = await request('/api/observatory/runs');
    const runsRefused = await request('/api/observatory/runs?historyDir=%2Fetc');
    expectSignalEnvelope(runsRefused.body, 'refused runs override');
    expect(
      (runsRefused.body as Record<string, unknown>).available,
      'a refused history override must leave the runs route on its default store',
    ).toBe((runsDefault.body as Record<string, unknown>).available);
  });

  test('metrics: an absent store is unseeded, not corrupt', { tag: ['@OBS-003'] }, async () => {
    const dir = evidenceDir('metrics-unseeded');
    try {
      const { status, contentType, body } = await request(`/api/observatory/metrics?metricsDir=${encodeURIComponent(dir)}`);
      expect(status).toBe(200);
      expect(contentType ?? '').toContain('application/json');
      expectUnseeded(body, 'metrics (absent store)');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('metrics: a seeded store is the engine output verbatim', { tag: ['@OBS-003'] }, async () => {
    const dir = evidenceDir('metrics-seeded');
    try {
      seedMetrics(dir, 'run-1', 9, 1);
      seedMetrics(dir, 'run-2', 10, 0);
      const { body } = await request(`/api/observatory/metrics?metricsDir=${encodeURIComponent(dir)}`);
      expectSignalEnvelope(body, 'metrics (seeded store)');
      if (!isRecord(body)) throw new Error('metrics route did not return an object');
      expect(body.available, 'a seeded store resolves').toBe(true);
      // Equivalence oracle: the route projects the engine's records, it does not recompute them.
      const expected = {
        points: new MetricsStore(dir).loadRecords().map((record) => ({
          runId: record.runId,
          passed: record.suite.passed,
          failed: record.suite.failed,
          evaluated: record.suite.total,
        })),
      };
      expect(body.data).toEqual(expected);
      expect((body.data as { points: unknown[] }).points).toHaveLength(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('metrics: a present but unreadable store fails closed and names the artifact', { tag: ['@OBS-003'] }, async () => {
    const dir = evidenceDir('metrics-corrupt');
    try {
      corruptFile(join(dir, 'metrics-store.json'));
      const { status, body } = await request(`/api/observatory/metrics?metricsDir=${encodeURIComponent(dir)}`);
      expect(status, 'a corrupt store is still a 200 projection, not an HTTP error').toBe(200);
      const reason = expectFailed(body, 'metrics (corrupt store)');
      expect(reason, 'the failure must name the artifact an operator has to fix').toContain('metrics store index');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('baseline: an empty history store resolves with an all-null point status, not a failure', { tag: ['@OBS-003'] }, async () => {
    const dir = evidenceDir('baseline-empty');
    try {
      const { status, body } = await request(`/api/observatory/baseline?historyDir=${encodeURIComponent(dir)}`);
      expect(status).toBe(200);
      expectSignalEnvelope(body, 'baseline (empty history)');
      if (!isRecord(body)) throw new Error('baseline route did not return an object');
      expect(body.available, 'a fresh store is a valid store: it is empty, not broken').toBe(true);
      // A missing history index is a fresh store (reporting/history.ts), so the trend has no points
      // and the SLO point status is asked about a null pass rate — which is all-null, not a breach.
      expect(body.data).toEqual(buildSloPointStatus(null));
      const data = body.data as Record<string, unknown>;
      expect(data.currentPassRate, 'no run means no pass rate, never a fabricated 0 or 100').toBeNull();
      expect(data.met, 'no run cannot meet or breach an SLO').toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('baseline: a seeded history store projects the latest trend point through the SLO engine', { tag: ['@OBS-003'] }, async () => {
    const dir = evidenceDir('baseline-seeded');
    try {
      seedHistory(dir);
      const { body } = await request(`/api/observatory/baseline?historyDir=${encodeURIComponent(dir)}`);
      expectSignalEnvelope(body, 'baseline (seeded history)');
      if (!isRecord(body)) throw new Error('baseline route did not return an object');
      expect(body.available).toBe(true);

      // The route's own two steps, called here directly: the trend points, then the SLO point status.
      const points = buildTrendPoints(historyStoreForMaintenance(dir).loadHistory());
      const latest = points.length > 0 ? points[points.length - 1] : null;
      expect(body.data).toEqual(buildSloPointStatus(latest?.passRate ?? null));

      const data = body.data as Record<string, unknown>;
      expect(data.currentPassRate, 'two all-green runs give a 100% pass rate').toBe(100);
      expect(data.met, '100% meets the fixed 99% advisory SLO').toBe(true);
      expect(data.errorBudgetConsumedPercent, 'a perfect run consumes no error budget').toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('baseline: a corrupt history store fails closed instead of reporting a verdict', { tag: ['@OBS-003'] }, async () => {
    const dir = evidenceDir('baseline-corrupt');
    try {
      corruptFile(join(dir, 'index.json'));
      const { status, body } = await request(`/api/observatory/baseline?historyDir=${encodeURIComponent(dir)}`);
      expect(status).toBe(200);
      const reason = expectFailed(body, 'baseline (corrupt history)');
      expect(reason).toContain('history store is corrupt or unreadable');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('quarantine: an absent registry is the empty registry, never missing evidence (F7)', { tag: ['@OBS-003'] }, async () => {
    const { dir, path } = quarantinePathFor('quarantine-absent');
    try {
      const { status, body } = await request(`/api/observatory/quarantine?quarantinePath=${encodeURIComponent(path)}`);
      expect(status).toBe(200);
      expectSignalEnvelope(body, 'quarantine (absent registry)');
      if (!isRecord(body)) throw new Error('quarantine route did not return an object');
      // "Nothing is quarantined" is a healthy, computable state, so this route resolves even with
      // no file on disk — the one place absence is deliberately read as a valid empty value.
      expect(body.available, 'an absent registry resolves as the empty registry').toBe(true);
      expect(body.data).toEqual(loadQuarantineRegistry(path));
      const data = body.data as { schemaVersion: unknown; entries: unknown };
      expect(data.schemaVersion).toBe(FLAKE_STORE_SCHEMA_VERSION);
      expect(data.entries, 'nothing is quarantined').toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('quarantine: a seeded registry is projected verbatim, in the engine id order', { tag: ['@OBS-003'] }, async () => {
    const { dir, path } = quarantinePathFor('quarantine-seeded');
    try {
      seedQuarantine(path);
      const { body } = await request(`/api/observatory/quarantine?quarantinePath=${encodeURIComponent(path)}`);
      expectSignalEnvelope(body, 'quarantine (seeded registry)');
      if (!isRecord(body)) throw new Error('quarantine route did not return an object');
      expect(body.available).toBe(true);
      expect(body.data).toEqual(loadQuarantineRegistry(path));
      const data = body.data as { entries: Array<{ id: string; evidenceRunIds: string[] }> };
      // The file lists OBS-002 first; the engine sorts by id, and the projection inherits that
      // rather than preserving file order.
      expect(data.entries.map((entry) => entry.id)).toEqual(['OBS-001', 'OBS-002']);
      // The engine also normalises evidence run ids (deduplicated and sorted) on the way through.
      expect(data.entries[0]?.evidenceRunIds).toEqual(['run-1', 'run-2']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('quarantine: a present but unreadable registry fails closed and names the artifact', { tag: ['@OBS-003'] }, async () => {
    const { dir, path } = quarantinePathFor('quarantine-corrupt');
    try {
      corruptFile(path);
      const { status, body } = await request(`/api/observatory/quarantine?quarantinePath=${encodeURIComponent(path)}`);
      expect(status).toBe(200);
      const reason = expectFailed(body, 'quarantine (corrupt registry)');
      expect(reason).toContain('quarantine registry');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('failure-clusters: an absent cluster index is unseeded, not a failure', { tag: ['@OBS-003'] }, async () => {
    const dir = evidenceDir('clusters-unseeded');
    try {
      const { status, contentType, body } = await request(`/api/observatory/failure-clusters?failuresDir=${encodeURIComponent(dir)}`);
      expect(status).toBe(200);
      expect(contentType ?? '').toContain('application/json');
      expectUnseeded(body, 'failure-clusters (absent index)');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('failure-clusters: a seeded store is the top five by occurrence, in engine order', { tag: ['@OBS-003'] }, async () => {
    const dir = evidenceDir('clusters-seeded');
    try {
      seedClusters(dir);
      const { body } = await request(`/api/observatory/failure-clusters?failuresDir=${encodeURIComponent(dir)}`);
      expectSignalEnvelope(body, 'failure-clusters (seeded store)');
      if (!isRecord(body)) throw new Error('failure-clusters route did not return an object');
      expect(body.available).toBe(true);
      expect(body.data).toEqual(
        new FailuresStore(dir)
          .loadAllClusters()
          .sort((a, b) => b.occurrenceCount - a.occurrenceCount)
          .slice(0, 5)
          .map((item) => ({
            clusterId: item.clusterId,
            catalogId: item.catalogId,
            failureClass: item.failureClass,
            occurrenceCount: item.occurrenceCount,
            affectedTests: item.affectedTests,
            sampleFailureSummary: item.evidence.sampleFailureSummary,
          })),
      );
      const clusters = body.data as Array<{ clusterId: string; occurrenceCount: number }>;
      // The seeded counts are 1 and 5, so ordering is observable rather than incidental.
      expect(clusters.map((item) => item.occurrenceCount)).toEqual([5, 1]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('failure-clusters: a present but unreadable index fails closed and names the artifact', { tag: ['@OBS-003'] }, async () => {
    const dir = evidenceDir('clusters-corrupt');
    try {
      corruptFile(join(dir, 'cluster-index.json'));
      const { status, body } = await request(`/api/observatory/failure-clusters?failuresDir=${encodeURIComponent(dir)}`);
      expect(status).toBe(200);
      const reason = expectFailed(body, 'failure-clusters (corrupt index)');
      expect(reason).toContain('failure cluster store index');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('no observatory request starts a run or mutates recorded evidence', { tag: ['@OBS-003'] }, async () => {
    // Seed one directory per endpoint so the requests below read real temporary evidence rather
    // than falling through to the repository defaults, then prove nothing moved.
    const metrics = evidenceDir('ro-metrics');
    const failures = evidenceDir('ro-failures');
    const history = evidenceDir('ro-history');
    const quarantine = quarantinePathFor('ro-quarantine');
    const seeded = [metrics, failures, history, quarantine.dir];
    try {
      seedMetrics(metrics, 'run-1', 8, 2);
      seedClusters(failures);
      seedHistory(history);
      seedQuarantine(quarantine.path);

      const query = `metricsDir=${encodeURIComponent(metrics)}&failuresDir=${encodeURIComponent(failures)}&historyDir=${encodeURIComponent(history)}&quarantinePath=${encodeURIComponent(quarantine.path)}`;
      const beforeTemp = fingerprint(seeded);
      const beforeRepo = fingerprint(REPO_EVIDENCE_ROOTS);

      for (const route of [
        '/api/observatory/metrics',
        '/api/observatory/baseline',
        '/api/observatory/quarantine',
        '/api/observatory/failure-clusters',
      ]) {
        const { body } = await request(`${route}?${query}`);
        expectSignalEnvelope(body, `${route} (read-only pass)`);
      }

      expect(fingerprint(seeded), 'the temporary evidence trees must be byte-identical after every request').toBe(beforeTemp);
      expect(fingerprint(REPO_EVIDENCE_ROOTS), "the repository's own recorded evidence must be untouched").toBe(beforeRepo);
    } finally {
      for (const dir of seeded) rmSync(dir, { recursive: true, force: true });
    }
  });

  test('catalog binding: OBS-003 is automated and bound to this spec', { tag: ['@OBS-003'] }, () => {
    const entry = TEST_CATALOG.find((c) => c.id === 'OBS-003');
    expect(entry).toBeDefined();
    expect(entry?.status).toBe('automated');
    expect(entry?.specPath).toBe('tests/smoke/OBS-003.spec.ts');
    expect(entry?.feature).toBe('OBS');
    expect(entry?.category).toBe('api');
    expect(entry?.riskClass).toBe('read-only');
    expect(entry?.expectedSideEffects).toBe('none');
    expect(entry?.productionSafe, 'it describes the QA Lab observatory surface, not the product').toBe(false);
  });
});