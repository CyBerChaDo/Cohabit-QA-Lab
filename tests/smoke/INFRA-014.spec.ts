/**
 * INFRA-014 — persistent history has exactly one writer, and synthetic evidence cannot reach it.
 *
 * The store (INFRA-011) is append-only, atomic and fail-closed, but on its own it will faithfully
 * record whatever it is handed. Fabricated manifests once reached persistent history because the
 * production accessor was ambient and the write path validated nothing. This spec pins the fix:
 *
 *  - recording goes through one entry point that refuses anything not shaped like a real run;
 *  - the pure isolation rule names every source that could reach the production default, and
 *    `npm run verify` runs it against tests, fixtures and scripts;
 *  - the maintenance accessor cannot record, enforced by the compiler and at runtime;
 *  - history reporting separates execution runs from zero-test invocations, so an invocation can
 *    never be mistaken for a passing run.
 *
 * Each test owns an injected temp directory. The repository history store is never written to.
 * Pure logic — no browser fixtures needed, like DATA-001.
 */

import { test, expect } from '../../fixtures/test.ts';
import { buildManifest, type ManifestRecord, type RunManifest } from '../../reporting/manifest.ts';
import {
  HISTORY_STORE_DIR,
  HISTORY_WRITE_OWNER,
  HistoryWriteError,
  findHistoryWriteIsolationViolations,
  getRunManifest,
  historyStoreForMaintenance,
  recordRunToHistory,
  type HistoryWriteSource,
} from '../../reporting/history-boundary.ts';
import {
  buildHistoryReport,
  buildHistorySummary,
  classifyHistoryEntries,
  evaluateHistoryFailureGate,
  filterHistorySince,
  historyRunKind,
  latestExecutionRun,
  latestTwoExecutionRuns,
  type HistoryEntry,
} from '../../reporting/history.ts';
import { qaConfig } from '../../configuration/env.ts';
import { buildRunPlan, type RunPlan } from '../../configuration/plan.ts';
import { ARTIFACTS_ROOT } from '../../configuration/artifacts.ts';
import { ENVIRONMENT_NAMES } from '../../configuration/environments.ts';
import type { TestCaseDefinition } from '../../test-cases/types.ts';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const STARTED_AT = '2026-09-16T10:00:00.000Z';

