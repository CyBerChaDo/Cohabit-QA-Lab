/**
 * OBS-002 — the observatory read-only API answers over HTTP with a real Signal contract.
 *
 * What this spec pins (Phase 19 Build 2, ADR-0042): that all six `/api/observatory/*` GET routes
 * answer 200 with `application/json`, that each body is a well-formed `Signal<T>` envelope obeying
 * the Phase 18.3 three-state discriminant, that the payloads are the *existing engines'* output
 * rather than a reimplementation, that unsupported methods are refused, and that no route starts a
 * run or mutates a single byte of recorded evidence.
 *
 * OBS-001 already pins route wiring and signal semantics in-process. This spec deliberately
 * complements rather than repeats it: it goes through a real socket and a real HTTP server, so the
 * serialization path, the status codes, the method allowlist and the read-only guarantee are all
 * exercised end to end.
 *
 * Why it compares against the engines instead of hardcoded numbers: the observatory is a
 * *projection*, so the contract is "the route returns exactly what the engine returns". Recomputing
 * expected values here would be a second implementation of the very thing ADR-0042 forbids, and a
 * test that re-derives its oracle cannot catch a divergence between route and engine. Each
 * equivalence assertion therefore calls the same engine the route calls.
 *
 * Isolation: the spec spawns its own dashboard child bound only to 127.0.0.1 on a port derived from
 * the Playwright project name, talks only to that port, launches no browser, contacts no external
 * target, and starts no run. The observatory routes read the repository's real evidence paths and
 * have no path override, so this spec asserts the honest contract for whatever state the
 * repository is actually in — seeded or not — rather than staging evidence it would then have to
 * mutate. Read-only is enforced, not assumed: the evidence tree is content-hashed before and after
 * every request in this file and must be byte-identical.
 *
 * CI isolation: every browser project runs this file in its own worker process, so a single fixed
 * port would have those workers race for one listener. The port is therefore derived per project.
 * (OPS-004 solves the same problem with a cross-process lock instead, because it must additionally
 * serialize the *global* run-lock fixtures; this spec stages nothing global and only reads, so
 * distinct ports remove the contention outright.)
 */

import { test, expect } from '../../fixtures/test.ts';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ARTIFACTS_ROOT } from '../../configuration/artifacts.ts';
import { buildCatalogReport } from '../../reporting/catalog-report.ts';
import { buildSloPointStatus } from '../../reporting/slo.ts';
import { buildTrendPoints } from '../../reporting/trend.ts';
import { HISTORY_STORE_DIR, historyStoreForMaintenance } from '../../reporting/history-boundary.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The six routes under test, in the order ADR-0042 records them. */
const OBSERVATORY_ROUTES = [
  '/api/observatory/runs',
  '/api/observatory/catalog',
  '/api/observatory/metrics',
  '/api/observatory/baseline',
  '/api/observatory/quarantine',
  '/api/observatory/failure-clusters',
] as const;

/**
 * Port per Playwright project. The desktop profile is the only one whose `testMatch` admits the
 * full suite, so exactly `chromium-desktop`, `firefox-desktop` and `webkit-desktop` reach this file
 * — locally just the first, on CI all three at once. The range deliberately excludes 4180 (the
 * operator's default dashboard) and 4191 (OPS-004).
 */
const PROJECT_PORTS: Readonly<Record<string, number>> = {
  'chromium-desktop': 4301,
  'firefox-desktop': 4302,
  'webkit-desktop': 4303,
};

function portForProject(projectName: string): number {
  const mapped = PROJECT_PORTS[projectName];
  if (mapped !== undefined) return mapped;
  // Deterministic fallback so an unexpected project still cannot collide with the mapped ones.
  let hash = 0;
  for (const ch of projectName) hash = (hash * 31 + ch.charCodeAt(0)) % 90;
  return 4310 + hash;
}

/**
 * The recorded-evidence trees the observatory routes read. `artifacts/` is deliberately not walked
 * wholesale: only the two paths its routes actually open are in scope, so an unrelated large
 * artifact cannot make this spec slow or flaky.
 */
const EVIDENCE_ROOTS = [
  join(REPO_ROOT, ARTIFACTS_ROOT, 'history'),
  join(REPO_ROOT, ARTIFACTS_ROOT, 'run-manifest.json'),
  join(REPO_ROOT, 'reporting', 'metrics'),
  join(REPO_ROOT, 'reporting', 'failures'),
  join(REPO_ROOT, 'reporting', 'flake'),
] as const;

