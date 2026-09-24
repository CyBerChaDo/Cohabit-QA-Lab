/**
 * PERF-002 — the perf analysis is mathematically pinned: median, nearest-rank
 * p95, regression ratios, and the strict ratio boundary.
 *
 * The analysis in reporting/performance.ts (analyzeSamples, compareToBaseline,
 * and the verdict wiring inside buildPerfEvidence) must stay deterministic, so
 * this spec fixes the exact math on curated in-memory sample literals — nothing
 * is measured, no wall clock is read, and no evidence file is required.
 */

import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import {
  DEFAULT_RATIO_LIMIT,
  analyzeSamples,
  compareToBaseline,
  buildPerfEvidence,
  PerfError,
  type PerfEnvironment,
} from '../../reporting/performance.ts';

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

test.describe('PERF-002 perf analysis contract', () => {
  test('schema pin: the default ratio limit is 8', { tag: ['@PERF-002'] }, () => {
    expect(DEFAULT_RATIO_LIMIT).toBe(8);
  });

  test('analyzeSamples: median, nearest-rank p95 and max for an odd sample set', { tag: ['@PERF-002'] }, () => {
    const summary = analyzeSamples([3, 1, 2]);
    expect(summary.count).toBe(3);
    expect(summary.medianMs).toBe(2);
    expect(summary.p95Ms).toBe(3);
    expect(summary.maxMs).toBe(3);
  });

  test('analyzeSamples: even counts average the two middle values and p95 uses ceil(0.95n)', { tag: ['@PERF-002'] }, () => {
    const even = analyzeSamples([4, 2, 6, 10]);
    expect(even.count).toBe(4);
    expect(even.medianMs).toBe(5);
    expect(even.p95Ms).toBe(10);
    expect(even.maxMs).toBe(10);
    const rounded = analyzeSamples([100, 200, 300, 400]);
    expect(rounded.medianMs).toBe(250);
    expect(rounded.p95Ms).toBe(400);
  });

  test('analyzeSamples: fail-closed on empty, non-finite or negative samples', { tag: ['@PERF-002'] }, () => {
    expect(() => analyzeSamples([])).toThrow(PerfError);
    expect(() => analyzeSamples([Number.NaN])).toThrow(PerfError);
    expect(() => analyzeSamples([Number.POSITIVE_INFINITY])).toThrow(PerfError);
    expect(() => analyzeSamples([10, -1])).toThrow(PerfError);
  });

  test('compareToBaseline: no-baseline for null, non-positive or non-finite baselines', { tag: ['@PERF-002'] }, () => {
    for (const baseline of [null, 0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const verdict = compareToBaseline(50, baseline);
      expect(verdict.kind).toBe('no-baseline');
      expect(verdict.ratio).toBeNull();
    }
  });

  test('compareToBaseline: ratio is current/baseline and the boundary at exactly the limit is nominal', { tag: ['@PERF-002'] }, () => {
    const atLimit = compareToBaseline(160, 20);
    expect(atLimit.kind).toBe('nominal');
    expect(atLimit.ratio).toBe(8);
    const pastLimit = compareToBaseline(161, 20);
    expect(pastLimit.kind).toBe('regression');
    expect(pastLimit.ratio).toBeCloseTo(8.05, 5);
    expect(compareToBaseline(40, 20, 1).kind).toBe('regression');
    expect(compareToBaseline(20, 20, 1).kind).toBe('nominal');
  });

  test('compareToBaseline: fail-closed on an invalid current median or ratio limit', { tag: ['@PERF-002'] }, () => {
    expect(() => compareToBaseline(-1, 20)).toThrow(PerfError);
    expect(() => compareToBaseline(Number.NaN, 20)).toThrow(PerfError);
    expect(() => compareToBaseline(50, 20, 0)).toThrow(PerfError);
    expect(() => compareToBaseline(50, 20, -2)).toThrow(PerfError);
    expect(() => compareToBaseline(50, 20, Number.NaN)).toThrow(PerfError);
    expect(() => compareToBaseline(50, 20, Number.POSITIVE_INFINITY)).toThrow(PerfError);
  });

  test('buildPerfEvidence wiring: 8x growth across sizes stays nominal, growth strictly past 8x is flagged', { tag: ['@PERF-002'] }, () => {
    const atLimit = buildPerfEvidence({
      recordedAt: '2026-09-24T12:00:00.000Z',
      environment: environment(),
      metrics: [
        { metricId: 'boundary', description: 'exactly 8x', ratioLimit: 8, sizes: [10, 20], samplesMs: [[100], [800]] },
      ],
    });
    expect(atLimit.metrics[0]?.verdicts[1]?.kind).toBe('nominal');
    expect(atLimit.metrics[0]?.verdicts[1]?.ratio).toBe(8);
    expect(atLimit.metrics[0]?.flagged).toBe(false);

    const pastLimit = buildPerfEvidence({
      recordedAt: '2026-09-24T12:00:00.000Z',
      environment: environment(),
      metrics: [
        { metricId: 'blow-up', description: 'just past 8x', ratioLimit: 8, sizes: [10, 20], samplesMs: [[100], [801]] },
      ],
    });
    expect(pastLimit.metrics[0]?.verdicts[1]?.kind).toBe('regression');
    expect(pastLimit.metrics[0]?.flagged).toBe(true);
  });

  test('catalog binding: PERF-002 is present in the catalog as automated and bound to this spec', { tag: ['@PERF-002'] }, () => {
    const entry = TEST_CATALOG.find((c) => c.id === 'PERF-002');
    expect(entry).toBeDefined();
    expect(entry?.status).toBe('automated');
    expect(entry?.specPath).toBe('tests/smoke/PERF-002.spec.ts');
    expect(entry?.category).toBe('performance');
  });
});