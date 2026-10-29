/**
 * OPS-004 — dashboard run-control endpoints expose a fail-closed HTTP safety contract.
 *
 * What this spec pins (Phase 16.1/16.2 run-control API):
 * readiness shape, POST-only smoke trigger, concurrent-run rejection, route
 * ordering before the generic /api/run/:runId route, cancel behaviour without
 * a run, retained terminal status, and malformed-run-id handling.
 *
 * What this spec deliberately does NOT do: a successful POST /api/run/smoke is
 * never exercised, because that would execute the smoke suite. The endpoint's
 * fixed spawn configuration (npx playwright test --project=chromium-desktop,
 * no request-derived arguments) remains code-review enforced by
 * dashboard/server.ts. Every trigger attempt in this spec runs under a staged
 * self-PID lock, so the server answers 409 before any execution path is
 * reachable.
 *
 * Isolation: the spec spawns its own dashboard child bound only to
 * 127.0.0.1 on an isolated test port (never 4180), talks only to that port,
 * stages only synthetic /tmp fixtures it owns (refusing to clobber
 * pre-existing ones), launches no browser, and contacts no production URL.
 *
 * CI isolation: browser projects run this spec in separate worker processes
 * that would otherwise share the real global /tmp/qa_run.lock and
 * /tmp/qa_run_metadata.json paths. A dedicated coordination lock at
 * /tmp/qa_ops_004.lock is therefore held for the whole beforeAll-to-afterAll
 * lifecycle: acquired atomically (with bounded waiting and stale-owner
 * recovery) before the dashboard child is spawned, and released only after
 * the child is gone and only by its owner. The run lock and metadata paths
 * stay global on purpose, because this spec pins their real safety contract.
 */

import { test, expect } from '../../fixtures/test.ts';
import { spawn, type ChildProcess } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEST_CATALOG } from '../../test-cases/index.ts';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEST_PORT = '4191';
const BASE = `http://127.0.0.1:${TEST_PORT}`;
const LOCK_FILE = '/tmp/qa_run.lock';
const METADATA_FILE = '/tmp/qa_run_metadata.json';
/**
 * Dedicated coordination lock serializing this spec across browser projects.
 * CI runs one worker process per browser project, and every one of them
 * executes this file against the same real global run-lock paths — so without
 * serialization two processes would stage clashing fixtures and spawn rival
 * dashboard children on the same port. The coordination lock is held for the
 * entire beforeAll-to-afterAll lifecycle; the run lock and metadata paths it
 * protects stay global because the spec pins their actual safety contract.
 */
const COORD_LOCK_FILE = '/tmp/qa_ops_004.lock';
/** Bounded wait for a legitimately-held coordination lock before failing. */
const COORD_LOCK_WAIT_MS = 120_000;
const COORD_LOCK_POLL_MS = 250;

let child: ChildProcess | null = null;
/** Open fd of the held coordination lock; the file presence is the lock. */
let coordLockFd: number | null = null;
/** True only after this process atomically created the coordination lock. */
let coordLockOwned = false;

interface HttpResult {
  status: number;
  contentType: string | null;
  body: unknown;
}

