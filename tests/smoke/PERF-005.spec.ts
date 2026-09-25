/**
 * PERF-005 — the perf regression decision and gating layer is pinned: the strict ratio boundary at
 * every Phase 11 harness limit, the dataset-refused and no-baseline verdicts that never manufacture
 * a regression, the malformed-numeric fail-closed behavior of the pure engine, the evidence schema
 * version contract (1) the thin CLIs enforce, and the opt-in --fail-on-regression exit decision.
 *
 * Phase 11 Build 4 hardens the DECISION layer the thin CLIs build on top of the already-pinned
 * engines (reporting/performance.ts, reporting/perf-real-data.ts, reporting/perf-dashboard.ts).
 * The CLIs (perf:measure, perf:real-data, perf:dashboard) stay byte-identical; this spec pins their
 * decision inputs and the documented gate composition so a refactor that relaxes the strict boundary,
 * manufactures a regression out of a refusal or a missing baseline, or lets malformed numeric
 * baseline material read as nominal fails CI before it can reach any evidence file. The CLIs also
 * explicitly reject any baseline record whose schemaVersion is not the pinned v1 (verified in the
 * inspected scripts); PERF-005 pins that v1 contract constant the CLIs compare against — it does not
 * launch the CLIs or read their evidence files. Everything evaluates in memory on fabricated samples
 * and fingerprints — no wall clock, no browser, no subprocess, no filesystem, and no network
 * (ADR-0038).
 */

import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import {
  DEFAULT_RATIO_LIMIT,
  PERF_EVIDENCE_SCHEMA_VERSION,
  buildPerfEvidence,
  compareToBaseline,
  PerfError,
  type PerfEnvironment,
  type PerfEvidence,
} from '../../reporting/performance.ts';
import {
  REAL_DATA_RATIO_LIMIT,
  datasetsMatch,
  decideBaselineMode,
  fingerprintDataset,
} from '../../reporting/perf-real-data.ts';
import { buildDashboardMetricInputs } from '../../reporting/perf-dashboard.ts';

function environment(): PerfEnvironment {
  return {
    node: 'v22.18.0',
    platform: 'linux',
    arch: 'x64',
    cpus: 4,
    commit: '0123456789abcdef0123456789abcdef01234567',
    host: 'perf-spec-host',
  };
}

function buildEvidence(metrics: Array<{ metricId: string; ratioLimit: number; samples: number[][] }>): PerfEvidence {
  return buildPerfEvidence({
    recordedAt: '2026-09-24T12:00:00.000Z',
    environment: environment(),
    metrics: metrics.map((metric) => ({
      metricId: metric.metricId,
      description: `benchmark ${metric.metricId}`,
      ratioLimit: metric.ratioLimit,
      sizes: metric.samples.map((_, index) => (index + 1) * 10),
      samplesMs: metric.samples,
    })),
  });
}

