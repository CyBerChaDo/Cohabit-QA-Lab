/**
 * METRICS-001 — the metrics store is schema-pinned, append-only, and index-consistent.
 *
 * The metrics store turns verified runs into durable, traceable telemetry. This spec
 * pins the engine-side contract: schema version 1, append-only recording keyed by the
 * run id, duplicate run ids refused, and index/record consistency enforced. Each test
 * owns an isolated store in its own temp directory, so nothing here touches the
 * repository's metrics store. Pure logic — no browser fixtures needed.
 */

import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import { MetricsStore, MetricsStoreError, buildMetricsRecord, METRICS_STORE_SCHEMA_VERSION } from '../../reporting/metrics.ts';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function tempStore(): { dir: string; store: MetricsStore; dispose: () => void } {
  const dir = join(tmpdir(), `cohabit-metrics-${Math.random().toString(36).slice(2)}`);
  const store = new MetricsStore(dir);
  return {
    dir,
    store,
    dispose: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function syntheticRecord(runId: string): ReturnType<typeof buildMetricsRecord> {
  return buildMetricsRecord(
    {
      run: { runId, startedAt: '2026-09-19T18:39:23.923Z', durationMs: 64803, expectedTests: 99, status: 'passed' },
      gitCommit: '91292afc370382a351070e85655494d0ad904452',
      target: { environment: 'local', baseUrlHost: '127.0.0.1:4173' },
      totals: { total: 98, passed: 98, failed: 0, timedOut: 0, skipped: 0, interrupted: 0, flaky: 0, expectedTests: 99 },
      setup: { total: 1, passed: 1, failed: 0 },
      catalogSnapshot: { catalogTotal: 39, automatedTotal: 30, nonRetiredTotal: 39, nonAutomated: 9 },
      risk: { readOnly: 30, mutating: 0, destructive: 0 },
      policyViolations: [],
    },
    { generatedAt: '2026-09-19T18:40:28.763Z', results: [{ browser: 'chromium', verdict: 'runs', attempts: [{ label: 'default', launchMs: 838, pageRenderMs: 115, rendered: true, ok: true }] }] },
  );
}

test.describe('METRICS-001 metrics store contract', () => {
  test('schema pin: the store index carries schemaVersion 1', { tag: ['@METRICS-001'] }, () => {
    const { store, dispose } = tempStore();
    try {
      const index = store.loadIndex();
      expect(index.schemaVersion).toBe(METRICS_STORE_SCHEMA_VERSION);
    } finally { dispose(); }
  });

  test('append-only: recording a run appends an immutable record keyed by the run id', { tag: ['@METRICS-001'] }, () => {
    const { store, dispose } = tempStore();
    try {
      const record = syntheticRecord('run-001');
      store.record(record);
      const loaded = store.getRecord('run-001');
      expect(loaded?.runId).toBe('run-001');
      expect(loaded?.suite.passed).toBe(98);
      const index = store.loadIndex();
      expect(index.recordCount).toBe(1);
      expect(index.records).toContain('run-001.json');
    } finally { dispose(); }
  });

  test('immutability: a duplicate run id is refused rather than overwritten', { tag: ['@METRICS-001'] }, () => {
    const { store, dispose } = tempStore();
    try {
      store.record(syntheticRecord('run-001'));
      expect(() => store.record(syntheticRecord('run-001'))).toThrow(MetricsStoreError);
    } finally { dispose(); }
  });

  test('index/record consistency: the index references only existing records', { tag: ['@METRICS-001'] }, () => {
    const { store, dispose } = tempStore();
    try {
      store.record(syntheticRecord('run-001'));
      store.record(syntheticRecord('run-002'));
      const failures = store.validateStore();
      expect(failures).toEqual([]);
    } finally { dispose(); }
  });

  test('catalog binding: METRICS-001 is present in the catalog and bound to its spec', { tag: ['@METRICS-001'] }, () => {
    const entry = TEST_CATALOG.find((c) => c.id === 'METRICS-001');
    expect(entry).toBeDefined();
    expect(entry?.status).toBe('automated');
    expect(entry?.specPath).toBe('tests/smoke/METRICS-001.spec.ts');
  });
});
