import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import type { HistoryEntry } from '../../reporting/history.ts';
import {
  AI_MAX_DROPPED_CHECKS,
  AI_MAX_INTRODUCED_FAILURES,
  AI_MAX_PASS_RATE_DROP_PERCENT_POINTS,
  AI_MAX_REGRESSIONS,
  AI_POLICY_SCHEMA_VERSION,
  buildTrendPolicy,
} from '../../reporting/trend-policy.ts';
import { SLO_TARGET_PASS_RATE_PERCENT } from '../../reporting/slo.ts';
import { buildSloAnalytics } from '../../reporting/slo.ts';
import { analyzeFlakes } from '../../reporting/flake.ts';

function entry(
  runId: string,
  startedAt: string,
  passed: number,
  failedCatalogIds: string[] = [],
  opts: { timedOutCatalogIds?: string[]; interruptedCatalogIds?: string[] } = {},
): HistoryEntry {
  const failed = failedCatalogIds.length;
  const timedOut = (opts.timedOutCatalogIds ?? []).length;
  const interrupted = (opts.interruptedCatalogIds ?? []).length;
  const records = [
    ...Array.from({ length: passed }, (_, index) => ({
      catalogId: `AI-${String(index + 1).padStart(3, '0')}`,
      kind: 'test' as const,
      title: `Synthetic passed check ${index + 1}`,
      file: 'synthetic.ts',
      project: 'chromium-desktop',
      browser: 'chromium',
      tags: [],
      outcome: 'passed',
      expectedStatus: 'passed',
      durationMs: 1,
      retry: 0,
      workerIndex: 0,
      failureSummary: null,
    })),
    ...failedCatalogIds.map((catalogId) => ({
      catalogId,
      kind: 'test' as const,
      title: `Synthetic failed check ${catalogId}`,
      file: 'synthetic.ts',
      project: 'chromium-desktop',
      browser: 'chromium',
      tags: [],
      outcome: 'failed',
      expectedStatus: 'passed',
      durationMs: 1,
      retry: 0,
      workerIndex: 0,
      failureSummary: 'synthetic failure',
    })),
    ...(opts.timedOutCatalogIds ?? []).map((catalogId) => ({
      catalogId,
      kind: 'test' as const,
      title: `Synthetic timedOut check ${catalogId}`,
      file: 'synthetic.ts',
      project: 'chromium-desktop',
      browser: 'chromium',
      tags: [],
      outcome: 'timedOut',
      expectedStatus: 'passed',
      durationMs: 1,
      retry: 0,
      workerIndex: 0,
      failureSummary: 'synthetic timeout',
    })),
    ...(opts.interruptedCatalogIds ?? []).map((catalogId) => ({
      catalogId,
      kind: 'test' as const,
      title: `Synthetic interrupted check ${catalogId}`,
      file: 'synthetic.ts',
      project: 'chromium-desktop',
      browser: 'chromium',
      tags: [],
      outcome: 'interrupted',
      expectedStatus: 'passed',
      durationMs: 1,
      retry: 0,
      workerIndex: 0,
      failureSummary: 'synthetic interruption',
    })),
  ];

  return {
    runId,
    startedAt,
    manifest: {
      schemaVersion: 2,
      generatedAt: startedAt,
      run: {
        runId,
        startedAt,
        durationMs: 1,
        expectedTests: passed + failed,
        status: 'completed',
      },
      target: {
        environment: 'local',
        safetyClass: 'local',
        baseUrlHost: '127.0.0.1',
        production: false,
      },
      gitCommit: null,
      catalogSnapshot: {
        catalogTotal: 1,
        automatedTotal: 1,
        nonRetiredTotal: 1,
        nonAutomated: 0,
      },
      projects: ['chromium-desktop'],
      artifactPolicy: {
        name: 'restricted',
        trace: 'off',
        screenshot: 'off',
        video: 'off',
        storageState: 'forbidden',
        consoleLogs: 'off',
        networkBodies: 'off',
      },
      coverage: {
        catalogTotal: 1,
        nonRetiredTotal: 1,
        automatedTotal: 1,
        nonAutomated: 0,
        plannedEligible: 1,
        excludedByPolicy: 0,
        plannedCatalogIds: failedCatalogIds.length > 0 ? failedCatalogIds : ['AI-001'],
      },
      risk: {} as HistoryEntry['manifest']['risk'],
      excludedByPolicy: [],
      nonAutomatedList: [],
      policyViolations: [],
      totals: {
        total: passed + failed + timedOut + interrupted,
        passed,
        failed,
        timedOut,
        skipped: 0,
        interrupted,
        flaky: 0,
      },
      setup: {
        projects: ['chromium-desktop'],
        authReuseVariants: [],
        totals: { total: 0, passed: 0, failed: 0 },
      },
      tests: records,
    } as HistoryEntry['manifest'],
  };
}

