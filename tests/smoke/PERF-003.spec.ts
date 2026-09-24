/**
 * PERF-003 — the real-data perf contract is pinned: dataset fingerprinting, mismatch refusal, the
 * advisory ratio limits, and one-summary evidence per real metric.
 *
 * The real-data contract in reporting/perf-real-data.ts (fingerprinting, baseline refusal,
 * metric descriptors and advisory constants) must stay deterministic, so this spec fixes it on
 * fabricated in-memory fingerprints and sample literals — nothing is measured, no wall clock is
 * read, and no evidence file or store is required.
 */

import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import { buildPerfEvidence, PerfError } from '../../reporting/performance.ts';
import {
  REAL_DATA_METRIC_IDS,
  REAL_DATA_RATIO_LIMIT,
  REAL_DATA_READS,
  buildRealDataMetricInputs,
  datasetsMatch,
  decideBaselineMode,
  fingerprintDataset,
  realDataMetricDescription,
} from '../../reporting/perf-real-data.ts';

function sampleCounts(): Record<(typeof REAL_DATA_METRIC_IDS)[number], number[]> {
  return {
    'history-report': [5],
    'trend-points': [5],
    'failure-clustering': [5],
    'metrics-alerts': [5],
    verify: [5],
  };
}

test.describe('PERF-003 real-data perf contract', () => {
  test('constants: the real-data read count is pinned to 8 and the advisory ratio limit to 2', { tag: ['@PERF-003'] }, () => {
    expect(REAL_DATA_READS).toBe(8);
    expect(REAL_DATA_RATIO_LIMIT).toBe(2);
  });

  test('metric set: exactly the five read-only real-data operations, each with an advisory description', { tag: ['@PERF-003'] }, () => {
    expect(REAL_DATA_METRIC_IDS).toEqual([
      'history-report',
      'trend-points',
      'failure-clustering',
      'metrics-alerts',
      'verify',
    ]);
    for (const metricId of REAL_DATA_METRIC_IDS) {
      const description = realDataMetricDescription(metricId);
      expect(description.length).toBeGreaterThan(0);
    }
    expect(realDataMetricDescription('verify')).toContain('advisory only');
    expect(realDataMetricDescription('verify')).toContain('NOT an analytics engine');
  });

  test('fingerprintDataset: deterministic, real:-prefixed, and distinct for differing populations', { tag: ['@PERF-003'] }, () => {
    const a = { historyEntries: 10, runManifestTests: 3, metricsRecords: 2, alertRules: 1 };
    expect(fingerprintDataset(a)).toMatch(/^real:[0-9a-f]{16}$/);
    expect(fingerprintDataset(a)).toBe(fingerprintDataset({ historyEntries: 10, runManifestTests: 3, metricsRecords: 2, alertRules: 1 }));
    expect(fingerprintDataset(a)).not.toBe(fingerprintDataset({ ...a, historyEntries: 11 }));
  });

  test('refusal: matching fingerprints compare; differing or unproven baselines are refused', { tag: ['@PERF-003'] }, () => {
    const fingerprint = fingerprintDataset({ historyEntries: 10, runManifestTests: 3, metricsRecords: 2, alertRules: 1 });
    expect(datasetsMatch(fingerprint, fingerprint)).toBe(true);
    expect(datasetsMatch(fingerprint, fingerprintDataset({ ...{ historyEntries: 10, runManifestTests: 3, metricsRecords: 2, alertRules: 1 }, historyEntries: 99 }))).toBe(false);
    expect(decideBaselineMode(fingerprint, fingerprint)).toBe('compare');
    expect(decideBaselineMode(fingerprint, null)).toBe('dataset-differs');
    expect(decideBaselineMode(fingerprint, 'real:other')).toBe('dataset-differs');
  });

  test('descriptors: every real-data metric is measured at size [1] and a missing sample list fails closed', { tag: ['@PERF-003'] }, () => {
    const inputs = buildRealDataMetricInputs(sampleCounts());
    expect(inputs.length).toBe(REAL_DATA_METRIC_IDS.length);
    for (const metric of inputs) {
      expect(metric.sizes).toEqual([1]);
      expect(metric.ratioLimit).toBe(REAL_DATA_RATIO_LIMIT);
      expect(metric.samplesMs[0]?.length).toBe(1);
    }
    const missing: Record<(typeof REAL_DATA_METRIC_IDS)[number], number[]> = {} as Record<(typeof REAL_DATA_METRIC_IDS)[number], number[]>;
    for (const metricId of REAL_DATA_METRIC_IDS) {
      if (metricId !== 'metrics-alerts') missing[metricId] = [5];
    }
    expect(() => buildRealDataMetricInputs(missing)).toThrow(PerfError);
  });

  test('evidence wiring: schema v1, tool perf-measure, dataset recorded verbatim, one summary and verdict per metric', { tag: ['@PERF-003'] }, () => {
    const dataset = fingerprintDataset({ historyEntries: 10, runManifestTests: 3, metricsRecords: 2, alertRules: 1 });
    const evidence = buildPerfEvidence({
      recordedAt: '2026-09-24T12:00:00.000Z',
      environment: {
        node: 'v22.18.0',
        platform: 'linux',
        arch: 'x64',
        cpus: 4,
        commit: '0123456789abcdef0123456789abcdef01234567',
        host: 'perf-spec-host',
        dataset,
      },
      metrics: buildRealDataMetricInputs(sampleCounts()),
    });
    expect(evidence.schemaVersion).toBe(1);
    expect(evidence.tool).toBe('perf-measure');
    expect(evidence.environment.dataset).toBe(dataset);
    expect(evidence.metrics.length).toBe(REAL_DATA_METRIC_IDS.length);
    for (const metric of evidence.metrics) {
      expect(metric.sizes).toEqual([1]);
      expect(metric.results.length).toBe(1);
      expect(metric.verdicts.length).toBe(1);
      expect(metric.verdicts[0]?.kind).toBe('no-baseline');
      expect(metric.verdicts[0]?.ratio).toBeNull();
      expect(metric.flagged).toBe(false);
    }
  });

  test('catalog binding: PERF-003 is present in the catalog as automated and bound to this spec', { tag: ['@PERF-003'] }, () => {
    const entry = TEST_CATALOG.find((c) => c.id === 'PERF-003');
    expect(entry).toBeDefined();
    expect(entry?.status).toBe('automated');
    expect(entry?.specPath).toBe('tests/smoke/PERF-003.spec.ts');
    expect(entry?.category).toBe('performance');
  });
});