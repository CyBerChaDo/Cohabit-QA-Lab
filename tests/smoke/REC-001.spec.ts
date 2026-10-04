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
import { METRICS_ALERT_SCHEMA_VERSION } from '../../reporting/metrics-alerts.ts';

function qiBase(overrides: Partial<RecommendationsInput> = {}): RecommendationsInput {
  return {
    policy: null,
    failureGate: { failed: false, runId: null, failedCount: 0, timedOutCount: 0, incomplete: null, coverageGap: null },
    slo: {
      targetPassRatePercent: 99,
      currentPassRate: 100,
      met: true,
      errorBudgetConsumedPercent: 0,
      defectDensity: { observedDefectDensityProxyPer100Tests: 0 },
      flake: { flakeRatePercent: 0, quarantinedIds: [] },
    },
    failureClusters: [],
    // Alerts carry the pure engine's payload since Phase 18.2 (ADR-0034-amend-1), not a bare array.
    // No recommendation rule reads this field, so the fixture only has to be well-typed and say
    // "nothing fired": zero rules checked, zero fired alerts.
    //
    // Phase 18.3 (F7) removed the always-true `available` flag from this shape: availability is
    // owned by the Signal envelope the dashboard wraps it in, so a second copy here could only drift.
    alerts: { schemaVersion: METRICS_ALERT_SCHEMA_VERSION, checked: 0, fired: [] },
    metrics: { points: [{ runId: 'run1', passed: 10, failed: 0, evaluated: 10 }] },
    trend: { points: [{ runId: 'run1', passed: 10, failed: 0, passRate: 100 }] },
    ...overrides,
  };
}

/**
 * An input that trips all eight recommendation rules at once, so the severity cap, the tiebreak and
 * the identity index are all exercised together. Severity is three critical plus five warn.
 */
function richInput(): RecommendationsInput {
  return qiBase({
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

  test('byte-identical output for identical input — no clock, no randomness', { tag: ['@REC-001'] }, async () => {
    const input = richInput();
    // Let the clock advance measurably between the two builds. A wall-clock field would then have
    // to differ, so this is a real sensitivity check rather than a comparison of two reads inside
    // one millisecond.
    const first = buildRecommendations(input);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = buildRecommendations(input);

    expect(JSON.stringify(first)).toBe(JSON.stringify(second));

    // No field on a recommendation may carry a wall-clock value.
    for (let i = 0; i < first.length; i++) {
      expect('createdAt' in first[i]!).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(first[i]!, 'createdAt')).toBe(false);
    }

    // Identity is derived from the capped order, never from a timestamp or a random suffix.
    for (let i = 0; i < first.length; i++) {
      expect(first[i]!.id).toBe(`${first[i]!.kind}-${i}`);
    }

    // And the serialized form is free of anything that looks like an ISO instant.
    expect(JSON.stringify(first)).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
  });

  test('severity first, then kind ascending by code unit (ADR-0040)', { tag: ['@REC-001'] }, () => {
    const recs = buildRecommendations(richInput());
    // All eight rules fire for this input, so the cap keeps five. Severity descending, then kind
    // ascending by code unit — pinned as an exact sequence.
    expect(recs.map((r) => r.kind)).toEqual([
      'fix-regression',
      'rollback-review',
      'slo-breach',
      'address-dropped',
      'incomplete-run',
    ]);

    // Severity never increases along the list.
    const rank: Record<string, number> = { critical: 3, warn: 2, info: 1 };
    const ranks = recs.map((r) => rank[r.severity] ?? 0);
    for (let i = 1; i < ranks.length; i++) {
      expect(ranks[i]!).toBeLessThanOrEqual(ranks[i - 1]!);
    }

    // Within one severity the kind ascends by plain code unit, never by locale collation.
    for (let i = 1; i < recs.length; i++) {
      if (recs[i - 1]!.severity === recs[i]!.severity) {
        expect(recs[i - 1]!.kind < recs[i]!.kind).toBe(true);
      }
    }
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
    // Phase 18.3 (F7): recommendations is a Signal envelope. Fail-closed means it is either resolved
    // with an array payload or unresolved with a null payload — never a throw.
    expect(state.recommendations.available ? Array.isArray(state.recommendations.data) : state.recommendations.data === null).toBe(true);
    if (state.recommendations.available) {
      for (const r of state.recommendations.data) {
        expect(r.observedFacts).toBeDefined();
        expect(r.interpretation).toBeDefined();
        expect(r.costCents).toBe(0);
        expect(r.aiAssisted).toBe(false);
      }
    }
  });

  test('Phase 18.3 (F7) — an unresolved signal reaches the recommender as null', { tag: ['@REC-001'] }, async () => {
    const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
    const state: any = buildQualityIntelligenceState();

    // The dashboard unwraps each envelope at the boundary, so an unresolved signal must arrive as
    // `null` — the shape every recommendation rule already understood — and never as an envelope
    // object a rule would have to learn about.
    const input: RecommendationsInput = {
      policy: state.policy.available ? state.policy.data : null,
      failureGate: state.failureGate.available ? state.failureGate.data : null,
      slo: state.slo.available ? state.slo.data : null,
      failureClusters: state.failureClusters.available ? state.failureClusters.data : null,
      alerts: state.alerts.available ? state.alerts.data : null,
      metrics: state.metrics.available ? state.metrics.data : null,
      trend: state.trend.available ? state.trend.data : null,
    };

    expect(() => buildRecommendations(input)).not.toThrow();
    const recs = buildRecommendations(input);
    expect(Array.isArray(recs)).toBe(true);
    for (const r of recs) {
      expect(r.costCents).toBe(0);
      expect(r.aiAssisted).toBe(false);
    }
  });
});
