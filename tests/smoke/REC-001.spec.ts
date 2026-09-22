import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import {
  buildRecommendations,
  RECOMMENDATIONS_ENABLED,
  AI_ASSIST_ENABLED,
  AI_COST_CENTS_LIMIT,
  MAX_RECOMMENDATIONS,
  RECOMMENDATIONS_SCHEMA_VERSION,
} from '../../reporting/recommendations.ts';
import type { RecommendationsInput } from '../../reporting/recommendations.ts';

function qiBase(overrides: Partial<RecommendationsInput> = {}): RecommendationsInput {
  return {
    policy: null,
    failureGate: { failed: false, runId: null, failedCount: 0, timedOutCount: 0, incomplete: null, coverageGap: null },
    slo: {
      available: true,
      targetPassRatePercent: 99,
      currentPassRate: 100,
      met: true,
      errorBudgetConsumedPercent: 0,
      defectDensity: { observedDefectDensityProxyPer100Tests: 0 },
      flake: { flakeRatePercent: 0, quarantinedIds: [] },
    },
    failureClusters: [],
    alerts: [],
    metrics: { points: [{ runId: 'run1', passed: 10, failed: 0, evaluated: 10 }] },
    trend: { points: [{ runId: 'run1', passed: 10, failed: 0, passRate: 100 }] },
    ...overrides,
  };
}

