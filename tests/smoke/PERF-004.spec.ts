/**
 * PERF-004 — the dashboard-route perf contract is pinned: the single dashboard-route metric, the
 * measured ready-window definition, the reused advisory ratio limit, and one-summary evidence.
 *
 * The dashboard contract in reporting/perf-dashboard.ts (metric identity, route, descriptor,
 * advisory constants and fail-closed shape) must stay deterministic, so this spec fixes it on
 * fabricated in-memory sample literals — nothing is measured, no wall clock is read, no browser is
 * launched, no dashboard need be running, and no evidence file or store is required.
 */

import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import { buildPerfEvidence, PerfError } from '../../reporting/performance.ts';
import {
  REAL_DATA_RATIO_LIMIT,
  datasetsMatch,
  decideBaselineMode,
  fingerprintDataset,
} from '../../reporting/perf-real-data.ts';
import {
  DASHBOARD_METRIC_IDS,
  DASHBOARD_READS,
  DASHBOARD_ROUTE,
  buildDashboardMetricInputs,
  dashboardRouteMetricDescription,
} from '../../reporting/perf-dashboard.ts';

test.describe('PERF-004 dashboard-route perf contract', () => {
  test('route and reads: the measured route is / and the read count is pinned to 5 after one warm-up', { tag: ['@PERF-004'] }, () => {
    expect(DASHBOARD_ROUTE).toBe('/');
    expect(DASHBOARD_READS).toBe(5);
    expect(REAL_DATA_RATIO_LIMIT).toBe(2);
  });

  test('metric set: exactly the single dashboard-route operation with a truthful advisory descriptor', { tag: ['@PERF-004'] }, () => {
    expect(DASHBOARD_METRIC_IDS).toEqual(['dashboard-route']);
    const description = dashboardRouteMetricDescription();
    expect(description.length).toBeGreaterThan(0);
    expect(description).toContain('advisory only');
    expect(description).toContain('/api/state');
    expect(description).toContain('quality-intelligence');
    expect(description).toContain('AFTER');
  });

  test('inputs: sizes [1], every sample preserved, the real-data advisory ratio limit, and a fail-closed missing list', { tag: ['@PERF-004'] }, () => {
    const samples = [12.5, 11.25, 13.0];
    const inputs = buildDashboardMetricInputs(samples);
    expect(inputs.length).toBe(1);
    const metric = inputs[0];
    expect(metric?.metricId).toBe('dashboard-route');
    expect(metric?.sizes).toEqual([1]);
    expect(metric?.ratioLimit).toBe(REAL_DATA_RATIO_LIMIT);
    expect(metric?.samplesMs[0]).toEqual(samples);
    expect(metric?.description.length).toBeGreaterThan(0);
    expect(() => buildDashboardMetricInputs(undefined as unknown as readonly number[])).toThrow(PerfError);
  });

  test('evidence wiring: schema v1, tool perf-measure, dataset recorded verbatim, one summary and verdict at size 1', { tag: ['@PERF-004'] }, () => {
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
      metrics: buildDashboardMetricInputs([11.5, 12.0, 10.75]),
    });
    expect(evidence.schemaVersion).toBe(1);
    expect(evidence.tool).toBe('perf-measure');
    expect(evidence.environment.dataset).toBe(dataset);
    expect(evidence.metrics.length).toBe(1);
    const metric = evidence.metrics[0];
    expect(metric?.metricId).toBe('dashboard-route');
    expect(metric?.sizes).toEqual([1]);
    expect(metric?.results.length).toBe(1);
    expect(metric?.results[0]?.medianMs).toBe(11.5);
    expect(metric?.verdicts.length).toBe(1);
    expect(metric?.verdicts[0]?.kind).toBe('no-baseline');
    expect(metric?.verdicts[0]?.ratio).toBeNull();
    expect(metric?.flagged).toBe(false);
  });

  test('C2 wiring: the dashboard CLI path stays dataset-fingerprint-gated and never manufactures a verdict', { tag: ['@PERF-004'] }, () => {
    const fingerprint = fingerprintDataset({ historyEntries: 10, runManifestTests: 3, metricsRecords: 2, alertRules: 1 });
    expect(datasetsMatch(fingerprint, fingerprint)).toBe(true);
    expect(datasetsMatch(fingerprint, fingerprintDataset({ historyEntries: 99, runManifestTests: 3, metricsRecords: 2, alertRules: 1 }))).toBe(false);
    expect(decideBaselineMode(fingerprint, fingerprint)).toBe('compare');
    expect(decideBaselineMode(fingerprint, null)).toBe('dataset-differs');
    expect(decideBaselineMode(fingerprint, 'real:other')).toBe('dataset-differs');
  });

  test('catalog binding: PERF-004 is present in the catalog as automated and bound to this spec', { tag: ['@PERF-004'] }, () => {
    const entry = TEST_CATALOG.find((c) => c.id === 'PERF-004');
    expect(entry).toBeDefined();
    expect(entry?.status).toBe('automated');
    expect(entry?.specPath).toBe('tests/smoke/PERF-004.spec.ts');
    expect(entry?.category).toBe('performance');
  });
});