/**
 * OPS-001 — trend reporting is deterministic, run-accurate, and honest about regressions.
 *
 * "Is quality getting better or worse?" is only answerable if the movement signal itself is
 * trustworthy. This spec pins the trend engine on both directions, the same discipline as
 * INFRA-015 and VISUAL-001:
 *
 *   - RUNS ARE RUNS — zero-test invocations are excluded, so a `--list` can never read as a run;
 *   - WORST OUTCOME WINS — a catalog id that failed anywhere in a run did not pass;
 *   - COMPARISON IS LOUD — a regression, a fix, a still-failing check, a newly-introduced failure
 *     and a dropped check are five distinct results, and an unknown baseline is refused;
 *   - SUMMARY IS HONEST — pass rates and the consecutive-green streak are computed from the data,
 *     not asserted by the engine's author.
 *
 * The engine is pure over `HistoryEntry` values, so this spec builds history in memory: no store,
 * no artifacts and no browser are touched, and no synthetic evidence can reach real history.
 */

import { test, expect } from '../../fixtures/test.ts';
import type { HistoryEntry } from '../../reporting/history.ts';
import type { ManifestRecord, RunManifest } from '../../reporting/manifest.ts';
import {
  buildTrendPoints,
  catalogOutcomeMap,
  compareLatestToBaseline,
  compareRuns,
  formatTrendReport,
  summarizeTrend,
} from '../../reporting/trend.ts';

interface RecordSpec {
  id: string | null;
  outcome: string;
  retry?: number;
  project?: string;
}

function record(spec: RecordSpec): ManifestRecord {
  return {
    catalogId: spec.id,
    kind: 'test',
    title: spec.id === null ? 'untagged check' : `${spec.id} check`,
    file: `/repo/tests/${spec.id ?? 'untagged'}.spec.ts`,
    project: spec.project ?? 'chromium-desktop',
    browser: 'chromium',
    tags: spec.id === null ? [] : [`@${spec.id}`],
    outcome: spec.outcome,
    expectedStatus: 'passed',
    durationMs: 10,
    retry: spec.retry ?? 0,
    workerIndex: 0,
    failureSummary: spec.outcome === 'failed' ? 'expected true, received false' : null,
    failureClass: spec.outcome === 'failed' ? 'assertion' : null,
    evidencePaths: [],
  };
}

interface EntryOverrides {
  status?: string;
  expectedTests?: number;
  plannedIds?: string[];
  interrupted?: number;
}

function entry(runId: string, startedAt: string, records: ManifestRecord[], overrides: EntryOverrides = {}): HistoryEntry {
  const failed = records.filter((item) => item.outcome === 'failed').length;
  const timedOut = records.filter((item) => item.outcome === 'timedOut').length;
  const plannedIds =
    overrides.plannedIds ?? records.filter((item) => item.catalogId !== null).map((item) => item.catalogId as string);
  const manifest = {
    schemaVersion: 2,
    generatedAt: startedAt,
    run: {
      runId,
      startedAt,
      durationMs: 1000,
      expectedTests: overrides.expectedTests ?? records.length,
      status: overrides.status ?? 'passed',
    },
    target: { environment: 'local', safetyClass: 'local', baseUrlHost: '127.0.0.1:4173', production: false },
    gitCommit: null,
    catalogSnapshot: { catalogTotal: 0, automatedTotal: 0, nonRetiredTotal: 0, nonAutomated: 0 },
    projects: ['chromium-desktop'],
    artifactPolicy: {
      name: 'rich',
      trace: 'off',
      screenshot: 'off',
      video: 'off',
      storageState: 'forbidden',
      consoleLogs: 'off',
      networkBodies: 'off',
    },
    coverage: {
      catalogTotal: 0,
      nonRetiredTotal: 0,
      automatedTotal: 0,
      nonAutomated: 0,
      plannedEligible: 0,
      excludedByPolicy: 0,
      plannedCatalogIds: plannedIds,
    },
    risk: {},
    excludedByPolicy: [],
    nonAutomatedList: [],
    policyViolations: [],
    totals: {
      total: records.length,
      passed: records.filter((item) => item.outcome === 'passed').length,
      failed,
      timedOut,
      skipped: records.filter((item) => item.outcome === 'skipped').length,
      interrupted: overrides.interrupted ?? records.filter((item) => item.outcome === 'interrupted').length,
      flaky: records.filter((item) => item.outcome === 'passed' && item.retry > 0).length,
    },
    setup: { projects: [], authReuseVariants: [], totals: { total: 0, passed: 0, failed: 0 } },
    tests: records,
  };
  return { runId, startedAt, manifest: manifest as unknown as RunManifest };
}

test(
  'trend points cover execution runs only, in chronological order, with honest rates',
  { tag: ['@OPS-001', '@smoke', '@read-only', '@analytics', '@phase3'] },
  async () => {
    const invocation = entry('run-invocation', '2026-09-01T00:00:00.000Z', []);
    const later = entry('run-b', '2026-09-03T00:00:00.000Z', [
      record({ id: 'OPS-001', outcome: 'passed' }),
      record({ id: 'OPS-003', outcome: 'failed' }),
    ]);
    const earlier = entry('run-a', '2026-09-02T00:00:00.000Z', [record({ id: 'OPS-001', outcome: 'passed' })]);

    const points = buildTrendPoints([later, invocation, earlier]);

    expect(points.map((point) => point.runId)).toEqual(['run-a', 'run-b']);
    expect(points[0]!.passRate).toBe(100);
    expect(points[0]!.green).toBe(true);
    expect(points[1]!.passRate).toBe(50);
    expect(points[1]!.green).toBe(false);

    // A zero-test invocation never appears as a run and never becomes a rate denominator.
    expect(points.some((point) => point.runId === 'run-invocation')).toBe(false);
  },
);