async function request(path: string, init?: RequestInit, retries = 1): Promise<HttpResult> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, init);
  } catch (err) {
    // Transport failure only (e.g. a pooled keep-alive socket the server
    // idle-closed between tests): retry exactly once. Any received HTTP
    // response, whatever its status, is returned as-is and never retried.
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

async function waitForDashboard(timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/api/readiness`);
      if (res.ok) {
        await res.json();
        return;
      }
      lastError = new Error(`readiness returned ${res.status}`);
      await res.arrayBuffer();
    } catch (err) {
      lastError = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`isolated dashboard did not become ready: ${String(lastError)}`);
}

function refuseIfStaged(path: string): void {
  if (existsSync(path)) {
    throw new Error(`refusing to clobber pre-existing ${path}: another run may be active; retry when idle`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Owner pid recorded in the coordination lock. `present` is false when the
 * file is absent (a lost race with another owner's unlink); `pid` is null
 * when the file is present but carries no usable pid, which callers treat as
 * a live owner (fail closed) — mirroring dashboard/server.ts, where a lock
 * without a usable pid is held by an unknown owner and never stale.
 */
function readCoordLockOwner(): { present: boolean; pid: number | null } {
  let raw: string;
  try {
    raw = readFileSync(COORD_LOCK_FILE, 'utf8');
  } catch {
    return { present: false, pid: null };
  }
  try {
    const data: unknown = JSON.parse(raw);
    if (isRecord(data)) {
      if (typeof data.pid === 'number' && Number.isInteger(data.pid) && data.pid > 0) {
        return { present: true, pid: data.pid };
      }
      if (typeof data.pid === 'string' && data.pid.trim() !== '') {
        const parsed = Number(data.pid.trim());
        if (Number.isInteger(parsed) && parsed > 0) return { present: true, pid: parsed };
      }
    }
    return { present: true, pid: null };
  } catch {
    const trimmed = raw.trim();
    if (trimmed !== '') {
      const parsed = Number(trimmed);
      if (Number.isInteger(parsed) && parsed > 0) return { present: true, pid: parsed };
    }
    return { present: true, pid: null };
  }
}

/**
 * Liveness check with exactly the dashboard/server.ts semantics: ESRCH means
 * the owner is dead (stale — the lock may be recovered); EPERM or any other
 * check error means a process exists that we cannot signal, so the owner
 * counts as alive (fail closed).
 */
function isCoordOwnerAlive(ownerPid: number): boolean {
  if (ownerPid === process.pid) return true;
  try {
    process.kill(ownerPid, 0);
    return true;
  } catch (err: unknown) {
    if (err instanceof Error && 'code' in err && (err as NodeJS.ErrnoException).code === 'ESRCH') {
      return false;
    }
    return true;
  }
}

/**
 * Acquire the coordination lock BEFORE spawning the dashboard child, so no
 * two worker processes can stage fixtures or bind the test port at once. The
 * create is atomic (openSync 'wx'): exactly one contender wins. A lock whose
 * owner is dead (ESRCH) is recovered by unlinking and retrying immediately;
 * a lock held by a live owner (or with no usable pid — fail closed) is
 * waited out with bounded polling, because another browser project may
 * legitimately be running this spec right now.
 */
async function acquireCoordLock(): Promise<void> {
  const deadline = Date.now() + COORD_LOCK_WAIT_MS;
  for (;;) {
    try {
      const fd = openSync(COORD_LOCK_FILE, 'wx');
      try {
        writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
      } catch (err) {
        try {
          closeSync(fd);
        } catch {
          // Best-effort: the lock body could not be written.
        }
        try {
          unlinkSync(COORD_LOCK_FILE);
        } catch {
          // Best-effort: do not leave a half-written lock behind.
        }
        throw err;
      }
      coordLockFd = fd;
      coordLockOwned = true;
      return;
    } catch (err: unknown) {
      if (!(err instanceof Error && 'code' in err && (err as NodeJS.ErrnoException).code === 'EEXIST')) {
        throw err;
      }
      const owner = readCoordLockOwner();
      if (!owner.present) {
        continue;
      }
      if (owner.pid !== null && !isCoordOwnerAlive(owner.pid)) {
        try {
          unlinkSync(COORD_LOCK_FILE);
          continue;
        } catch {
          // Best-effort recovery failed — fall through to the bounded wait.
        }
      }
      if (Date.now() >= deadline) {
        throw new Error(
          `refusing to run while ${COORD_LOCK_FILE} is held by another live run: ` +
            `another browser project may be running OPS-004; retry when idle`,
        );
      }
      await sleep(COORD_LOCK_POLL_MS);
    }
  }
}

/**
 * Release the coordination lock, but only when this process still owns it:
 * the file must still exist and still record our own pid, so a lock
 * recovered by (or belonging to) another process is never removed. Runs
 * after the dashboard child has been terminated.
 */
function releaseCoordLock(): void {
  try {
    if (coordLockOwned) {
      const owner = readCoordLockOwner();
      if (owner.present && owner.pid === process.pid) {
        try {
          unlinkSync(COORD_LOCK_FILE);
        } catch {
          // Best-effort: the lock file is advisory once the child is gone.
        }
      }
    }
  } finally {
    if (coordLockFd !== null) {
      try {
        closeSync(coordLockFd);
      } catch {
        // Best-effort cleanup.
      }
      coordLockFd = null;
    }
    coordLockOwned = false;
  }
}

test.beforeAll(async ({}, testInfo) => {
  // Another browser project may legitimately hold the coordination lock while
  // running this same spec, so the hook budget must cover the bounded wait
  // plus dashboard startup.
  testInfo.setTimeout(COORD_LOCK_WAIT_MS + 60_000);
  await acquireCoordLock();
  const dashboardRunner = (process as { features: { typescript?: boolean } }).features.typescript
    ? process.execPath
    : join(REPO_ROOT, 'node_modules', '.bin', 'tsx');
  child = spawn(dashboardRunner, ['dashboard/server.ts'], {
    cwd: REPO_ROOT,
    env: { ...process.env, DASHBOARD_PORT: TEST_PORT },
    shell: false,
    stdio: 'pipe',
  });
  try {
    await waitForDashboard(10_000);
  } catch (err) {
    try {
      child.kill('SIGKILL');
    } catch {
      // Best-effort: the child never became reachable.
    }
    child = null;
    releaseCoordLock();
    throw err;
  }
});

test.afterAll(async () => {
  try {
    if (child !== null) {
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
    }
  } finally {
    releaseCoordLock();
  }
});

test.describe('OPS-004 dashboard run-control endpoint contract', () => {
  test('readiness: 200 with the fail-closed shape, and a held non-stale lock implies not ready', { tag: ['@OPS-004'] }, async () => {
    const { status, body } = await request('/api/readiness');
    expect(status).toBe(200);
    expect(isRecord(body)).toBe(true);
    if (!isRecord(body)) return;
    expect(typeof body.ready).toBe('boolean');
    expect(typeof body.placeholderServer).toBe('boolean');
    expect(typeof body.placeholderOrigin).toBe('string');
    expect(typeof body.lockHeld).toBe('boolean');
    expect(body.lockOwner === null || typeof body.lockOwner === 'string').toBe(true);
    expect(typeof body.lockStale).toBe('boolean');
    expect(typeof body.browserAvailable).toBe('boolean');
    expect(body.plan === null || isRecord(body.plan)).toBe(true);
    if (body.lockHeld === true && body.lockStale === false) {
      expect(body.ready).toBe(false);
    }
  });

  test('trigger is POST-only: GET /api/run/smoke is 404 and executes nothing', { tag: ['@OPS-004'] }, async () => {
    const { status, body } = await request('/api/run/smoke');
    expect(status).toBe(404);
    expect(isRecord(body)).toBe(true);
  });

  test('concurrent rejection and route ordering: staged lock, hostile input, 409, lock untouched', { tag: ['@OPS-004'] }, async () => {
    refuseIfStaged(LOCK_FILE);
    const staged = JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() });
    writeFileSync(LOCK_FILE, staged);
    let created = true;
    try {
      const before = readFileSync(LOCK_FILE, 'utf8');
      const { status, body } = await request('/api/run/smoke?project=firefox', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"command":"x"}',
      });
      // 409 from the smoke route (not 404 from the generic runId route) proves
      // /api/run/smoke matched first; the staged lock proves no spawn happened.
      expect(status).toBe(409);
      expect(isRecord(body)).toBe(true);
      expect(readFileSync(LOCK_FILE, 'utf8')).toBe(before);
    } finally {
      if (created) {
        unlinkSync(LOCK_FILE);
        created = false;
      }
    }
  });

  test('cancel: GET is 404, POST with no run is 404 no-active-run', { tag: ['@OPS-004'] }, async () => {
    const getResult = await request('/api/run/smoke/cancel');
    expect(getResult.status).toBe(404);
    refuseIfStaged(LOCK_FILE);
    const postResult = await request('/api/run/smoke/cancel', { method: 'POST' });
    expect(postResult.status).toBe(404);
    expect(isRecord(postResult.body)).toBe(true);
    if (isRecord(postResult.body)) {
      expect(postResult.body.error).toBe('no active run to cancel');
    }
  });

  test('cancel with a live foreign lock: 409 and the lock preserved byte-for-byte', { tag: ['@OPS-004'] }, async () => {
    // The staged lock is owned by this test process, which is alive but is
    // not the dashboard child — a live foreign lock the dashboard must never
    // remove. Cancellation must report a conflict, not clear the lock.
    refuseIfStaged(LOCK_FILE);
    writeFileSync(LOCK_FILE, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
    let created = true;
    try {
      const before = readFileSync(LOCK_FILE, 'utf8');
      const { status, body } = await request('/api/run/smoke/cancel', { method: 'POST' });
      expect(status).toBe(409);
      expect(isRecord(body)).toBe(true);
      if (isRecord(body)) {
        expect(body.error).toBe('concurrent run in progress');
      }
      expect(readFileSync(LOCK_FILE, 'utf8')).toBe(before);
    } finally {
      if (created) {
        unlinkSync(LOCK_FILE);
        created = false;
      }
    }
  });

  test('status retains staged terminal metadata with the full shape', { tag: ['@OPS-004'] }, async () => {
    refuseIfStaged(LOCK_FILE);
    refuseIfStaged(METADATA_FILE);
    const staged = {
      runId: 'ops-004-synthetic',
      pid: process.pid,
      startTime: '2026-09-30T00:00:00.000Z',
      status: 'failed',
      phase: 'cleanup',
      error: 'synthetic-terminal',
      endTime: '2026-09-30T00:01:00.000Z',
    };
    writeFileSync(METADATA_FILE, JSON.stringify(staged));
    let created = true;
    try {
      const { status, body } = await request('/api/run/status');
      expect(status).toBe(200);
      expect(isRecord(body)).toBe(true);
      if (!isRecord(body)) return;
      expect(body.running).toBe(false);
      expect(body.runId).toBe('ops-004-synthetic');
      expect(body.status).toBe('failed');
      expect(body.phase).toBe('cleanup');
      expect(body.startTime).toBe('2026-09-30T00:00:00.000Z');
      expect(body.endTime).toBe('2026-09-30T00:01:00.000Z');
      expect(body.error).toBe('synthetic-terminal');
    } finally {
      if (created) {
        unlinkSync(METADATA_FILE);
        created = false;
      }
    }
  });

  test('interrupted owner: running metadata with no live lock reads as failed/interrupted, file untouched', { tag: ['@OPS-004'] }, async () => {
    // Simulates a dashboard crash/restart: retained metadata still claims the
    // run is active, but no lock exists, so no owner can complete it. The
    // status read must report the interruption without rewriting the file.
    refuseIfStaged(LOCK_FILE);
    refuseIfStaged(METADATA_FILE);
    const staged = JSON.stringify({
      runId: 'ops-004-orphaned',
      pid: 1,
      startTime: '2026-09-30T00:00:00.000Z',
      status: 'running',
      phase: 'health',
    });
    writeFileSync(METADATA_FILE, staged);
    let created = true;
    try {
      const { status, body } = await request('/api/run/status');
      expect(status).toBe(200);
      expect(isRecord(body)).toBe(true);
      if (!isRecord(body)) return;
      expect(body.running).toBe(false);
      expect(body.runId).toBe('ops-004-orphaned');
      expect(body.status).toBe('failed');
      expect(body.error).toBe('interrupted (owner process gone)');
      expect(readFileSync(METADATA_FILE, 'utf8')).toBe(staged);
    } finally {
      if (created) {
        unlinkSync(METADATA_FILE);
        created = false;
      }
    }
  });

  test('malformed run ids: 404 JSON with an error, no stack, no filesystem exposure', { tag: ['@OPS-004'] }, async () => {
    const paths = ['/api/run/..', '/api/run/%2e%2e', '/api/run/a/b', '/api/run/', `/api/run/${'x'.repeat(200)}`];
    for (const path of paths) {
      const { status, contentType, body } = await request(path);
      expect(status).toBe(404);
      expect(contentType ?? '').toContain('application/json');
      expect(isRecord(body)).toBe(true);
      if (!isRecord(body)) continue;
      expect(typeof body.error).toBe('string');
      expect((body.error as string).length).toBeGreaterThan(0);
      expect('stack' in body).toBe(false);
    }
  });

  test('catalog binding: OPS-004 is automated reliability bound to this spec', { tag: ['@OPS-004'] }, async () => {
    const entry = TEST_CATALOG.find((c) => c.id === 'OPS-004');
    expect(entry).toBeDefined();
    expect(entry?.status).toBe('automated');
    expect(entry?.specPath).toBe('tests/smoke/OPS-004.spec.ts');
    expect(entry?.category).toBe('reliability');
  });
});
