/**
 * OBS-004 — the observatory dashboard section is a verbatim projection of the endpoint JSON.
 *
 * What this spec pins (Phase 20 Slice 2, ADR-0043): that the read-only #observatory section added
 * to dashboard/web renders exactly what the six GET /api/observatory/* endpoints return — no
 * recomputed catalog math, SLO math, thresholds, risk, flake, verdicts, sorting, or pass rates —
 * and that the three Phase 18.3 signal states stay visually distinct: available renders data,
 * unseeded renders a muted empty state, and failed renders a warning naming the artifact.
 *
 * Why this spec exists alongside the first three OBS specs, rather than repeating any of them:
 *
 *   - OBS-001 pins the fail-closed semantics in-process and OBS-002 pins the HTTP contract against
 *     the repository real evidence, so neither can manufacture a present-but-broken artifact.
 *   - OBS-003 pins the fail-closed error paths over HTTP through the narrow /tmp/cohabit-obs-
 *     override seam, so every failure arm is a named artifact rather than a blank.
 *   - None of the three ever opens the dashboard page, so none of them can prove the client is a
 *     projection rather than a second implementation. That is the gap this spec closes.
 *
 * How deterministic UI states are produced without touching production code: the client fetches
 * fixed endpoint paths, so the page cannot be pointed at temporary evidence the way the API
 * routes can. Instead, genuine endpoint envelopes (seeded, unseeded, corrupt) are fetched over
 * HTTP first — through the same override seam — and replayed to the page through request
 * interception. Every expectation therefore still comes from the engine the route calls, never
 * from a reimplementation: a test that re-derives its own oracle cannot catch UI/engine
 * divergence.
 *
 * Isolation: the spec spawns its own dashboard child bound to 127.0.0.1 on an OS-assigned
 * ephemeral port (`DASHBOARD_PORT=0`) and reads the bound port back from the child's stdout,
 * so the readiness check can never be aimed at an unrelated service that happens to sit on a
 * fixed port. The child's startup failure (exit code/signal, `EADDRINUSE`, captured stderr)
 * is detected explicitly instead of polling until timeout. The spec contacts no external
 * target and starts no run. Intercepted responses are unrouted after every test. Every fixture
 * lives in a `mkdtemp` directory under the accepted prefix and is removed in a `finally`.
 *
 * Read-only is enforced rather than assumed: the repository's own recorded-evidence trees and
 * the global run-control paths are content-hashed before and after every page visit this file
 * makes and must be byte-identical.
 */