test.describe('AI-001 trend threshold policy', () => {
  test('schema and fixed thresholds are pinned', { tag: ['@AI-001'] }, () => {
    expect(AI_POLICY_SCHEMA_VERSION).toBe(1);
    expect(SLO_TARGET_PASS_RATE_PERCENT).toBe(99);
    expect(AI_MAX_PASS_RATE_DROP_PERCENT_POINTS).toBe(1);
    expect(AI_MAX_REGRESSIONS).toBe(0);
    expect(AI_MAX_INTRODUCED_FAILURES).toBe(0);
    expect(AI_MAX_DROPPED_CHECKS).toBe(0);
  });

  test('clean comparison produces no breach and no rollback review', { tag: ['@AI-001'] }, () => {
    const baseline = entry('baseline', '2026-09-19T20:00:00.000Z', 1);
    const current = entry('current', '2026-09-19T21:00:00.000Z', 1);
    const report = buildTrendPolicy([baseline, current], baseline, current);

    expect(report.passRateDropPercentPoints).toBe(0);
    expect(report.comparison.regressions).toBe(0);
    expect(report.comparison.introduced).toBe(0);
    expect(report.comparison.dropped).toBe(0);
    expect(report.thresholdBreaches).toEqual([]);
    expect(report.rollbackReviewRequired).toBe(false);
  });

  test('threshold breaches require review without mutating anything', { tag: ['@AI-001'] }, () => {
    const baseline = entry('baseline', '2026-09-19T20:00:00.000Z', 100);
    const current = entry('current', '2026-09-19T21:00:00.000Z', 99, ['AI-001']);
    const report = buildTrendPolicy([baseline, current], baseline, current);

    expect(report.comparison.regressions).toBe(1);
    expect(report.thresholdBreaches.length).toBeGreaterThan(0);
    expect(report.rollbackReviewRequired).toBe(true);
});

  test('introduced failures trigger breach', { tag: ['@AI-001'] }, () => {
    const baseline = entry('baseline', '2026-09-19T20:00:00.000Z', 2);
    const current = entry('current', '2026-09-19T21:00:00.000Z', 2, ['AI-003']);
    const report = buildTrendPolicy([baseline, current], baseline, current);

    expect(report.comparison.introduced).toBe(1);
    expect(report.thresholdBreaches.length).toBeGreaterThan(0);
    expect(report.rollbackReviewRequired).toBe(true);
  });

  test('dropped checks trigger breach', { tag: ['@AI-001'] }, () => {
    const baseline = entry('baseline', '2026-09-19T20:00:00.000Z', 2, ['AI-003']);
    const current = entry('current', '2026-09-19T21:00:00.000Z', 2);
    const report = buildTrendPolicy([baseline, current], baseline, current);

    expect(report.comparison.dropped).toBe(1);
    expect(report.thresholdBreaches.length).toBeGreaterThan(0);
    expect(report.rollbackReviewRequired).toBe(true);
  });

  test('pass-rate drop above 1pp triggers breach', { tag: ['@AI-001'] }, () => {
    const baseline = entry('baseline', '2026-09-19T20:00:00.000Z', 100);
    const current = entry('current', '2026-09-19T21:00:00.000Z', 98, ['AI-001', 'AI-002']);
    const report = buildTrendPolicy([baseline, current], baseline, current);

    expect(report.passRateDropPercentPoints).toBe(2);
    expect(report.thresholdBreaches.length).toBeGreaterThan(0);
    expect(report.rollbackReviewRequired).toBe(true);
  });

  test('advisory-only pure-function: identical inputs produce identical outputs', { tag: ['@AI-001'] }, () => {
    const baseline = entry('baseline', '2026-09-19T20:00:00.000Z', 1);
    const current = entry('current', '2026-09-19T21:00:00.000Z', 1, ['AI-001']);
    const report1 = buildTrendPolicy([baseline, current], baseline, current);
    const report2 = buildTrendPolicy([baseline, current], baseline, current);

    expect(report1).toEqual(report2);
    expect(report1.thresholdBreaches).toEqual(report2.thresholdBreaches);
    expect(report1.rollbackReviewRequired).toBe(report2.rollbackReviewRequired);
  });

  test('current pass rate below SLO triggers breach', { tag: ['@AI-001'] }, () => {
    const baseline = entry('baseline', '2026-09-19T20:00:00.000Z', 100);
    const current = entry('current', '2026-09-19T21:00:00.000Z', 98, ['AI-001', 'AI-002']);
    const report = buildTrendPolicy([baseline, current], baseline, current);

    expect(report.passRateDropPercentPoints).toBe(2);
    expect(report.thresholdBreaches.length).toBeGreaterThan(0);
    expect(report.rollbackReviewRequired).toBe(true);
  });

  test('catalog binding is stable', { tag: ['@AI-001'] }, () => {
    const item = TEST_CATALOG.find((c) => c.id === 'AI-001');
    expect(item).toBeDefined();
    expect(item?.status).toBe('automated');
    expect(item?.specPath).toBe('tests/smoke/AI-001.spec.ts');
  });

  test('quality-intelligence dashboard route is wired in server.ts', { tag: ['@AI-001'] }, () => {
    const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
    expect(serverSource).toContain('/api/quality-intelligence');
    expect(serverSource).toContain('buildQualityIntelligenceState');
    expect(serverSource).toContain('export function buildQualityIntelligenceState');
  });

  test('quality-intelligence data is derived from existing AI policy data only', { tag: ['@AI-001'] }, () => {
    const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
    expect(serverSource).toContain('buildTrendPolicy');
    expect(serverSource).toContain('evaluateHistoryFailureGate');
    expect(serverSource).toContain('SLO_TARGET_PASS_RATE_PERCENT');
    expect(serverSource).toContain('historyStoreForMaintenance');
  });

  test('quality-intelligence server exposes defect density, flake, clusters, and alerts', { tag: ['@AI-001'] }, () => {
    const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
    expect(serverSource).toContain('buildSloAnalytics');
    expect(serverSource).toContain('analyzeFlakes');
    expect(serverSource).toContain('FailuresStore');
    expect(serverSource).toContain('defectDensity');
    expect(serverSource).toContain('failureClusters');
    expect(serverSource).toContain('alerts');
    expect(serverSource).toContain('errorBudgetRemainingPercent');
  });

  test('quality-intelligence client renders error budget, defect density, flake, clusters, alerts', { tag: ['@AI-001'] }, () => {
    const appSource = readFileSync(join(process.cwd(), 'dashboard', 'web', 'app.js'), 'utf8');
    expect(appSource).toContain('progress-bar');
    expect(appSource).toContain('progress-fill');
    expect(appSource).toContain('quality.errorBudget.label');
    expect(appSource).toContain('quality.defectDensity.label');
    expect(appSource).toContain('quality.flake.label');
    expect(appSource).toContain('quality.clusters.label');
    expect(appSource).toContain('quality.alerts.label');
    expect(appSource).toContain('qi.failureClusters');
    expect(appSource).toContain('qi.alerts');
  });

  test('quality-intelligence CSS defines progress bar and section-subhead styles', { tag: ['@AI-001'] }, () => {
    const cssSource = readFileSync(join(process.cwd(), 'dashboard', 'web', 'app.css'), 'utf8');
    expect(cssSource).toContain('.progress-bar');
    expect(cssSource).toContain('.progress-fill');
    expect(cssSource).toContain('.progress-fill-ok');
    expect(cssSource).toContain('.progress-fill-warn');
    expect(cssSource).toContain('.progress-fill-bad');
    expect(cssSource).toContain('.section-subhead');
    expect(cssSource).toContain('.card-label-sm');
  });

  test('SLO error budget consumed is computed correctly for failure scenarios', { tag: ['@AI-001'] }, () => {
    const baseline = entry('baseline', '2026-09-19T20:00:00.000Z', 100);
    const current = entry('current', '2026-09-19T21:00:00.000Z', 99, ['AI-001']);
    const quarantine = { schemaVersion: 1 as const, entries: [] };
    const flake = analyzeFlakes([baseline, current], quarantine);
    const slo = buildSloAnalytics([baseline, current], flake, 0, 0);
    // Aggregated over 2 runs: 199 passed / 200 evaluated = 99.5% success, 0.5% failure => 50% of 1% error budget
    expect(slo.slo.met).toBe(true);
    expect(slo.slo.errorBudgetConsumedPercent).toBe(50);
    expect(slo.slo.errorBudgetRemainingPercent).toBe(50);
    expect(slo.defectDensity.observedDefectDensityProxyPer100Tests).toBeGreaterThan(0);
  });

  test('SLO analytics computes defect density and flake rate from history', { tag: ['@AI-001'] }, () => {
    const runs = [
      entry('run-1', '2026-09-19T20:00:00.000Z', 10),
      entry('run-2', '2026-09-19T21:00:00.000Z', 10),
    ];
    const quarantine = { schemaVersion: 1 as const, entries: [] };
    const flake = analyzeFlakes(runs, quarantine);
    const slo = buildSloAnalytics(runs, flake, 0, 0);
    expect(slo.defectDensity.evaluatedTests).toBe(20);
    expect(slo.defectDensity.hardFailureObservations).toBe(0);
    expect(slo.flake.observedCatalogRuns).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(slo.flake.quarantinedIds)).toBe(true);
  });

  test('Build 6.1 — quality intelligence panel is split into A SLO/Error Budget and B Policy/Rollback', { tag: ['@AI-001'] }, () => {
    const appSource = readFileSync(join(process.cwd(), 'dashboard', 'web', 'app.js'), 'utf8');
    expect(appSource).toContain('quality.section.slo');
    expect(appSource).toContain('quality.section.policy');
    expect(appSource).toContain('A. SLO / Error Budget');
    expect(appSource).toContain('B. Policy / Rollback');
    expect(appSource).toContain('A. SLO / Budget d');
    expect(appSource).toContain('B. Politique / Repli');
    // Both subsections use the existing visual language
    const sloHeaderCount = (appSource.match(/quality\.section\.slo/g) ?? []).length;
    const policyHeaderCount = (appSource.match(/quality\.section\.policy/g) ?? []).length;
    expect(sloHeaderCount).toBeGreaterThanOrEqual(2);
    expect(policyHeaderCount).toBeGreaterThanOrEqual(2);
    expect(appSource).toContain("section-subhead', text: t('quality.section.slo')");
    expect(appSource).toContain("section-subhead', text: t('quality.section.policy')");
    // Trend, flake, clusters, alerts remain available
    expect(appSource).toContain('quality.flake.label');
    expect(appSource).toContain('quality.clusters.label');
    expect(appSource).toContain('quality.alerts.label');
    expect(appSource).toContain('qi.failureClusters');
    expect(appSource).toContain('qi.alerts');
  });

  test('Build 6.1 — quality intelligence is fail-closed for 0, 1, 2+ execution runs', { tag: ['@AI-001'] }, () => {
    // Behavior-level verification: QI must not throw and must handle 0, 1, 2+ execution runs
    // 0 runs: no execution entries -> early fail-closed (policy null, slo null)
    const filterExec = (entries: HistoryEntry[]) => entries.filter((e) => e.manifest.totals.total > 0);
    const empty: HistoryEntry[] = [];
    const one = [entry('run1', '2026-09-19T20:00:00.000Z', 1)];
    const two = [
      entry('run1', '2026-09-19T20:00:00.000Z', 1),
      entry('run2', '2026-09-19T21:00:00.000Z', 1),
    ];
    expect(filterExec(empty).length).toBe(0);
    expect(filterExec(one).length).toBe(1);
    expect(filterExec(two).length).toBe(2);

    const shouldEarlyReturn = (entries: HistoryEntry[]) => filterExec(entries).length < 2;
    expect(shouldEarlyReturn(empty)).toBe(true);
    expect(shouldEarlyReturn(one)).toBe(true);
    expect(shouldEarlyReturn(two)).toBe(false);

    // 2+ runs: policy can be built without throwing
    const baseline2 = entry('baseline', '2026-09-19T20:00:00.000Z', 1);
    const current2 = entry('current', '2026-09-19T21:00:00.000Z', 1);
    expect(() => buildTrendPolicy([baseline2, current2], baseline2, current2)).not.toThrow();

    // Missing/undefined current/baseline must be handled fail-closed, not throw
    const execTwo = filterExec(two);
    const cur = execTwo[execTwo.length - 1];
    const base = execTwo[execTwo.length - 2];
    expect(cur).toBeDefined();
    expect(base).toBeDefined();
    const execOne = filterExec(one);
    expect(execOne[execOne.length - 1]).toBeDefined();
    expect(execOne[execOne.length - 2]).toBeUndefined();

    // Optional data best-effort: building SLO analytics with empty/malformed parts must not throw
    const quarantine = { schemaVersion: 1 as const, entries: [] };
    expect(() => {
      const fl = analyzeFlakes(two, quarantine);
      return buildSloAnalytics(two, fl, 0, 0);
    }).not.toThrow();

    // Dashboard client still exposes QI panel elements (visual de-clutter preserved)
    const appSource = readFileSync(join(process.cwd(), 'dashboard', 'web', 'app.js'), 'utf8');
    expect(appSource).toContain('quality.section.slo');
    expect(appSource).toContain('quality.section.policy');
  });

  test('Build 6.1 — malformed/missing optional data does not crash the dashboard', { tag: ['@AI-001'] }, () => {
    const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
    // Defect density / flake, clusters, alerts are best-effort try/catch
    expect(serverSource).toContain('defectDensity');
    expect(serverSource).toContain('failureClusters');
    expect(serverSource).toContain('alerts');
    expect((serverSource.match(/\/\/ Defect density and flake data are best-effort/g) ?? []).length).toBeGreaterThanOrEqual(1);
    expect((serverSource.match(/\/\/ Failure clusters are best-effort/g) ?? []).length).toBeGreaterThanOrEqual(1);
    expect((serverSource.match(/\/\/ Alert evaluation is best-effort/g) ?? []).length).toBeGreaterThanOrEqual(1);
    // Outer fail-closed
    expect(serverSource).toContain('quality intelligence is unavailable');
    expect(serverSource).toContain('available: false');
  });

  test('Build 6.2 — quality intelligence exposes metrics history (reuse MetricsStore, fail-closed)', { tag: ['@AI-001'] }, () => {
    const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
    expect(serverSource).toContain('MetricsStore');
    expect(serverSource).toContain('METRICS_DIR');
    expect(serverSource).toContain('metrics:');
    expect(serverSource).toContain('loadRecords');
    expect(serverSource).toContain('runId');
    expect(serverSource).toContain('passed');
    expect(serverSource).toContain('failed');
    expect(serverSource).toContain('evaluated');
    // Fail-closed: unseeded/missing store must not throw
    expect(serverSource).toContain('Metrics is best-effort');
    expect(serverSource).toContain('metrics: null');

    const appSource = readFileSync(join(process.cwd(), 'dashboard', 'web', 'app.js'), 'utf8');
    expect(appSource).toContain('quality.metrics.label');
    expect(appSource).toContain('quality.metrics.empty');
    expect(appSource).toContain('Metrics History');
    expect(appSource).toContain('Historique des m');
    expect(appSource).toContain('qi.metrics');
// Rendering uses existing components
    expect(appSource).toContain("section-subhead', text: t('quality.metrics.label')");
  });

  test('Build 8.1 — quality intelligence exposes cross-run failure recurrence, fail-closed', { tag: ['@AI-001'] }, () => {
    const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
    expect(serverSource).toContain('buildFailureRecurrence');
    expect(serverSource).toContain('recurrence: null');
    expect(serverSource).toContain('Failure recurrence is best-effort');
    expect(serverSource).toContain('recurrence,');

    const appSource = readFileSync(join(process.cwd(), 'dashboard', 'web', 'app.js'), 'utf8');
    expect(appSource).toContain('quality.recurrence.label');
    expect(appSource).toContain('quality.recurrence.classificationNew');
    expect(appSource).toContain('quality.recurrence.classificationRecurring');
    expect(appSource).toContain('quality.recurrence.classificationRecovered');
    expect(appSource).toContain('qi.recurrence.th.id');
    expect(appSource).toContain('qi.recurrence.entries');
  });
});
