/**
 * PERF-001 — the perf evidence contract is pinned: schema-versioned provenance,
 * unique metrics, aligned sizes/samples, and fail-closed construction.
 *
 * The measurement half of the performance harness lives in scripts/perf-measure.ts
 * (wall-clock timing + evidence write under artifacts/perf/); this spec pins the
 * pure contract in reporting/performance.ts so the CLI cannot drift silently.
 * Everything evaluates in memory on fabricated samples — no store, no evidence
 * file, no environment, no wall clock.
 */

import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import {
  PERF_EVIDENCE_SCHEMA_VERSION,
  PERF_TOOL,
  DEFAULT_RATIO_LIMIT,
  buildPerfEvidence,
  PerfError,
  type PerfEnvironment,
  type PerfEvidence,
} from '../../reporting/performance.ts';

function environment(overrides: Partial<PerfEnvironment> = {}): PerfEnvironment {
  return {
    node: 'v22.18.0',
    platform: 'linux',
    arch: 'x64',
    cpus: 4,
    commit: '0123456789abcdef0123456789abcdef01234567',
    host: 'perf-spec-host',
    ...overrides,
  };
}

function buildSampleEvidence(metrics: Array<{ metricId: string; samples: number[][] }>, overrides: { recordedAt?: string } = {}): PerfEvidence {
  return buildPerfEvidence({
    recordedAt: overrides.recordedAt ?? '2026-09-24T12:00:00.000Z',
    environment: environment(),
    metrics: metrics.map((metric) => ({
      metricId: metric.metricId,
      description: `benchmark ${metric.metricId}`,
      ratioLimit: DEFAULT_RATIO_LIMIT,
      sizes: metric.samples.map((_, index) => (index + 1) * 10),
      samplesMs: metric.samples,
    })),
  });
}