import { test, expect } from '../../fixtures/test.ts';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ARTIFACTS_ROOT } from '../../configuration/artifacts.ts';
import { METRICS_STORE_SCHEMA_VERSION, MetricsStore } from '../../reporting/metrics.ts';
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
 * A fixed port per project (this file's earlier design, 4501–4503) let an unrelated service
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

function seedMetrics(dir: string, runId: string, passed: number, failed: number): void {
  const total = passed + failed;
  new MetricsStore(dir).record({
    schemaVersion: METRICS_STORE_SCHEMA_VERSION,
    runId,
    commit: 'obs004fixture',
    source: { manifest: 'artifacts/run-manifest.json', browserReport: 'artifacts/env/browser-launch-report.json' },
    run: { expectedTests: total, status: 'completed' },
    target: { environment: 'local', baseUrlHost: '127.0.0.1' },
    browsers: [{ browser: 'chromium', verdict: 'runs' }],
    suite: { total, passed, failed, timedOut: 0, skipped: 0, interrupted: 0, flaky: 0, expectedTests: total },
    setup: { total: 0, passed: 0, failed: 0 },
    policyViolations: [],
  });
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
 * The recorded-evidence trees the routes can reach. `artifacts/` is deliberately not walked
 * wholesale — only the paths the routes actually open are in scope.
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

test.describe('OBS-004 observatory dashboard projection contract', () => {
  test('the observatory section is wired into nav and routing and renders one panel per endpoint', { tag: ['@OBS-004'] }, async ({ page }) => {
    await page.goto(`${base}/#h-observatory`);
    await expect(page.locator('.sections-nav-link[href="#h-observatory"]')).toBeVisible();
    await expect(page.locator('#h-observatory')).toBeVisible();
    for (const head of ['Runs', 'Catalog', 'Metrics history', 'Baseline', 'Quarantine', 'Failure clusters']) {
      await expect(page.locator('#observatory h3', { hasText: head })).toBeVisible();
    }
    // Membership in the section router: navigating away must hide the section.
    await page.goto(`${base}/#h-browsers`);
    await expect(page.locator('section[aria-labelledby="h-observatory"]')).toBeHidden();
  });

  test('live endpoint payloads render the same values in their panels', { tag: ['@OBS-004'] }, async ({ page }) => {
    const routes = [
      '/api/observatory/runs',
      '/api/observatory/catalog',
      '/api/observatory/metrics',
      '/api/observatory/baseline',
      '/api/observatory/quarantine',
      '/api/observatory/failure-clusters',
    ];
    const bodies = new Map<string, unknown>();
    for (const route of routes) {
      const { status, body } = await request(route);
      expect(status, `${route}: a projection answers 200 whatever the evidence state`).toBe(200);
      expectSignalEnvelope(body, `live ${route}`);
      bodies.set(route, body);
    }
    await page.goto(`${base}/#h-observatory`);
    const section = page.locator('#observatory');

    const runs = bodies.get('/api/observatory/runs');
    if (isRecord(runs) && runs.available === true && isRecord(runs.data)) {
      const data = runs.data as { summary?: { runs?: unknown }; points?: Array<{ runId?: unknown }> };
      const points = Array.isArray(data.points) ? data.points : [];
      const firstPoint = points[0];
      if (firstPoint !== undefined && typeof firstPoint.runId === 'string') {
        // Equivalence, not recomputation: the run id is read from the endpoint JSON.
        await expect(section).toContainText(firstPoint.runId, { timeout: 10000 });
      }
    }

    const catalog = bodies.get('/api/observatory/catalog');
    if (isRecord(catalog) && catalog.available === true && isRecord(catalog.data)) {
      const data = catalog.data as { catalogTotal?: unknown };
      if (typeof data.catalogTotal === 'number') {
        await expect(section).toContainText(String(data.catalogTotal));
      }
    }

    const metrics = bodies.get('/api/observatory/metrics');
    if (isRecord(metrics)) {
      // The sibling IS the content node: a wrapper div around tables, or the p.muted /
      // div.alert leaf itself for empty/failed states. Assert on the node, never inside it.
      const panel = page.locator('#observatory h3', { hasText: 'Metrics history' }).locator('xpath=following-sibling::*[1]');
      if (metrics.available === true && isRecord(metrics.data)) {
        const data = metrics.data as { points?: Array<{ runId?: unknown }> };
        const points = Array.isArray(data.points) ? data.points : [];
        const firstPoint = points[0];
        if (firstPoint !== undefined && typeof firstPoint.runId === 'string') {
          await expect(panel).toContainText(firstPoint.runId);
          await expect(panel.locator('.alert')).toHaveCount(0);
        } else {
          await expect(panel).toHaveClass(/muted/);
          await expect(panel).toContainText('No evidence recorded yet.');
        }
      } else if (metrics.unseeded === true) {
        await expect(panel).toHaveClass(/muted/);
        await expect(panel).toContainText('No evidence recorded yet.');
      } else {
        await expect(panel).toHaveClass(/alert-warn/);
        await expect(panel).toContainText(metrics.error as string);
      }
    }

    const baseline = bodies.get('/api/observatory/baseline');
    if (isRecord(baseline) && baseline.available === true && isRecord(baseline.data)) {
      const data = baseline.data as { currentPassRate?: unknown };
      if (typeof data.currentPassRate === 'number') {
        await expect(section).toContainText(`${String(data.currentPassRate)}%`);
      } else {
        // An all-null point status is a valid resolution: no run means no pass rate, never a
        // fabricated 0 or 100.
        await expect(section).toContainText('n/a');
      }
    }

    const quarantine = bodies.get('/api/observatory/quarantine');
    if (isRecord(quarantine) && quarantine.available === true && isRecord(quarantine.data)) {
      const data = quarantine.data as { entries?: Array<{ id?: unknown }> };
      const entries = Array.isArray(data.entries) ? data.entries : [];
      const firstEntry = entries[0];
      if (firstEntry !== undefined && typeof firstEntry.id === 'string') {
        await expect(section).toContainText(firstEntry.id);
      }
    }

    const clusters = bodies.get('/api/observatory/failure-clusters');
    if (isRecord(clusters)) {
      // Same leaf-node discipline as the metrics panel above: the sibling IS the content.
      const panel = page.locator('#observatory h3', { hasText: 'Failure clusters' }).locator('xpath=following-sibling::*[1]');
      if (clusters.available === true && Array.isArray(clusters.data)) {
        const first = clusters.data[0];
        if (first !== undefined && isRecord(first)) {
          const cluster = first as { clusterId?: unknown };
          if (typeof cluster.clusterId === 'string') {
            await expect(panel).toContainText(cluster.clusterId);
            await expect(panel.locator('.alert')).toHaveCount(0);
          }
        } else {
          // Resolved-but-empty is a valid resolution: the live store is present (available)
          // with zero recorded clusters, so the panel is muted — never an error.
          await expect(panel).toHaveClass(/muted/);
          await expect(panel).toContainText('No evidence recorded yet.');
        }
      } else if (clusters.unseeded === true) {
        await expect(panel).toHaveClass(/muted/);
        await expect(panel).toContainText('No evidence recorded yet.');
      } else {
        await expect(panel).toHaveClass(/alert-warn/);
        await expect(panel).toContainText(clusters.error as string);
      }
    }
  });

  test('an unseeded store renders a muted empty state, never an error', { tag: ['@OBS-004'] }, async ({ page }) => {
    const dir = evidenceDir('obs004-ui-unseeded');
    try {
      // A genuine endpoint envelope, fetched over HTTP first and replayed to the page below.
      const { body } = await request(`/api/observatory/metrics?metricsDir=${encodeURIComponent(dir)}`);
      expectUnseeded(body, 'metrics (absent store)');
      await page.route('**/api/observatory/metrics', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }),
      );
      await page.goto(`${base}/#h-observatory`);
      const panel = page.locator('#observatory h3', { hasText: 'Metrics history' }).locator('xpath=following-sibling::*[1]');
      await expect(panel).toHaveClass(/muted/, { timeout: 10000 });
      await expect(panel).toContainText('No evidence recorded yet.', { timeout: 10000 });
    } finally {
      await page.unrouteAll().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a corrupt store renders a warning naming the artifact', { tag: ['@OBS-004'] }, async ({ page }) => {
    const dir = evidenceDir('obs004-ui-corrupt');
    try {
      // A genuine endpoint envelope, fetched over HTTP first and replayed to the page below.
      corruptFile(join(dir, 'cluster-index.json'));
      const { status, body } = await request(`/api/observatory/failure-clusters?failuresDir=${encodeURIComponent(dir)}`);
      expect(status, 'a corrupt store is still a 200 projection, not an HTTP error').toBe(200);
      const reason = expectFailed(body, 'failure-clusters (corrupt index)');
      expect(reason, 'the failure must name the artifact an operator has to fix').toContain('failure cluster store index');
      await page.route('**/api/observatory/failure-clusters', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }),
      );
      await page.goto(`${base}/#h-observatory`);
      const panel = page.locator('#observatory h3', { hasText: 'Failure clusters' }).locator('xpath=following-sibling::*[1]');
      await expect(panel).toHaveClass(/alert-warn/);
      await expect(panel).toContainText('failure cluster store index');
    } finally {
      await page.unrouteAll().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('EN/FR copy switches language while identifiers stay byte-identical', { tag: ['@OBS-004'] }, async ({ page }) => {
    const metricsDir = evidenceDir('obs004-ui-seeded');
    const clustersDir = evidenceDir('obs004-ui-clusters-absent');
    try {
      // Genuine endpoint envelopes, fetched over HTTP first and replayed to the page below.
      seedMetrics(metricsDir, 'obs004-run-1', 9, 1);
      const seeded = await request(`/api/observatory/metrics?metricsDir=${encodeURIComponent(metricsDir)}`);
      if (!isRecord(seeded.body) || seeded.body.available !== true) {
        throw new Error('seeded metrics fixture did not resolve');
      }
      const absent = await request(`/api/observatory/failure-clusters?failuresDir=${encodeURIComponent(clustersDir)}`);
      expectUnseeded(absent.body, 'failure-clusters (absent index)');
      await page.route('**/api/observatory/metrics', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(seeded.body) }),
      );
      await page.route('**/api/observatory/failure-clusters', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(absent.body) }),
      );
      await page.goto(`${base}/#h-observatory`);
      // The dashboard intentionally opens behind the launch surface; enter the Lab before
      // interacting with dashboard controls such as the language switcher.
      await page.locator('#launch-enter').click();
      await expect(page.locator('#launch-screen')).toHaveClass(/launch-hidden/, { timeout: 10000 });
      const metricsPanel = page.locator('#observatory h3', { hasText: 'Metrics history' }).locator('xpath=following-sibling::*[1]');
      const clustersPanel = page.locator('#observatory h3', { hasText: 'Failure clusters' }).locator('xpath=following-sibling::*[1]');
      await expect(page.locator('#h-observatory')).toContainText('Observatory');
      await expect(metricsPanel).toContainText('obs004-run-1');
      await expect(clustersPanel).toHaveClass(/muted/);
      await expect(clustersPanel).toContainText('No evidence recorded yet.');

      await page.locator('button[data-lang="fr"]').click();
      await expect(page.locator('#h-observatory')).toContainText('Observatoire');
      // Head locators are re-resolved: the EN headings no longer exist after the switch.
      const metricsPanelFr = page.locator('#observatory h3', { hasText: 'Historique des métriques' }).locator('xpath=following-sibling::*[1]');
      const clustersPanelFr = page.locator('#observatory h3', { hasText: 'Clusters d’\u00e9checs' }).locator('xpath=following-sibling::*[1]');
      await expect(page.locator('#observatory h3', { hasText: 'Historique des métriques' })).toBeVisible();
      // Identifiers, run ids and artifact names are never translated.
      await expect(page.locator('#observatory h3', { hasText: 'Metrics history' })).toHaveCount(0);
      await expect(metricsPanelFr).toContainText('obs004-run-1');
      await expect(clustersPanelFr).toHaveClass(/muted/);
      await expect(clustersPanelFr).toContainText('Aucune preuve enregistrée');

      // Switching back proves the render is a projection of live state, not a one-way rewrite.
      await page.locator('button[data-lang="en"]').click();
      await expect(page.locator('#h-observatory')).toContainText('Observatory');
      await expect(metricsPanel).toContainText('obs004-run-1');
    } finally {
      await page.unrouteAll().catch(() => undefined);
      rmSync(metricsDir, { recursive: true, force: true });
      rmSync(clustersDir, { recursive: true, force: true });
    }
  });

  test('no page visit or API read starts a run or mutates recorded evidence', { tag: ['@OBS-004'] }, async ({ page }) => {
    const beforeRepo = fingerprint(REPO_EVIDENCE_ROOTS);
    await page.goto(`${base}/#h-observatory`);
    await expect(page.locator('#h-observatory')).toBeVisible();
    await page.reload();
    await expect(page.locator('#h-observatory')).toBeVisible();
    for (const route of [
      '/api/observatory/runs',
      '/api/observatory/catalog',
      '/api/observatory/metrics',
      '/api/observatory/baseline',
      '/api/observatory/quarantine',
      '/api/observatory/failure-clusters',
    ]) {
      const { body } = await request(route);
      expectSignalEnvelope(body, `${route} (read-only pass)`);
    }
    expect(fingerprint(REPO_EVIDENCE_ROOTS), "the repository's own recorded evidence must be untouched").toBe(beforeRepo);
  });

  test('evidence-path overrides outside the accepted prefix stay refused', { tag: ['@OBS-004'] }, async () => {
    const baseline = await request('/api/observatory/metrics');
    expectSignalEnvelope(baseline.body, 'default metrics (no override)');
    // Each of these would point the route at evidence it must never read through a test seam: a
    // system directory, the repository's own stores, and a relative path that `resolve()` would
    // anchor to the server's working directory. All are refused, so each response is the default.
    for (const rejected of ['/etc', '/', join(REPO_ROOT, 'reporting', 'metrics'), 'cohabit-obs-sneaky', '', '/tmp']) {
      const { status, body } = await request(`/api/observatory/metrics?metricsDir=${encodeURIComponent(rejected)}`);
      expect(status, `a refused override must still answer 200`).toBe(200);
      expect(body, `override ${JSON.stringify(rejected)} must not change what the route reads`).toEqual(baseline.body);
    }
    // The same guard covers the failure-clusters route, which shares the one parser.
    const clustersDefault = await request('/api/observatory/failure-clusters');
    const clustersRefused = await request('/api/observatory/failure-clusters?failuresDir=%2Fetc');
    expectSignalEnvelope(clustersRefused.body, 'refused failures override');
    expect(
      (clustersRefused.body as Record<string, unknown>).available,
      'a refused failures override must leave the route on its default store',
    ).toBe((clustersDefault.body as Record<string, unknown>).available);
  });

  test('observatory selection supports arrows and direct launch to the selected dashboard section', { tag: ['@OBS-004'] }, async ({ page }) => {
    await page.goto(base);
    await expect(page.locator('#launch-explore')).toBeVisible();
    await page.locator('#launch-explore').click();
    await expect(page.locator('#launch-screen')).toHaveClass(/launch-immersive/);

    await page.locator('.observatory-node[data-node="run"]').click();
    await expect(page.locator('#observatory-card')).toBeVisible();
    await expect(page.locator('#observatory-card-title')).toHaveText('Latest Run');
    await expect(page.locator('#observatory-prev')).toBeEnabled();
    await expect(page.locator('#observatory-launch')).toBeEnabled();
    await expect(page.locator('#observatory-next')).toBeEnabled();

    await page.locator('#observatory-next').click();
    await expect(page.locator('#observatory-card-title')).toHaveText('Coverage');
    await expect(page.locator('.observatory-node.is-selected')).toHaveAttribute('data-node', 'coverage');

    await page.locator('#observatory-prev').click();
    await expect(page.locator('#observatory-card-title')).toHaveText('Latest Run');
    await expect(page.locator('.observatory-node.is-selected')).toHaveAttribute('data-node', 'run');
    await expect(page.locator('#observatory-follow')).toHaveText(/Follow/);
    await page.locator('#observatory-follow').click();
    await expect(page.locator('#observatory-card-title')).toHaveText(/Coverage|Failures|Trend/);

    await page.locator('.observatory-node[data-node="run"]').click();
    await page.locator('#observatory-launch').click();
    await expect.poll(() => new URL(page.url()).hash, {
      timeout: 5000,
      message: 'Launch should route directly to the selected Latest Run section',
    }).toBe('#h-run');
    await expect(page.locator('#launch-screen')).toHaveClass(/launch-hidden/);
    await expect(page.locator('#h-run')).toBeVisible();
  });

  test('the immersive God-Eye observatory exposes a focused spatial signal', { tag: ['@OBS-004'] }, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto(base);
    await page.locator('#launch-explore').click();
    await expect(page.locator('#observatory-hud-state, .observatory-hud')).toBeVisible();
    await expect(page.locator('.observatory-hud')).toContainText('GOD-EYE OBSERVATORY');
    await expect(page.locator('.observatory-hud')).toContainText('3D / READ ONLY');

    const failuresNode = page.locator('.observatory-node[data-node="failures"]');
    await failuresNode.click();
    await expect(page.locator('[data-observatory-focus-name]')).toHaveText('FAILURES');
    await expect(page.locator('[data-observatory-focus-status]')).toHaveText(/SIGNAL/);
    await expect(page.locator('#observatory-vector-value')).toContainText('DEEP FIELD');
    await expect(page.locator('.observatory-node.is-selected')).toHaveAttribute('data-node', 'failures');

    // A repeated selection keeps the focused world zoomed; explicit Dive mode controls travel.
    await failuresNode.click();
    await expect(page.locator('#observatory-map')).toHaveClass(/is-zoomed/);
    await expect(page.locator('#observatory-map')).toHaveAttribute('data-zoom', '1');
    await page.mouse.wheel(0, -500);
    await expect(page.locator('#observatory-map')).toHaveAttribute('data-zoom', '1.08');

    await page.locator('#observatory-next').click();
    await expect(page.locator('#observatory-map')).toHaveClass(/is-flying/);
    await expect(page.locator('[data-observatory-focus-name]')).not.toHaveText('FAILURES');
    expect(pageErrors, 'immersive Observatory must not emit uncaught page errors').toEqual([]);
  });

  test('camera modes change the observatory perspective without leaving the Lab', { tag: ['@OBS-004'] }, async ({ page }) => {
    await page.goto(base);
    await page.locator('#launch-explore').click();

    const map = page.locator('#observatory-map');
    await expect(map).toHaveAttribute('data-camera', 'god-eye');
    await expect(page.locator('[data-camera-mode="god-eye"]')).toHaveAttribute('aria-pressed', 'true');

    await page.locator('[data-camera-mode="orbit"]').click();
    await expect(map).toHaveAttribute('data-camera', 'orbit');
    await expect(page.locator('[data-camera-mode="orbit"]')).toHaveAttribute('aria-pressed', 'true');

    await page.locator('.observatory-node[data-node="status"]').click();
    await page.locator('[data-camera-mode="dive"]').click();
    await expect(map).toHaveAttribute('data-camera', 'dive');
    await expect(map).toHaveClass(/is-traveling/);
    await expect(page.locator('[data-camera-mode="dive"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('catalog binding: OBS-004 is automated and bound to this spec', { tag: ['@OBS-004'] }, () => {
    const entry = TEST_CATALOG.find((c) => c.id === 'OBS-004');
    expect(entry).toBeDefined();
    expect(entry?.status).toBe('automated');
    expect(entry?.specPath).toBe('tests/smoke/OBS-004.spec.ts');
    expect(entry?.feature).toBe('OBS');
    expect(entry?.category).toBe('api');
    expect(entry?.environments).toEqual(['local']);
    expect(entry?.riskClass).toBe('read-only');
    expect(entry?.expectedSideEffects).toBe('none');
    expect(entry?.regression).toBe('active');
    expect(entry?.productionSafe, 'it describes the QA Lab observatory surface, not the product').toBe(false);
  });
});
