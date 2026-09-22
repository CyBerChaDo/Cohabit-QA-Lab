import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import type { HistoryEntry } from '../../reporting/history.ts';
import {
  buildRiskScores,
  detectAnomalies,
  RISK_SCHEMA_VERSION,
  MAX_RISK,
} from '../../reporting/risk.ts';

function entry(
  runId: string,
  startedAt: string,
  passed: number,
  failedCatalogIds: string[] = [],
): HistoryEntry {
  const records = [
    ...Array.from({ length: passed }, (_, i) => ({
      catalogId: `RISK-${String(i + 1).padStart(3, '0')}`,
      kind: 'test' as const,
      title: `Synthetic passed ${i + 1}`,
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
    ...failedCatalogIds.map((cid) => ({
      catalogId: cid,
      kind: 'test' as const,
      title: `Synthetic failed ${cid}`,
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
      run: { runId, startedAt, durationMs: 1, expectedTests: passed + failedCatalogIds.length, status: 'completed' },
      target: { environment: 'local', safetyClass: 'local', baseUrlHost: '127.0.0.1', production: false },
      gitCommit: null,
      catalogSnapshot: { catalogTotal: 1, automatedTotal: 1, nonRetiredTotal: 1, nonAutomated: 0 },
      projects: ['chromium-desktop'],
      artifactPolicy: { name: 'restricted', trace: 'off', screenshot: 'off', video: 'off', storageState: 'forbidden', consoleLogs: 'off', networkBodies: 'off' },
      coverage: { catalogTotal: 1, nonRetiredTotal: 1, automatedTotal: 1, nonAutomated: 0, plannedEligible: 1, excludedByPolicy: 0, plannedCatalogIds: ['RISK-001'] },
      risk: {} as any,
      excludedByPolicy: [],
      nonAutomatedList: [],
      policyViolations: [],
      totals: { total: passed + failedCatalogIds.length, passed, failed: failedCatalogIds.length, timedOut: 0, skipped: 0, interrupted: 0, flaky: 0 },
      setup: { projects: ['chromium-desktop'], authReuseVariants: [], totals: { total: 0, passed: 0, failed: 0 } },
      tests: records,
    } as any,
  };
}

test.describe('RISK-001 per-test risk and anomaly detection', () => {
  test('schema is pinned', { tag: ['@RISK-001'] }, () => {
    expect(RISK_SCHEMA_VERSION).toBe(1);
    expect(MAX_RISK).toBe(100);
  });

  test('reuses existing evidence — no new store', { tag: ['@RISK-001'] }, () => {
    const history = [
      entry('run1', '2026-09-19T20:00:00.000Z', 10),
      entry('run2', '2026-09-19T21:00:00.000Z', 9, ['RISK-001']),
    ];
    const risks = buildRiskScores(history);
    expect(risks.length).toBeGreaterThan(0);
    for (const r of risks) {
      expect(r.costCents).toBe(0);
      expect(r.aiAssisted).toBe(false);
      expect(r.observedFacts).toBeDefined();
      expect(r.interpretation).toBeDefined();
      expect(r.riskScore).toBeGreaterThanOrEqual(0);
      expect(r.riskScore).toBeLessThanOrEqual(MAX_RISK);
    }
  });

  test('deterministic scores', { tag: ['@RISK-001'] }, () => {
    const history = [
      entry('run1', '2026-09-19T20:00:00.000Z', 10),
      entry('run2', '2026-09-19T21:00:00.000Z', 8, ['RISK-001', 'RISK-002']),
    ];
    const a = buildRiskScores(history).map((r) => `${r.catalogId}:${r.riskScore}:${r.severity}`);
    const b = buildRiskScores(history).map((r) => `${r.catalogId}:${r.riskScore}:${r.severity}`);
    expect(a).toEqual(b);
  });

  test('observedFacts vs interpretation separation', { tag: ['@RISK-001'] }, () => {
    const history = [entry('run1', '2026-09-19T20:00:00.000Z', 10), entry('run2', '2026-09-19T21:00:00.000Z', 9, ['RISK-001'])];
    const risks = buildRiskScores(history);
    const r = risks.find((x) => x.catalogId === 'RISK-001')!;
    expect(r).toBeDefined();
    expect(r.observedFacts.flakeRatePercent).toBeDefined();
    expect(r.observedFacts.regressionCount).toBeDefined();
    expect(r.interpretation).toContain('risk');
    expect(r.observedFacts).not.toEqual(r.interpretation);
    expect(r.factors.flake).toBeDefined();
    expect(r.factors.regression).toBeDefined();
  });

  test('empty history graceful degradation', { tag: ['@RISK-001'] }, () => {
    expect(() => buildRiskScores([])).not.toThrow();
    expect(buildRiskScores([])).toEqual([]);
    expect(() => detectAnomalies([], null)).not.toThrow();
    expect(detectAnomalies([], null)).toEqual([]);
    expect(() => detectAnomalies([{ runId: 'a', passRate: 100 }], null)).not.toThrow();
  });

  test('deterministic anomaly detection', { tag: ['@RISK-001'] }, () => {
    // Trend with variance so stdev >0 and last point is >2 sigma away (z ≈ -61)
    const trend = [
      { runId: 'r1', passRate: 100 },
      { runId: 'r2', passRate: 99 },
      { runId: 'r3', passRate: 101 },
      { runId: 'r4', passRate: 50 },
    ];
    const a = detectAnomalies(trend, null);
    const b = detectAnomalies(trend, null);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
    expect(a[0]!.kind).toBe('pass-rate');
    expect(a[0]!.severity).toBeDefined();

    const metrics = [
      { runId: 'r1', evaluated: 100 },
      { runId: 'r2', evaluated: 100 },
      { runId: 'r3', evaluated: 100 },
      { runId: 'r4', evaluated: 10 },
    ];
    const ma = detectAnomalies(trend, metrics);
    expect(ma.some((x) => x.kind === 'evaluated')).toBe(true);
  });

  test('catalog binding is stable', { tag: ['@RISK-001'] }, () => {
    const item = TEST_CATALOG.find((c) => c.id === 'RISK-001');
    expect(item).toBeDefined();
    expect(item?.status).toBe('automated');
    expect(item?.specPath).toBe('tests/smoke/RISK-001.spec.ts');
  });

  test('dashboard QI exposes risks/anomalies', { tag: ['@RISK-001'] }, async () => {
    const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
    const state: any = buildQualityIntelligenceState();
    expect('risks' in state).toBe(true);
    expect('anomalies' in state).toBe(true);
    expect(state.risks === null || Array.isArray(state.risks)).toBe(true);
    expect(state.anomalies === null || Array.isArray(state.anomalies)).toBe(true);
    if (Array.isArray(state.risks)) {
      for (const r of state.risks) {
        expect(r.catalogId).toBeDefined();
        expect(r.riskScore).toBeGreaterThanOrEqual(0);
        expect(r.observedFacts).toBeDefined();
        expect(r.interpretation).toBeDefined();
        expect(r.costCents).toBe(0);
        expect(r.aiAssisted).toBe(false);
      }
    }
  });
});