test.describe('PERF-001 perf evidence contract', () => {
  test('schema pin: the evidence schema is version 1 and the only produced tool is perf-measure', { tag: ['@PERF-001'] }, () => {
    expect(PERF_EVIDENCE_SCHEMA_VERSION).toBe(1);
    expect(PERF_TOOL).toBe('perf-measure');
    const evidence = buildSampleEvidence([{ metricId: 'sample', samples: [[10], [20]] }]);
    expect(evidence.schemaVersion).toBe(1);
    expect((evidence as { schemaVersion: unknown }).schemaVersion).toBe(PERF_EVIDENCE_SCHEMA_VERSION);
    expect(evidence.tool).toBe('perf-measure');
  });

  test('provenance: recordedAt and the environment fingerprint are recorded verbatim', { tag: ['@PERF-001'] }, () => {
    const recordedAt = '2026-09-24T12:00:00.000Z';
    const evidence = buildSampleEvidence([{ metricId: 'sample', samples: [[10]] }], { recordedAt });
    expect(evidence.recordedAt).toBe(recordedAt);
    expect(evidence.environment).toEqual(environment());
    expect(String(evidence.environment.commit)).toBe('0123456789abcdef0123456789abcdef01234567');
  });

  test('structure: every metric carries id/description in ms unit with one summary and one verdict per ascending size', { tag: ['@PERF-001'] }, () => {
    const evidence = buildSampleEvidence([
      { metricId: 'first', samples: [[10], [20], [30]] },
      { metricId: 'second', samples: [[5]] },
    ]);
    expect(evidence.metrics).toHaveLength(2);
    const [first, second] = evidence.metrics;
    expect(first?.metricId).toBe('first');
    expect(first?.description).toBe('benchmark first');
    expect(first?.unit).toBe('ms');
    expect(first?.ratioLimit).toBe(DEFAULT_RATIO_LIMIT);
    expect(first?.sizes).toEqual([10, 20, 30]);
    expect(first?.results).toHaveLength(3);
    expect(first?.verdicts).toHaveLength(3);
    expect(second?.sizes).toEqual([10]);
    expect(second?.results).toHaveLength(1);
    expect(second?.verdicts).toHaveLength(1);
  });

  test('verdict wiring: the first size is always no-baseline and each later size compares against the previous size median', { tag: ['@PERF-001'] }, () => {
    const evidence = buildSampleEvidence([{ metricId: 'flat', samples: [[100], [100], [100]] }]);
    const metric = evidence.metrics[0];
    expect(metric).toBeDefined();
    expect(metric?.verdicts[0]?.kind).toBe('no-baseline');
    expect(metric?.verdicts[0]?.ratio).toBeNull();
    for (const verdict of metric?.verdicts.slice(1) ?? []) {
      expect(verdict.kind).toBe('nominal');
      expect(verdict.ratio).toBe(1);
    }
    expect(metric?.flagged).toBe(false);
  });

  test('flagged: true exactly when at least one verdict is a regression', { tag: ['@PERF-001'] }, () => {
    const clean = buildSampleEvidence([{ metricId: 'clean', samples: [[100], [100]] }]);
    expect(clean.metrics[0]?.flagged).toBe(false);
    const blowUp = buildSampleEvidence([{ metricId: 'blow-up', samples: [[100], [900]] }]);
    const metric = blowUp.metrics[0];
    expect(metric).toBeDefined();
    expect(metric?.verdicts[1]?.kind).toBe('regression');
    expect(metric?.flagged).toBe(true);
  });

  test('fail-closed construction: invalid input raises PerfError instead of producing evidence', { tag: ['@PERF-001'] }, () => {
    const base = () => buildSampleEvidence([{ metricId: 'ok', samples: [[10], [20]] }]);
    expect(base).not.toThrow();

    const withMetrics = (metrics: Parameters<typeof buildPerfEvidence>[0]['metrics']) =>
      buildPerfEvidence({
        recordedAt: '2026-09-24T12:00:00.000Z',
        environment: environment(),
        metrics,
      });
    const okMetric = { metricId: 'ok', description: 'ok', ratioLimit: 8, sizes: [10, 20], samplesMs: [[10], [20]] };
    const sizesFor = (sizes: number[], samples: number[][]) => ({ metricId: 'm', description: 'm', ratioLimit: 8, sizes, samplesMs: samples });

    expect(() => buildPerfEvidence({ recordedAt: '', environment: environment(), metrics: [okMetric] })).toThrow(PerfError);
    expect(() => buildPerfEvidence({ recordedAt: '2026-09-24T12:00:00.000Z', environment: environment(), metrics: [] })).toThrow(PerfError);
    expect(() => withMetrics([okMetric, okMetric])).toThrow(/duplicate metricId ok/);
    expect(() => withMetrics([sizesFor([10, 20], [[10]])])).toThrow(/one sample list per size/);
    expect(() => withMetrics([sizesFor([10, 10], [[10], [20]])])).toThrow(/strictly ascending/);
    expect(() => withMetrics([sizesFor([20, 10], [[10], [20]])])).toThrow(/strictly ascending/);
    expect(() => withMetrics([sizesFor([10, 20], [])])).toThrow(PerfError);
    expect(() => withMetrics([sizesFor([10, 20], [[], [20]])])).toThrow(/no measured samples/);
    expect(() => withMetrics([sizesFor([10, 20], [[Number.NaN], [20]])])).toThrow(PerfError);
    expect(() => withMetrics([sizesFor([10, 20], [[10], [-1]])])).toThrow(PerfError);
    expect(() => withMetrics([{ ...okMetric, ratioLimit: 0 }])).toThrow(PerfError);
    expect(() => buildPerfEvidence({ recordedAt: '2026-09-24T12:00:00.000Z', environment: { ...environment(), cpus: 0 }, metrics: [okMetric] })).toThrow(/environment.cpus/);
  });

  test('catalog binding: PERF-001 is present in the catalog as automated and bound to this spec', { tag: ['@PERF-001'] }, () => {
    const entry = TEST_CATALOG.find((c) => c.id === 'PERF-001');
    expect(entry).toBeDefined();
    expect(entry?.status).toBe('automated');
    expect(entry?.specPath).toBe('tests/smoke/PERF-001.spec.ts');
    expect(entry?.category).toBe('performance');
  });
});