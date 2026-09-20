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

function entry(
  runId: string,
  startedAt: string,
  passed: number,
  failedCatalogIds: string[] = [],
): HistoryEntry {
  const failed = failedCatalogIds.length;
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
        total: passed + failed,
        passed,
        failed,
        timedOut: 0,
        skipped: 0,
        interrupted: 0,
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

  test('catalog binding is stable', { tag: ['@AI-001'] }, () => {
    const item = TEST_CATALOG.find((c) => c.id === 'AI-001');
    expect(item).toBeDefined();
    expect(item?.status).toBe('automated');
    expect(item?.specPath).toBe('tests/smoke/AI-001.spec.ts');
  });
});