test(
  'a catalog id that runs more than once collapses to its worst outcome',
  { tag: ['@OPS-001', '@smoke', '@read-only', '@analytics', '@phase3'] },
  async () => {
    const manifest = entry('run-multi', '2026-09-02T00:00:00.000Z', [
      record({ id: 'OPS-001', outcome: 'passed', project: 'chromium-desktop' }),
      record({ id: 'OPS-001', outcome: 'failed', project: 'chromium-mobile' }),
      record({ id: 'OPS-003', outcome: 'passed' }),
    ]).manifest;

    const outcomes = catalogOutcomeMap(manifest);
    expect(outcomes.get('OPS-001'), 'a check that failed in one project did not pass').toBe('failed');
    expect(outcomes.get('OPS-003')).toBe('passed');
  },
);

test(
  'a pinned baseline separates regressions from fixes',
  { tag: ['@OPS-001', '@smoke', '@read-only', '@analytics', '@phase3'] },
  async () => {
    const baseline = entry('baseline', '2026-09-02T00:00:00.000Z', [
      record({ id: 'OPS-001', outcome: 'passed' }),
      record({ id: 'OPS-003', outcome: 'failed' }),
    ]);
    const current = entry('current', '2026-09-03T00:00:00.000Z', [
      record({ id: 'OPS-001', outcome: 'failed' }),
      record({ id: 'OPS-003', outcome: 'passed' }),
    ]);

    const comparison = compareRuns(baseline, current);
    expect(comparison.regressions.map((delta) => delta.catalogId)).toEqual(['OPS-001']);
    expect(comparison.fixed.map((delta) => delta.catalogId)).toEqual(['OPS-003']);
    expect(comparison.regressions[0]).toEqual({ catalogId: 'OPS-001', baseline: 'passed', current: 'failed' });
  },
);

test(
  'still-failing, introduced and dropped checks are distinguished',
  { tag: ['@OPS-001', '@smoke', '@read-only', '@analytics', '@phase3'] },
  async () => {
    const baseline = entry('baseline', '2026-09-02T00:00:00.000Z', [
      record({ id: 'OPS-001', outcome: 'failed' }),
      record({ id: 'OPS-003', outcome: 'passed' }),
    ]);
    const current = entry('current', '2026-09-03T00:00:00.000Z', [
      record({ id: 'OPS-001', outcome: 'failed' }),
      record({ id: 'OPS-002', outcome: 'failed' }),
    ]);

    const comparison = compareRuns(baseline, current);
    expect(comparison.stillFailing.map((delta) => delta.catalogId)).toEqual(['OPS-001']);
    expect(comparison.introduced.map((delta) => delta.catalogId)).toEqual(['OPS-002']);
    expect(comparison.dropped.map((delta) => delta.catalogId)).toEqual(['OPS-003']);
    expect(comparison.regressions).toEqual([]);
    expect(comparison.unchanged).toBe(0);
  },
);

test(
  'an unknown or zero-test baseline is refused loudly',
  { tag: ['@OPS-001', '@smoke', '@read-only', '@analytics', '@phase3'] },
  async () => {
    const invocation = entry('run-invocation', '2026-09-01T00:00:00.000Z', []);
    const current = entry('current', '2026-09-03T00:00:00.000Z', [record({ id: 'OPS-001', outcome: 'passed' })]);
    const entries = [invocation, current];

    expect(() => compareLatestToBaseline(entries, 'does-not-exist')).toThrow(/unknown baseline/);
    expect(() => compareLatestToBaseline(entries, 'run-invocation')).toThrow(/zero-test invocation/);
  },
);

test(
  'the summary counts the consecutive green streak from the latest end, and an empty window is explicit',
  { tag: ['@OPS-001', '@smoke', '@read-only', '@analytics', '@phase3'] },
  async () => {
    const green = (runId: string, startedAt: string): HistoryEntry =>
      entry(runId, startedAt, [record({ id: 'OPS-001', outcome: 'passed' })]);
    const red = entry('run-red', '2026-09-02T00:00:00.000Z', [record({ id: 'OPS-001', outcome: 'failed' })]);
    const points = buildTrendPoints([
      green('run-green-1', '2026-09-01T00:00:00.000Z'),
      red,
      green('run-green-2', '2026-09-03T00:00:00.000Z'),
      green('run-green-3', '2026-09-04T00:00:00.000Z'),
    ]);

    const summary = summarizeTrend(points);
    expect(summary.runs).toBe(4);
    expect(summary.greenRuns).toBe(3);
    expect(summary.consecutiveGreen).toBe(2);
    expect(summary.latestPassRate).toBe(100);
    expect(summary.averagePassRate).toBe(75);
    expect(formatTrendReport(points, null)).toContain('TREND REPORT');
    expect(formatTrendReport([], null)).toContain('No execution runs recorded yet');
  },
);