/** A unique, isolated store directory per test, cleaned up afterwards. */
function tempHistoryDir(): { dir: string; dispose: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'cohabit-history-boundary-'));
  let disposed = false;
  return {
    dir,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * A record shaped exactly like the reporter's: an outcome from a real Playwright test, whose
 * location is an absolute path. That absolute path is the signal the write boundary checks.
 */
function reporterRecord(): ManifestRecord {
  return {
    catalogId: 'INFRA-014',
    kind: 'test',
    title: 'sample',
    file: resolve('tests/smoke/INFRA-014.spec.ts'),
    project: 'chromium-desktop',
    browser: 'chromium',
    tags: ['@INFRA-014'],
    outcome: 'passed',
    expectedStatus: 'passed',
    durationMs: 1,
    retry: 0,
    workerIndex: 0,
    failureSummary: null,
  };
}

/**
 * The single fabricated automated entry this spec's scoped plans use. A manifest records exactly
 * the INFRA-014 test, so a plan whose planned set is exactly that id reconciles cleanly — building
 * the plan from the full real catalog would make every fabricated manifest a coverage gap, because
 * the coverage reconciliation (INFRA-006) now crosses the plan's planned ids against executed
 * records. The id is written without a literal tag here so the file still binds only its own
 * "@INFRA-014" (reporterRecord below).
 */
const SCOPED_CASE: TestCaseDefinition = {
  id: 'INFRA-014',
  title: 'fabricated INFRA-014 contract pin',
  feature: 'INFRA',
  category: 'smoke',
  priority: 'P1',
  severity: 'LOW',
  roles: [],
  environments: [...ENVIRONMENT_NAMES],
  preconditions: [],
  dataRequirements: [],
  steps: ['No-op.'],
  expected: 'No-op.',
  tags: ['smoke'],
  status: 'automated',
  regression: 'active',
  riskClass: 'read-only',
  productionSafe: true,
  expectedSideEffects: 'none',
  specPath: null,
  blockedReason: null,
  retiredReason: null,
  notes: null,
};

/** A plan whose planned set matches the single INFRA-014 record this spec fabricates. */
function scopedPlan(): RunPlan {
  return buildRunPlan(qaConfig, [SCOPED_CASE]);
}

function manifestWith(records: readonly ManifestRecord[], runId: string): RunManifest {
  return buildManifest({
    startedAtIso: STARTED_AT,
    durationMs: 100,
    expectedTests: records.length,
    runStatus: 'passed',
    configProjects: ['chromium-desktop'],
    records: [...records],
    plan: scopedPlan(),
    artifactPolicy: qaConfig.artifactPolicy,
    runId,
  });
}

function entryOf(manifest: RunManifest): HistoryEntry {
  return { runId: manifest.run.runId, startedAt: manifest.run.startedAt, manifest };
}

test(
  'isolation rule — clean sources pass, and every synthetic writer is named',
  { tag: ['@INFRA-014', '@smoke', '@read-only', '@reporting', '@history'] },
  () => {
    const clean: HistoryWriteSource[] = [
      // The single real writer is exempt; it is also the only caller that omits a directory.
      { path: HISTORY_WRITE_OWNER, content: 'recordRunToHistory(manifest);' },
      // A test that injects a directory cannot reach production history.
      { path: 'tests/smoke/example.spec.ts', content: 'recordRunToHistory(manifest, tempDir);' },
      // Reading through the maintenance accessor is not writing evidence.
      { path: 'scripts/example.ts', content: 'historyStoreForMaintenance().loadHistory();' },
      // Reading the production directory is allowed; only writing to it is a violation.
      { path: 'scripts/example2.ts', content: 'const dir = HISTORY_STORE_DIR;' },
    ];
    expect(findHistoryWriteIsolationViolations(clean)).toEqual([]);

    const violating: HistoryWriteSource[] = [
      // A call with no injected directory falls back to the production default.
      { path: 'tests/smoke/bad-call.spec.ts', content: 'recordRunToHistory(manifest);' },
      // The removed ambient accessor.
      { path: 'fixtures/bad-fixture.ts', content: 'defaultHistoryStore().recordManifest(manifest);' },
      // A store rooted directly on the production evidence directory.
      {
        path: 'tests/smoke/bad-store.spec.ts',
        content: 'new HistoryStore(HISTORY_STORE_DIR).recordManifest(manifest);',
      },
    ];
    const violations = findHistoryWriteIsolationViolations(violating);
    expect(violations).toHaveLength(3);
    expect(violations[0]).toContain('tests/smoke/bad-call.spec.ts');
    expect(violations[1]).toContain('fixtures/bad-fixture.ts');
    expect(violations[2]).toContain('tests/smoke/bad-store.spec.ts');
  },
);

test(
  'reporter-shaped manifest is recorded exactly once into the injected directory',
  { tag: ['@INFRA-014', '@smoke', '@read-only', '@reporting', '@history'] },
  () => {
    const { dir, dispose } = tempHistoryDir();
    try {
      const manifest = manifestWith([reporterRecord()], '20260916100000000-14001');

      recordRunToHistory(manifest, dir);
      expect(manifest.run.runId).toBe('20260916100000000-14001');

      const history = historyStoreForMaintenance(dir).loadHistory();
      expect(history).toHaveLength(1);
      expect(history[0]?.runId).toBe(manifest.run.runId);
      expect(history[0]?.manifest.totals.passed).toBe(1);

      // Append-only: re-recording the same run is still a no-op.
      recordRunToHistory(manifest, dir);
      expect(historyStoreForMaintenance(dir).loadHistory()).toHaveLength(1);
    } finally {
      dispose();
    }
  },
);

test(
  'synthetic manifests are refused — relative spec path, and missing run id',
  { tag: ['@INFRA-014', '@smoke', '@read-only', '@reporting', '@history'] },
  () => {
    const { dir, dispose } = tempHistoryDir();
    try {
      // The exact fabricated shape that once leaked into history: a relative spec path.
      const relative = manifestWith(
        [{ ...reporterRecord(), file: 'tests/a.spec.ts' }],
        '20260916100000000-14002',
      );
      expect(() => recordRunToHistory(relative, dir)).toThrow(HistoryWriteError);

      // A manifest with no run id has no history key and cannot be correlated with a run.
      const withId = manifestWith([reporterRecord()], '20260916100000000-14003');
      const withoutId = { ...withId, run: { ...withId.run, runId: '' } };
      expect(() => recordRunToHistory(withoutId, dir)).toThrow(HistoryWriteError);

      // Both refusals happened before anything was written.
      expect(historyStoreForMaintenance(dir).loadHistory()).toEqual([]);
    } finally {
      dispose();
    }
  },
);

test(
  'the maintenance accessor cannot expose the writer',
  { tag: ['@INFRA-014', '@smoke', '@read-only', '@reporting', '@history'] },
  () => {
    const store = historyStoreForMaintenance(HISTORY_STORE_DIR);

    // Compile-time narrowing assertion: if `recordManifest` ever becomes visible on the
    // maintenance surface, this directive is unused and `npm run typecheck` fails.
    // @ts-expect-error recordManifest is deliberately absent from HistoryMaintenanceStore.
    store.recordManifest;

    // Runtime half: the returned object is a wrapper, not the store, so the writer is genuinely
    // absent rather than merely hidden from the type.
    expect('recordManifest' in store).toBe(false);
    expect(typeof store.loadHistory).toBe('function');
    expect(typeof store.repairHistory).toBe('function');

    // The production directory is inside the gitignored artifacts root.
    expect(HISTORY_STORE_DIR).toBe(join(ARTIFACTS_ROOT, 'history'));
  },
);

test(
  'history reporting classifies zero-test invocations separately from execution runs',
  { tag: ['@INFRA-014', '@smoke', '@read-only', '@reporting', '@history'] },
  () => {
    const execution = manifestWith([reporterRecord()], '20260916100000000-14004');
    const invocation = manifestWith([], '20260916100000000-14005');
    const executionEntry = entryOf(execution);
    const invocationEntry = entryOf(invocation);

    expect(historyRunKind(executionEntry)).toBe('execution');
    expect(historyRunKind(invocationEntry)).toBe('invocation');

    const entries = [executionEntry, invocationEntry];
    const { executions, invocations } = classifyHistoryEntries(entries);
    expect(executions.map((entry) => entry.runId)).toEqual([execution.run.runId]);
    expect(invocations.map((entry) => entry.runId)).toEqual([invocation.run.runId]);

    // The report states both, and an invocation is never counted as a run.
    const report = buildHistoryReport(entries);
    expect(report).toMatch(/execution runs\s*:\s*1/);
    expect(report).toMatch(/zero-test invocations\s*:\s*1/);
    expect(report).toContain(invocation.run.runId);
    expect(report).toContain('invocation');

    // The opt-in failure gate follows the most recent EXECUTION, never an invocation or old history.
    expect(latestExecutionRun(entries)?.runId).toBe(execution.run.runId);
    expect(latestExecutionRun([invocationEntry])).toBeNull();
    expect(evaluateHistoryFailureGate(entries).failed).toBe(false);
    expect(evaluateHistoryFailureGate([invocationEntry])).toEqual({
      failed: false,
      runId: null,
      failedCount: 0,
      timedOutCount: 0,
      incomplete: null,
      coverageGap: null,
    });

    // A failing newest execution is the one thing that fires the gate.
    const failing = manifestWith([{ ...reporterRecord(), outcome: 'failed' }], '20260916100000000-14006');
    expect(evaluateHistoryFailureGate([entryOf(failing)])).toEqual({
      failed: true,
      coverageGap: null,
      runId: failing.run.runId,
      failedCount: 1,
      timedOutCount: 0,
      incomplete: null,
    });

    // --since filters by start time; an out-of-window date excludes everything.
    expect(filterHistorySince(entries, '2026-09-01')).toHaveLength(2);
    expect(filterHistorySince(entries, '2026-09-17')).toEqual([]);
  },
);

test(
  'Phase 18.4 (S2) — latestTwoExecutionRuns selects the latest two executions in store order',
  { tag: ['@INFRA-014', '@smoke', '@read-only', '@reporting', '@history'] },
  () => {
    const run1 = entryOf(manifestWith([reporterRecord()], '20260916100000000-14101'));
    const run2 = entryOf(manifestWith([reporterRecord()], '20260916100000000-14102'));
    const invocation = entryOf(manifestWith([], '20260916100000000-14103'));

    // Mixed history: interleaved and trailing invocations never displace the executions.
    expect(latestTwoExecutionRuns([run1, invocation, run2, invocation])).toEqual({
      baseline: run1,
      current: run2,
    });

    // Order follows the store order: baseline is the older of the two latest executions.
    expect(latestTwoExecutionRuns([run1, run2])).toEqual({ baseline: run1, current: run2 });

    // Zero-test entries are not executions: fewer than two executions yields nulls, never throws.
    expect(() => latestTwoExecutionRuns([invocation])).not.toThrow();
    expect(latestTwoExecutionRuns([invocation])).toEqual({ baseline: null, current: null });
    expect(latestTwoExecutionRuns([run1])).toEqual({ baseline: null, current: null });
    expect(latestTwoExecutionRuns([])).toEqual({ baseline: null, current: null });
  },
);

test(
  'Phase 18.4 (S4) — dashboard history state matches the history engine summary',
  { tag: ['@INFRA-014', '@smoke', '@read-only', '@reporting', '@history'] },
  async () => {
    const { buildHistoryState } = await import('../../dashboard/server.ts');
    const { dir, dispose } = tempHistoryDir();
    try {
      // Two executions plus a zero-test invocation, recorded into the isolated store.
      recordRunToHistory(manifestWith([reporterRecord()], '20260916100000000-14201'), dir);
      recordRunToHistory(manifestWith([], '20260916100000000-14202'), dir);
      recordRunToHistory(
        manifestWith([{ ...reporterRecord(), outcome: 'failed' }], '20260916100000000-14203'),
        dir,
      );

      const state = buildHistoryState(dir);
      const engine = buildHistorySummary(historyStoreForMaintenance(dir).loadHistory());

      // The dashboard projects the engine counts exactly: no second rollup math.
      expect(state.available).toBe(true);
      expect(state.error).toBeNull();
      expect(state.totalEntries).toBe(engine.totalEntries);
      expect(state.executions).toBe(engine.executions);
      expect(state.invocations).toBe(engine.invocations);
      expect(state.cumulative).toEqual(engine.cumulative);

      // Spot-check the seeded shape: 3 entries, 2 executions, and the invocation excluded
      // from the cumulative totals.
      expect(state.totalEntries).toBe(3);
      expect(state.executions).toBe(2);
      expect(state.invocations).toBe(1);
      expect(state.cumulative).toEqual({
        runs: 2,
        tests: 2,
        passed: 1,
        failed: 1,
        timedOut: 0,
        flaky: 0,
      });

      // The recent window carries every entry (limit 15 respected) newest-first.
      expect(state.recent).toHaveLength(3);
      expect(state.recent.map((entry) => entry.runId)).toContain('20260916100000000-14201');
    } finally {
      dispose();
    }
  },
);

test(
  'Phase 18.4 (S8) — getRunManifest reads one recorded run through the boundary',
  { tag: ['@INFRA-014', '@smoke', '@read-only', '@reporting', '@history'] },
  () => {
    const { dir, dispose } = tempHistoryDir();
    try {
      const manifest = manifestWith([reporterRecord()], '20260916100000000-14301');
      recordRunToHistory(manifest, dir);

      // A recorded run resolves with its manifest.
      expect(getRunManifest(dir, '20260916100000000-14301')?.run.runId).toBe('20260916100000000-14301');
      expect(getRunManifest(dir, '20260916100000000-14301')?.run.runId).toBe(
        '20260916100000000-14301',
      );

      // A missing file, a corrupt file, and an invalid run id all yield null — never throw.
      expect(getRunManifest(dir, '20260916100000000-14999')).toBeNull();
      writeFileSync(join(dir, '20260916100000000-14302.manifest.json'), '{ not json', 'utf8');
      expect(getRunManifest(dir, '20260916100000000-14302')).toBeNull();
      expect(getRunManifest(dir, '../escape')).toBeNull();
      expect(getRunManifest(dir, '')).toBeNull();
    } finally {
      dispose();
    }
  },
);

test(
  'Phase 18.4 (S8) — per-run history reads go through getRunManifest',
  { tag: ['@INFRA-014', '@smoke', '@read-only', '@reporting', '@history'] },
  () => {
    const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
    expect(serverSource).toContain('getRunManifest(HISTORY_DIR');
    expect(serverSource).not.toContain('readRecordedManifest');
    expect(serverSource).not.toContain('RUN_ID_PATTERN');
  },
);