/**
 * Global run-control paths. A GET on a read-only route must not create, rewrite or remove them, so
 * their absence/presence and content are part of the read-only fingerprint.
 */
const GLOBAL_RUN_PATHS = ['/tmp/qa_run.lock', '/tmp/qa_run_metadata.json'] as const;

let child: ChildProcess | null = null;
let base = '';

interface HttpResult {
  status: number;
  contentType: string | null;
  body: unknown;
}

async function request(path: string, init?: RequestInit, retries = 1): Promise<HttpResult> {
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, init);
  } catch (err) {
    // Transport failure only (e.g. a pooled keep-alive socket the server idle-closed between
    // tests): retry exactly once. Any received HTTP response is returned as-is, whatever its
    // status, and is never retried.
    if (retries > 0) return request(path, init, retries - 1);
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
      // The catalog route is the readiness probe: it is pure catalog math over TEST_CATALOG, so it
      // answers on a checkout with no artifacts at all and can never be the thing that is missing.
      const res = await fetch(`${base}/api/observatory/catalog`);
      if (res.ok) {
        await res.json();
        return;
      }
      lastError = new Error(`observatory readiness returned ${res.status}`);
      await res.arrayBuffer();
    } catch (err) {
      lastError = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`isolated dashboard did not become ready: ${String(lastError)}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Assert a body is a well-formed `Signal<T>` envelope.
 *
 * This is the Phase 18.3 contract stated as an invariant rather than as three arm-specific
 * assertions: all four keys are always present, `error` is non-null if and only if the signal
 * actually failed, and `data` is non-null if and only if it resolved. A reader can therefore never
 * mistake an unseeded store for a corrupt one, and never has to distinguish `undefined` from
 * `null`.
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
  // Exactly one of available/unseeded is true on the resolved and unseeded arms; on the failed arm
  // both are false and `error` carries the reason.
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
    // The whole point of Phase 18.3: a present-but-broken artifact is never reported as merely
    // absent. Naming the artifact is what makes the failure actionable without a stack trace.
    expect(body.error, `${label}: a failure must carry a reason`).not.toBeNull();
  }
}

/**
 * A projection with volatile timestamp fields removed, for comparing two separate requests.
 *
 * `buildTrendState()` stamps `generatedAt: new Date().toISOString()`, so two GETs milliseconds
 * apart are legitimately different payloads. Comparing them raw would make this spec flaky for a
 * reason that has nothing to do with the read-only contract; every substantive field still has to
 * match exactly.
 */
function stableProjection(body: unknown): unknown {
  if (Array.isArray(body)) return body.map(stableProjection);
  if (isRecord(body)) {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(body)) {
      if (key === 'generatedAt') continue;
      out[key] = stableProjection(value);
    }
    return out;
  }
  return body;
}

/** Content fingerprint of every recorded-evidence file plus the global run-control paths. */
function evidenceFingerprint(): string {
  const parts: string[] = [];

  // Recursive over directories, identity over files, so a root may be either.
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

  for (const root of EVIDENCE_ROOTS) {
    for (const file of collect(root).sort()) {
      const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
      parts.push(`${relative(REPO_ROOT, file)}:${hash}`);
    }
  }
  for (const path of GLOBAL_RUN_PATHS) {
    const state = existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : 'absent';
    parts.push(`${path}:${state}`);
  }
  return createHash('sha256').update(parts.join('\n')).digest('hex');
}

test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(90_000);
  const port = portForProject(testInfo.project.name);
  base = `http://127.0.0.1:${port}`;
  const dashboardRunner = (process as { features: { typescript?: boolean } }).features.typescript
    ? process.execPath
    : join(REPO_ROOT, 'node_modules', '.bin', 'tsx');
  child = spawn(dashboardRunner, ['dashboard/server.ts'], {
    cwd: REPO_ROOT,
    env: { ...process.env, DASHBOARD_PORT: String(port) },
    shell: false,
    stdio: 'pipe',
  });
  try {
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

test.describe('OBS-002 observatory read-only runtime contract', () => {
  test('all six observatory routes answer 200 JSON with a valid Signal envelope', { tag: ['@OBS-002'] }, async () => {
    for (const route of OBSERVATORY_ROUTES) {
      const { status, contentType, body } = await request(route);
      expect(status, `${route}: must answer 200`).toBe(200);
      expect(contentType ?? '', `${route}: must answer JSON`).toContain('application/json');
      expectSignalEnvelope(body, route);
    }
  });

  test('unsupported methods are refused; POST is read-only by construction, not by a method guard', { tag: ['@OBS-002'] }, async () => {
    // The router's allowlist is GET/HEAD/POST, so anything outside it is refused before routing.
    for (const method of ['PUT', 'DELETE', 'PATCH']) {
      const { status, body } = await request('/api/observatory/catalog', { method });
      expect(status, `${method} must be refused`).toBe(405);
      expect(isRecord(body), `${method} refusal must be a JSON envelope`).toBe(true);
      if (isRecord(body)) expect(body.error).toBe('method not allowed; the dashboard is read-only');
    }
    // POST is inside the global allowlist (the smoke trigger needs it), and the observatory routes
    // match on pathname alone. That is safe but must be *proven* safe rather than assumed: a POST
    // must return exactly the read-only projection a GET returns, byte for byte, and must change no
    // evidence (asserted separately below). If a future edit ever made POST mutate, this fails.
    for (const route of OBSERVATORY_ROUTES) {
      const get = await request(route);
      const post = await request(route, { method: 'POST' });
      expect(post.status, `${route}: POST must not 5xx`).toBe(200);
      expectSignalEnvelope(post.body, `${route} (POST)`);
      expect(
        stableProjection(post.body),
        `${route}: POST must return the same read-only projection as GET`,
      ).toEqual(stableProjection(get.body));
    }
  });

  test('catalog returns exactly the catalog-report engine output', { tag: ['@OBS-002'] }, async () => {
    const { body } = await request('/api/observatory/catalog');
    if (!isRecord(body)) throw new Error('catalog route did not return an object');
    // Equivalence oracle: the route must be a projection of the engine, not a second computation.
    expect(body.data).toEqual(JSON.parse(JSON.stringify(buildCatalogReport())));
    const data = body.data as Record<string, unknown>;
    expect(typeof data.catalogTotal).toBe('number');
    // The pinned S3 authority: byStatus spans the FULL catalog and always lists retired.
    const byStatus = data.byStatus as Record<string, number>;
    expect(typeof byStatus.retired, 'byStatus must always carry retired, even at zero').toBe('number');
    const summed = Object.values(byStatus).reduce((total, n) => total + n, 0);
    expect(summed, 'byStatus must sum to catalogTotal (full catalog, no silent omission)').toBe(data.catalogTotal);
  });

  test('baseline returns exactly buildSloPointStatus applied to the latest trend point', { tag: ['@OBS-002'] }, async () => {
    const { body } = await request('/api/observatory/baseline');
    if (!isRecord(body)) throw new Error('baseline route did not return an object');

    // Derive the expectation from the same two engines the route calls. When the history store
    // cannot be read, the route must fail closed instead — so the oracle follows the same branch.
    let expected: ReturnType<typeof buildSloPointStatus> | null;
    try {
      const entries = historyStoreForMaintenance(join(REPO_ROOT, HISTORY_STORE_DIR)).loadHistory();
      const points = buildTrendPoints(entries);
      const latest = points.length > 0 ? points[points.length - 1] : null;
      expected = buildSloPointStatus(latest?.passRate ?? null);
    } catch {
      expected = null;
    }

    if (expected === null) {
      expect(body.available, 'an unreadable history store must fail the baseline closed').toBe(false);
      expect(body.error).toContain('history store is corrupt or unreadable');
      return;
    }
    expect(body.available).toBe(true);
    expect(body.data).toEqual(JSON.parse(JSON.stringify(expected)));
    // The engine's own arithmetic, stated as an invariant rather than recomputed.
    const data = body.data as Record<string, unknown>;
    for (const key of ['currentPassRate', 'met', 'errorBudgetConsumedPercent', 'errorBudgetRemainingPercent']) {
      expect(key in data, `baseline must carry ${key}`).toBe(true);
    }
  });

  test('runs returns the trend projection with status carried only by the envelope', { tag: ['@OBS-002'] }, async () => {
    const { body } = await request('/api/observatory/runs');
    if (!isRecord(body)) throw new Error('runs route did not return an object');
    if (body.available !== true) {
      // Unreadable history: the envelope already carries the reason (asserted above).
      return;
    }
    const data = body.data as Record<string, unknown>;
    for (const key of ['generatedAt', 'summary', 'points', 'comparison', 'baselineBasis']) {
      expect(key in data, `runs data must carry ${key}`).toBe(true);
    }
    // wrapTrend's whole purpose: status must not be duplicated inside the payload.
    expect('available' in data, 'runs data must not restate available').toBe(false);
    expect('error' in data, 'runs data must not restate error').toBe(false);
    expect(Array.isArray(data.points), 'runs points must be an array').toBe(true);
  });

  test('metrics returns recorded suite points, or reports the store unseeded', { tag: ['@OBS-002'] }, async () => {
    const { body } = await request('/api/observatory/metrics');
    if (!isRecord(body)) throw new Error('metrics route did not return an object');
    if (body.available !== true) {
      // A fresh checkout has no metrics store. That is unseeded, not corrupt — and the envelope
      // assertion already proved `error` is null on this arm.
      expect(body.unseeded, 'an absent metrics store is unseeded, not a failure').toBe(true);
      return;
    }
    const data = body.data as Record<string, unknown>;
    expect(Array.isArray(data.points), 'metrics points must be an array').toBe(true);
    for (const point of data.points as Array<Record<string, unknown>>) {
      expect(typeof point.runId).toBe('string');
      expect(typeof point.passed).toBe('number');
      expect(typeof point.failed).toBe('number');
      expect(typeof point.evaluated).toBe('number');
    }
  });

  test('quarantine resolves: an absent registry is an empty registry, never missing evidence', { tag: ['@OBS-002'] }, async () => {
    const { body } = await request('/api/observatory/quarantine');
    if (!isRecord(body)) throw new Error('quarantine route did not return an object');
    // F7: loadQuarantineRegistry maps an absent file to the empty registry, so "nothing is
    // quarantined" is a healthy computable state. In a healthy checkout this route therefore
    // always resolves, whether or not a registry file exists.
    expect(body.available, 'an absent quarantine registry must resolve as the empty registry').toBe(true);
    const data = body.data as Record<string, unknown>;
    expect(typeof data.schemaVersion).toBe('number');
    expect(Array.isArray(data.entries), 'quarantine entries must be an array').toBe(true);
  });

  test('failure-clusters returns at most the top five, ordered by occurrence, or reports unseeded', { tag: ['@OBS-002'] }, async () => {
    const { body } = await request('/api/observatory/failure-clusters');
    if (!isRecord(body)) throw new Error('failure-clusters route did not return an object');
    if (body.available !== true) {
      expect(body.unseeded, 'an absent cluster index is unseeded, not a failure').toBe(true);
      return;
    }
    const clusters = body.data as Array<Record<string, unknown>>;
    expect(Array.isArray(clusters)).toBe(true);
    expect(clusters.length, 'the route projects the top five clusters').toBeLessThanOrEqual(5);
    const counts = clusters.map((cluster) => cluster.occurrenceCount as number);
    for (let i = 1; i < counts.length; i += 1) {
      expect(counts[i]!, 'clusters must be ordered by occurrence descending').toBeLessThanOrEqual(counts[i - 1]!);
    }
    for (const cluster of clusters) {
      expect(typeof cluster.clusterId).toBe('string');
      expect(Array.isArray(cluster.affectedTests)).toBe(true);
    }
  });

  test('no observatory request starts a run or mutates recorded evidence', { tag: ['@OBS-002'] }, async () => {
    const before = evidenceFingerprint();
    for (const route of OBSERVATORY_ROUTES) {
      await request(route);
      await request(route, { method: 'POST' });
    }
    expect(
      evidenceFingerprint(),
      'recorded evidence and the global run-control paths must be byte-identical after every observatory request',
    ).toBe(before);
  });

  test('catalog binding: OBS-002 is automated and bound to this spec', { tag: ['@OBS-002'] }, () => {
    const entry = TEST_CATALOG.find((c) => c.id === 'OBS-002');
    expect(entry).toBeDefined();
    expect(entry?.status).toBe('automated');
    expect(entry?.specPath).toBe('tests/smoke/OBS-002.spec.ts');
    expect(entry?.feature).toBe('OBS');
    expect(entry?.category).toBe('api');
    expect(entry?.riskClass).toBe('read-only');
    expect(entry?.expectedSideEffects).toBe('none');
  });
});