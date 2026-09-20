import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import {
  buildSloAnalytics,
  SLO_ANALYTICS_SCHEMA_VERSION,
  SLO_ERROR_BUDGET_PERCENT,
  SLO_TARGET_PASS_RATE_PERCENT,
} from '../../reporting/slo.ts';
import type { HistoryEntry } from '../../reporting/history.ts';
import type { FlakeAnalytics } from '../../reporting/flake.ts';

function entry(runId: string, passed: number, failed = 0): HistoryEntry {
  return {
    runId,
    startedAt: '2026-09-19T20:00:00.000Z',
    manifest: {
      totals: {
        total: passed + failed,
        passed,
        failed,
        timedOut: 0,
        skipped: 0,
        interrupted: 0,
        flaky: 0,
        expectedTests: passed + failed,
      },
    } as unknown as HistoryEntry['manifest'],
  };
}

const emptyFlake: FlakeAnalytics = {
  schemaVersion: 1,
  analyzedRunCount: 0,
  tests: [],
  candidates: [],
  quarantinedIds: [],
};

test.describe('AH-001 SLO analytics contract', () => {
  test('schema and fixed targets are pinned', { tag: ['@AH-001'] }, () => {
    expect(SLO_ANALYTICS_SCHEMA_VERSION).toBe(1);
    expect(SLO_TARGET_PASS_RATE_PERCENT).toBe(99);
    expect(SLO_ERROR_BUDGET_PERCENT).toBe(1);
  });

  test('run totals define the evaluated denominator', { tag: ['@AH-001'] }, () => {
    const report = buildSloAnalytics([entry('run-001', 1)], emptyFlake, 0, 0);
    expect(report.slo.evaluatedTests).toBe(1);
    expect(report.slo.successRatePercent).toBe(100);
    expect(report.slo.met).toBe(true);
  });

  test('one percent hard-failure rate consumes the full error budget', { tag: ['@AH-001'] }, () => {
    const report = buildSloAnalytics([entry('run-002', 99, 1)], emptyFlake, 0, 1);
    expect(report.slo.successRatePercent).toBe(99);
    expect(report.slo.errorBudgetConsumedPercent).toBe(100);
    expect(report.slo.errorBudgetRemainingPercent).toBe(0);
    expect(report.defectDensity.observedDefectDensityProxyPer100Tests).toBe(1);
    expect(report.defectDensity.failureEvidenceRunCount).toBe(1);
  });

  test('below target fails the advisory SLO', { tag: ['@AH-001'] }, () => {
    const report = buildSloAnalytics([entry('run-003', 98, 2)], emptyFlake, 0, 1);
    expect(report.slo.successRatePercent).toBe(98);
    expect(report.slo.met).toBe(false);
    expect(report.slo.errorBudgetRemainingPercent).toBe(0);
  });

  test('catalog binding is stable', { tag: ['@AH-001'] }, () => {
    const item = TEST_CATALOG.find((c) => c.id === 'AH-001');
    expect(item).toBeDefined();
    expect(item?.status).toBe('automated');
    expect(item?.specPath).toBe('tests/smoke/AH-001.spec.ts');
  });
});