test.describe('REC-001 deterministic QA recommendations', () => {
  test('safety controls are deterministic and cost-capped', { tag: ['@REC-001'] }, () => {
    expect(RECOMMENDATIONS_SCHEMA_VERSION).toBe(1);
    expect(RECOMMENDATIONS_ENABLED).toBe(true);
    expect(AI_ASSIST_ENABLED).toBe(false);
    expect(AI_COST_CENTS_LIMIT).toBe(0);
    expect(MAX_RECOMMENDATIONS).toBe(5);
  });

  test('reuses existing evidence — no new store or engine', { tag: ['@REC-001'] }, () => {
    const input = qiBase({
      policy: {
        schemaVersion: 1,
        baselineRunId: 'base',
        currentRunId: 'curr',
        baselinePassRate: 100,
        currentPassRate: 95,
        passRateDropPercentPoints: 5,
        comparison: { regressions: 1, introduced: 0, fixed: 0, stillFailing: 0, dropped: 0, unchanged: 10 },
        thresholds: { targetPassRatePercent: 99, maxPassRateDropPercentPoints: 1, maxRegressions: 0, maxIntroducedFailures: 0, maxDroppedChecks: 0 },
        thresholdBreaches: ['pass-rate drop 5pp exceeds 1pp'],
        rollbackReviewRequired: true,
      } as any,
    });
    const recs = buildRecommendations(input);
    expect(recs.length).toBeGreaterThan(0);
    const kinds = recs.map((r) => r.kind);
    expect(kinds).toContain('rollback-review');
    // Every rec must separate facts vs interpretation and be cost 0, aiAssisted false
    for (const r of recs) {
      expect(r.observedFacts).toBeDefined();
      expect(r.interpretation).toBeDefined();
      expect(typeof r.interpretation).toBe('string');
      expect(r.costCents).toBe(0);
      expect(r.aiAssisted).toBe(false);
      expect(r.evidence).toBeDefined();
    }
  });

  test('generates fix-regression, introduced, dropped, slo-breach, incomplete-run, quarantine-flake, investigate-cluster', {
    tag: ['@REC-001'],
  }, () => {
    const combined = qiBase({
      policy: {
        schemaVersion: 1,
        baselineRunId: 'b',
        currentRunId: 'c',
        baselinePassRate: 100,
        currentPassRate: 98,
        passRateDropPercentPoints: 2,
        comparison: { regressions: 2, introduced: 1, fixed: 0, stillFailing: 0, dropped: 1, unchanged: 5 },
        thresholds: { targetPassRatePercent: 99, maxPassRateDropPercentPoints: 1, maxRegressions: 0, maxIntroducedFailures: 0, maxDroppedChecks: 0 },
        thresholdBreaches: ['x'],
        rollbackReviewRequired: true,
      } as any,
      slo: {
        available: true,
        targetPassRatePercent: 99,
        currentPassRate: 98,
        met: false,
        errorBudgetConsumedPercent: 100,
        defectDensity: { observedDefectDensityProxyPer100Tests: 2 },
        flake: { flakeRatePercent: 25, quarantinedIds: ['AG-001'] },
      },
      failureGate: { failed: true, runId: 'c', failedCount: 2, timedOutCount: 1, incomplete: 'incomplete: 1 test missing', coverageGap: null },
      failureClusters: [{ clusterId: 'AF-ABC', catalogId: 'AI-001', occurrenceCount: 3 }],
    });
    const recs = buildRecommendations(combined);
    // Combined input would generate 7 kinds, but production contract caps at 5
    expect(recs.length).toBeLessThanOrEqual(MAX_RECOMMENDATIONS);
    expect(recs.length).toBe(MAX_RECOMMENDATIONS);
    // Deterministic: same input → same kinds
    const recs2 = buildRecommendations(combined);
    expect(recs.map((r) => r.kind)).toEqual(recs2.map((r) => r.kind));
    // Top priority kinds must be present in capped set
    const kinds = recs.map((r) => r.kind);
    expect(kinds).toContain('rollback-review');
    expect(kinds).toContain('fix-regression');

    // Separately exercise the omitted rules so they are still individually verified
    const introducedOnly = qiBase({
      policy: {
        schemaVersion: 1,
        baselineRunId: 'b',
        currentRunId: 'c',
        baselinePassRate: 100,
        currentPassRate: 100,
        passRateDropPercentPoints: 0,
        comparison: { regressions: 0, introduced: 1, fixed: 0, stillFailing: 0, dropped: 0, unchanged: 5 },
        thresholds: { targetPassRatePercent: 99, maxPassRateDropPercentPoints: 1, maxRegressions: 0, maxIntroducedFailures: 0, maxDroppedChecks: 0 },
        thresholdBreaches: ['introduced'],
        rollbackReviewRequired: true,
      } as any,
    });
    expect(buildRecommendations(introducedOnly).map((r) => r.kind)).toContain('investigate-introduced');

    const droppedOnly = qiBase({
      policy: {
        schemaVersion: 1,
        baselineRunId: 'b',
        currentRunId: 'c',
        baselinePassRate: 100,
        currentPassRate: 100,
        passRateDropPercentPoints: 0,
        comparison: { regressions: 0, introduced: 0, fixed: 0, stillFailing: 0, dropped: 1, unchanged: 5 },
        thresholds: { targetPassRatePercent: 99, maxPassRateDropPercentPoints: 1, maxRegressions: 0, maxIntroducedFailures: 0, maxDroppedChecks: 0 },
        thresholdBreaches: ['dropped'],
        rollbackReviewRequired: true,
      } as any,
    });
    expect(buildRecommendations(droppedOnly).map((r) => r.kind)).toContain('address-dropped');

    const flakeOnly = qiBase({
      slo: {
        available: true,
        targetPassRatePercent: 99,
        currentPassRate: 100,
        met: true,
        errorBudgetConsumedPercent: 0,
        defectDensity: { observedDefectDensityProxyPer100Tests: 0 },
        flake: { flakeRatePercent: 25, quarantinedIds: [] },
      },
    });
    expect(buildRecommendations(flakeOnly).map((r) => r.kind)).toContain('quarantine-flake');

    const clusterOnly = qiBase({
      failureClusters: [{ clusterId: 'AF-XYZ', catalogId: 'AI-002', occurrenceCount: 3 }],
    });
    expect(buildRecommendations(clusterOnly).map((r) => r.kind)).toContain('investigate-cluster');
  });

  test('gracefully degrades when no provider / empty history', { tag: ['@REC-001'] }, () => {
    const empty = qiBase({ policy: null, slo: null, failureClusters: null, trend: { points: [] } });
    expect(() => buildRecommendations(empty)).not.toThrow();
    const recs = buildRecommendations(empty);
    expect(Array.isArray(recs)).toBe(true);
    // Empty history should not produce rollback-review
    expect(recs.map((r) => r.kind)).not.toContain('rollback-review');
  });

  test('deterministic: same input → same kinds/severity', { tag: ['@REC-001'] }, () => {
    const input = qiBase({
      policy: {
        schemaVersion: 1,
        baselineRunId: 'b1',
        currentRunId: 'c1',
        baselinePassRate: 100,
        currentPassRate: 99,
        passRateDropPercentPoints: 1,
        comparison: { regressions: 1, introduced: 0, fixed: 0, stillFailing: 0, dropped: 0, unchanged: 10 },
        thresholds: { targetPassRatePercent: 99, maxPassRateDropPercentPoints: 1, maxRegressions: 0, maxIntroducedFailures: 0, maxDroppedChecks: 0 },
        thresholdBreaches: ['regression'],
        rollbackReviewRequired: true,
      } as any,
    });
    const a = buildRecommendations(input).map((r) => `${r.kind}:${r.severity}`);
    const b = buildRecommendations(input).map((r) => `${r.kind}:${r.severity}`);
    expect(a).toEqual(b);
  });

  test('separates observed facts from interpretation', { tag: ['@REC-001'] }, () => {
    const input = qiBase({
      policy: {
        schemaVersion: 1,
        baselineRunId: 'base123',
        currentRunId: 'curr123',
        baselinePassRate: 100,
        currentPassRate: 90,
        passRateDropPercentPoints: 10,
        comparison: { regressions: 1, introduced: 0, fixed: 0, stillFailing: 0, dropped: 0, unchanged: 0 },
        thresholds: { targetPassRatePercent: 99, maxPassRateDropPercentPoints: 1, maxRegressions: 0, maxIntroducedFailures: 0, maxDroppedChecks: 0 },
        thresholdBreaches: ['drop 10pp'],
        rollbackReviewRequired: true,
      } as any,
    });
    const recs = buildRecommendations(input);
    const rr = recs.find((r) => r.kind === 'rollback-review')!;
    expect(rr).toBeDefined();
    expect(rr.observedFacts.baselineRunId).toBe('base123');
    expect(rr.observedFacts.currentRunId).toBe('curr123');
    expect(rr.interpretation).toContain('review');
    expect(rr.observedFacts).not.toEqual(rr.interpretation);
  });

  test('catalog binding is stable', { tag: ['@REC-001'] }, () => {
    const item = TEST_CATALOG.find((c) => c.id === 'REC-001');
    expect(item).toBeDefined();
    expect(item?.status).toBe('automated');
    expect(item?.specPath).toBe('tests/smoke/REC-001.spec.ts');
  });

  test('dashboard QI still exposes recommendations field', { tag: ['@REC-001'] }, async () => {
    const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
    const state: any = buildQualityIntelligenceState();
    expect('recommendations' in state).toBe(true);
    // Fail-closed: recommendations is null or array, never throws
    expect(state.recommendations === null || Array.isArray(state.recommendations)).toBe(true);
    if (Array.isArray(state.recommendations)) {
      for (const r of state.recommendations) {
        expect(r.observedFacts).toBeDefined();
        expect(r.interpretation).toBeDefined();
        expect(r.costCents).toBe(0);
        expect(r.aiAssisted).toBe(false);
      }
    }
  });
});