test.describe('PERF-005 perf decision and gating contract', () => {
  test('decision: a within-limit comparison is nominal and never flagged at the default and real-data ratio limits', { tag: ['@PERF-005'] }, () => {
    const defaultLimit = compareToBaseline(150, 100, DEFAULT_RATIO_LIMIT);
    expect(defaultLimit.kind).toBe('nominal');
    expect(defaultLimit.ratio).toBe(1.5);
    const realDataLimit = compareToBaseline(30, 20, REAL_DATA_RATIO_LIMIT);
    expect(realDataLimit.kind).toBe('nominal');
    expect(realDataLimit.ratio).toBe(1.5);
    const evidence = buildEvidence([
      { metricId: 'nominal', ratioLimit: DEFAULT_RATIO_LIMIT, samples: [[100], [150]] },
      { metricId: 'real-nominal', ratioLimit: REAL_DATA_RATIO_LIMIT, samples: [[20], [30]] },
    ]);
    expect(evidence.metrics[0]?.verdicts[1]?.kind).toBe('nominal');
    expect(evidence.metrics[1]?.verdicts[1]?.kind).toBe('nominal');
    expect(evidence.metrics.every((metric) => metric.flagged === false)).toBe(true);
  });

  test('decision: the boundary is strict at the ratio limit — exactly equal is nominal, only strictly past is a regression', { tag: ['@PERF-005'] }, () => {
    expect(compareToBaseline(DEFAULT_RATIO_LIMIT * 20, 20).kind).toBe('nominal');
    expect(compareToBaseline(DEFAULT_RATIO_LIMIT * 20 + 0.001, 20).kind).toBe('regression');
    expect(compareToBaseline(REAL_DATA_RATIO_LIMIT * 10, 10, REAL_DATA_RATIO_LIMIT).kind).toBe('nominal');
    expect(compareToBaseline(REAL_DATA_RATIO_LIMIT * 10 + 0.001, 10, REAL_DATA_RATIO_LIMIT).kind).toBe('regression');
  });

  test('decision: past-limit growth is a regression and flags the gate signal; the dashboard route stays one-size no-baseline until a matched baseline comparison', { tag: ['@PERF-005'] }, () => {
    const evidence = buildEvidence([
      { metricId: 'default-blow-up', ratioLimit: DEFAULT_RATIO_LIMIT, samples: [[100], [900]] },
      { metricId: 'real-blow-up', ratioLimit: REAL_DATA_RATIO_LIMIT, samples: [[10], [25]] },
    ]);
    expect(evidence.metrics[0]?.verdicts[1]?.kind).toBe('regression');
    expect(evidence.metrics[1]?.verdicts[1]?.kind).toBe('regression');
    expect(evidence.metrics[0]?.flagged).toBe(true);
    expect(evidence.metrics[1]?.flagged).toBe(true);
    const dashboardEvidence = buildPerfEvidence({
      recordedAt: '2026-09-24T12:00:00.000Z',
      environment: environment(),
      metrics: buildDashboardMetricInputs([12.5, 11.25, 13.0]),
    });
    expect(dashboardEvidence.metrics[0]?.verdicts[0]?.kind).toBe('no-baseline');
    expect(dashboardEvidence.metrics[0]?.flagged).toBe(false);
    expect(compareToBaseline(250, 100, REAL_DATA_RATIO_LIMIT).kind).toBe('regression');
  });

  test('decision: a differing or unproven dataset fingerprint refuses the comparison and never manufactures a verdict', { tag: ['@PERF-005'] }, () => {
    const current = fingerprintDataset({ historyEntries: 10, runManifestTests: 3, metricsRecords: 2, alertRules: 1 });
    const other = fingerprintDataset({ historyEntries: 11, runManifestTests: 3, metricsRecords: 2, alertRules: 1 });
    expect(datasetsMatch(current, other)).toBe(false);
    expect(decideBaselineMode(current, other)).toBe('dataset-differs');
    expect(decideBaselineMode(current, null)).toBe('dataset-differs');
    expect(decideBaselineMode(current, current)).toBe('compare');
  });

  test('decision: without a baseline the verdict is no-baseline and can never flag a regression', { tag: ['@PERF-005'] }, () => {
    expect(compareToBaseline(5000, null).kind).toBe('no-baseline');
    expect(compareToBaseline(5000, null).ratio).toBeNull();
    const firstRun = buildEvidence([{ metricId: 'first-run', ratioLimit: DEFAULT_RATIO_LIMIT, samples: [[5000]] }]);
    const metric = firstRun.metrics[0];
    expect(metric?.verdicts[0]?.kind).toBe('no-baseline');
    expect(metric?.verdicts[0]?.ratio).toBeNull();
    expect(metric?.flagged).toBe(false);
  });

  test('contract: the evidence schema version stays pinned to 1 for the CLIs, and malformed numeric baseline material fails closed via the engine and is never read as nominal', { tag: ['@PERF-005'] }, () => {
    expect(compareToBaseline(50, null).kind).toBe('no-baseline');
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const verdict = compareToBaseline(50, bad);
      expect(verdict.kind).toBe('no-baseline');
      expect(verdict.kind).not.toBe('nominal');
      expect(verdict.kind).not.toBe('regression');
    }
    expect(() => compareToBaseline(Number.NaN, 20)).toThrow(PerfError);
    expect(() => compareToBaseline(50, 20, 0)).toThrow(PerfError);
    expect(() => compareToBaseline(50, 20, -2)).toThrow(PerfError);
    expect(() => buildPerfEvidence({ recordedAt: '2026-09-24T12:00:00.000Z', environment: environment(), metrics: [] })).toThrow(/at least one benchmark metric/);
    // Contract pin: the CLIs (perf:measure, perf:real-data, perf:dashboard) additionally reject any
    // baseline record whose schemaVersion !== PERF_EVIDENCE_SCHEMA_VERSION (verified in the inspected
    // scripts). This test pins that v1 contract constant the CLIs compare against; it does not
    // exercise the CLI refusal code path itself.
    expect(PERF_EVIDENCE_SCHEMA_VERSION).toBe(1);
  });

  test('decision: the opt-in gate fires only on a returned regression verdict; the advisory default stays exit 0', { tag: ['@PERF-005'] }, () => {
    const nominalEvidence = buildEvidence([{ metricId: 'clean', ratioLimit: DEFAULT_RATIO_LIMIT, samples: [[100], [150]] }]);
    const regressionEvidence = buildEvidence([{ metricId: 'blow-up', ratioLimit: DEFAULT_RATIO_LIMIT, samples: [[100], [900]] }]);
    expect(nominalEvidence.metrics[0]?.flagged).toBe(false);
    expect(regressionEvidence.metrics[0]?.flagged).toBe(true);
    expect(regressionEvidence.metrics[0]?.verdicts[1]?.kind).toBe('regression');
    const hasRegressionVerdict = (evidence: PerfEvidence): boolean =>
      evidence.metrics.some((metric) => metric.verdicts.some((verdict) => verdict.kind === 'regression'));
    const gateExit = (evidence: PerfEvidence, failOnRegression: boolean): number =>
      hasRegressionVerdict(evidence) && failOnRegression ? 1 : 0;
    expect(gateExit(nominalEvidence, false)).toBe(0);
    expect(gateExit(nominalEvidence, true)).toBe(0);
    expect(gateExit(regressionEvidence, false)).toBe(0);
    expect(gateExit(regressionEvidence, true)).toBe(1);
  });

  test('catalog binding: PERF-005 is present in the catalog as automated and bound to this spec', { tag: ['@PERF-005'] }, () => {
    const entry = TEST_CATALOG.find((c) => c.id === 'PERF-005');
    expect(entry).toBeDefined();
    expect(entry?.status).toBe('automated');
    expect(entry?.specPath).toBe('tests/smoke/PERF-005.spec.ts');
    expect(entry?.category).toBe('performance');
  });
});