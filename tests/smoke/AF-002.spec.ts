/**
 * AF-002 — the failure clustering store derives a deterministic cross-run
 * recurrence report with NEW / RECURRING / RECOVERED classification.
 *
 * The failure clustering store (reporting/failures.ts) records immutable per-run
 * clusters. The recurrence engine (reporting/failure-recurrence.ts) turns those
 * records into a deterministic, derived report: every distinct cluster is
 * classified against the latest recorded run, recurrence is counted in distinct
 * observed runs (never per-run occurrences), ordering is deterministic, and the
 * report fails closed on corrupt or structurally invalid records. Nothing here
 * writes to the repository store — each test owns an isolated store in its own
 * temp directory (INFRA-011 pattern), and the source record files are asserted
 * byte-for-byte unchanged after report derivation. Pure logic — no browser.
 */

import { test, expect } from '../../fixtures/test.ts';
import { readFileSync } from 'node:fs';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import {
  FAILURES_STORE_SCHEMA_VERSION,
  FailuresStore,
  generateClusterId,
  type FailureCluster,
  type FailureRunRecord,
} from '../../reporting/failures.ts';
import {
  RECURRENCE_SCHEMA_VERSION,
  RECURRENCE_MAX_ROWS,
  RecurrenceStoreError,
  buildFailureRecurrence,
  renderRecurrenceReportText,
} from '../../reporting/failure-recurrence.ts';

function tempStore(): { dir: string; store: FailuresStore; dispose: () => void } {
  const dir = join(tmpdir(), `cohabit-failures-${Math.random().toString(36).slice(2)}`);
  const store = new FailuresStore(dir);
  return {
    dir,
    store,
    dispose: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function syntheticCluster(runId: string, catalogId: string | null, failureClass: string | null, signature: string): FailureCluster {
  const clusterId = generateClusterId(catalogId, failureClass, signature);
  return {
    clusterId,
    signature,
    catalogId,
    failureClass,
    affectedTests: [`${catalogId ?? 'untitled'}`],
    affectedProjects: ['chromium-desktop'],
    affectedBrowsers: ['chromium'],
    runId,
    occurrenceCount: 1,
    evidence: {
      sampleFailureSummary: signature || null,
      sampleTitles: [`Test ${catalogId}`],
      sharedPatterns: signature ? [signature] : [],
    },
    similarity: {
      method: 'normalized-signature',
      strength: 'exact',
      basis: 'These failures share the same normalized failure signature.',
    },
  };
}

function syntheticRecord(runId: string, generatedAt: string, clusters: FailureCluster[]): FailureRunRecord {
  return {
    schemaVersion: FAILURES_STORE_SCHEMA_VERSION,
    runId,
    generatedAt,
    clusters,
  };
}

function clusterFor(catalogId: string, signature: string, occurrenceCount = 1): (runId: string) => FailureCluster {
  return (runId: string) => {
    const cluster = syntheticCluster(runId, catalogId, 'assertion', signature);
    return { ...cluster, occurrenceCount };
  };
}

test.describe('AF-002 failure recurrence contract', () => {
  test('schema pin: recurrence schema version and row cap are fixed constants', { tag: ['@AF-002'] }, () => {
    expect(RECURRENCE_SCHEMA_VERSION).toBe(1);
    expect(RECURRENCE_MAX_ROWS).toBe(20);
  });

  test('NEW: a cluster first observed in the latest single run is classified NEW', { tag: ['@AF-002'] }, () => {
    const cluster = clusterFor('HEALTH-001', 'expected 200 to be 500')('run-001');
    const report = buildFailureRecurrence(
      [syntheticRecord('run-001', '2026-09-23T10:00:00.000Z', [cluster])],
      { generatedAt: '2026-09-23T12:00:00.000Z' },
    );

    expect(report.schemaVersion).toBe(RECURRENCE_SCHEMA_VERSION);
    expect(report.latestRunId).toBe('run-001');
    expect(report.runCount).toBe(1);
    expect(report.clusterCount).toBe(1);
    expect(report.entries.length).toBe(1);
    expect(report.entries[0]).toMatchObject({
      clusterId: cluster.clusterId,
      classification: 'NEW',
      recurrenceCount: 1,
    });
  });

  test('RECURRING: a cluster observed in two runs including the latest is classified RECURRING', { tag: ['@AF-002'] }, () => {
    const make = clusterFor('HEALTH-001', 'expected 200 to be 500');
    const report = buildFailureRecurrence(
      [
        syntheticRecord('run-001', '2026-09-22T10:00:00.000Z', [make('run-001')]),
        syntheticRecord('run-002', '2026-09-23T10:00:00.000Z', [make('run-002')]),
      ],
      { generatedAt: '2026-09-23T12:00:00.000Z' },
    );

    expect(report.latestRunId).toBe('run-002');
    expect(report.clusterCount).toBe(1);
    expect(report.entries[0]).toMatchObject({
      classification: 'RECURRING',
      recurrenceCount: 2,
      observedRunIds: ['run-001', 'run-002'],
      firstSeen: '2026-09-22T10:00:00.000Z',
      lastSeen: '2026-09-23T10:00:00.000Z',
    });
  });

  test('RECOVERED: a cluster previously observed but absent from the latest run is classified RECOVERED', { tag: ['@AF-002'] }, () => {
    const make = clusterFor('HEALTH-001', 'expected 200 to be 500');
    const report = buildFailureRecurrence(
      [
        syntheticRecord('run-001', '2026-09-22T10:00:00.000Z', [make('run-001')]),
        syntheticRecord('run-002', '2026-09-23T10:00:00.000Z', []),
      ],
      { generatedAt: '2026-09-23T12:00:00.000Z' },
    );

    expect(report.latestRunId).toBe('run-002');
    expect(report.clusterCount).toBe(1);
    expect(report.entries[0]).toMatchObject({
      classification: 'RECOVERED',
      recurrenceCount: 1,
    });
  });

  test('recurrence counts distinct observed runs, never the per-run occurrence count', { tag: ['@AF-002'] }, () => {
    const make = clusterFor('HEALTH-001', 'expected 200 to be 500', 3);
    const report = buildFailureRecurrence(
      [
        syntheticRecord('run-001', '2026-09-22T10:00:00.000Z', [make('run-001')]),
        syntheticRecord('run-002', '2026-09-23T10:00:00.000Z', [make('run-002')]),
      ],
      { generatedAt: '2026-09-23T12:00:00.000Z' },
    );
    const entry = report.entries[0];

    expect(entry?.recurrenceCount).toBe(2);
    expect(entry?.occurrenceTotal).toBe(6);
    expect(entry?.classification).toBe('RECURRING');
  });

  test('empty store: an unseeded store produces a valid, empty report', { tag: ['@AF-002'] }, () => {
    const report = buildFailureRecurrence([], { generatedAt: '2026-09-23T12:00:00.000Z' });

    expect(report.schemaVersion).toBe(RECURRENCE_SCHEMA_VERSION);
    expect(report.latestRunId).toBeNull();
    expect(report.runCount).toBe(0);
    expect(report.clusterCount).toBe(0);
    expect(report.entries).toEqual([]);
    expect(renderRecurrenceReportText(report)).toContain('No failure clusters recorded');
  });

  test('deterministic ordering: NEW, then RECURRING, then RECOVERED', { tag: ['@AF-002'] }, () => {
    const newCluster = clusterFor('HEALTH-001', 'expected 200 to be 500');
    const recurringCluster = clusterFor('HEALTH-002', 'timeout waiting for selector');
    const recoveredCluster = clusterFor('HEALTH-003', 'element is not visible');

    // run-003 is the latest run and sees only the NEW cluster.
    const records = [
      syntheticRecord('run-001', '2026-09-20T10:00:00.000Z', [recurringCluster('run-001'), recoveredCluster('run-001')]),
      syntheticRecord('run-002', '2026-09-21T10:00:00.000Z', [recurringCluster('run-002')]),
      syntheticRecord('run-003', '2026-09-22T10:00:00.000Z', [newCluster('run-003'), recurringCluster('run-003')]),
    ];
    const report1 = buildFailureRecurrence(records, { generatedAt: '2026-09-23T12:00:00.000Z' });
    const report2 = buildFailureRecurrence(records, { generatedAt: '2026-09-23T12:00:00.000Z' });

    expect(report1.entries.map((e) => e.classification)).toEqual(['NEW', 'RECURRING', 'RECOVERED']);
    expect(report1).toEqual(report2);
  });

  test('fail closed: a corrupt or structurally invalid record throws rather than misreporting', { tag: ['@AF-002'] }, () => {
    const validCluster = syntheticCluster('run-001', 'HEALTH-001', 'assertion', 'expected 200 to be 500');
    const badSchemaRecord = { ...syntheticRecord('run-001', '2026-09-23T10:00:00.000Z', [validCluster]), schemaVersion: 99 } as unknown as FailureRunRecord;
    const mistimedRun: FailureRunRecord = { schemaVersion: FAILURES_STORE_SCHEMA_VERSION, runId: 'run-001', generatedAt: '', clusters: [] };
    const mismatchedRunId: FailureRunRecord = {
      schemaVersion: FAILURES_STORE_SCHEMA_VERSION,
      runId: 'run-001',
      generatedAt: '2026-09-23T10:00:00.000Z',
      clusters: [{ ...validCluster, runId: 'other-run' }],
    };
    const duplicateCluster: FailureRunRecord = {
      schemaVersion: FAILURES_STORE_SCHEMA_VERSION,
      runId: 'run-001',
      generatedAt: '2026-09-23T10:00:00.000Z',
      clusters: [validCluster, { ...validCluster }],
    };

    expect(() => buildFailureRecurrence([badSchemaRecord])).toThrow(RecurrenceStoreError);
    expect(() => buildFailureRecurrence([mistimedRun])).toThrow(RecurrenceStoreError);
    expect(() => buildFailureRecurrence([mismatchedRunId])).toThrow(RecurrenceStoreError);
    expect(() => buildFailureRecurrence([duplicateCluster])).toThrow(RecurrenceStoreError);
  });

  test('immutable: deriving the report never rewrites the source record files', { tag: ['@AF-002'] }, () => {
    const { store, dir, dispose } = tempStore();
    try {
      const make1 = clusterFor('HEALTH-001', 'expected 200 to be 500');
      const make2 = clusterFor('HEALTH-002', 'timeout waiting for selector');
      store.recordRun([make1('run-001')], 'run-001', '2026-09-22T10:00:00.000Z');
      store.recordRun([make2('run-002')], 'run-002', '2026-09-23T10:00:00.000Z');

      const recordPath1 = join(dir, 'records', 'run-001.json');
      const recordPath2 = join(dir, 'records', 'run-002.json');
      const indexPath = join(dir, 'cluster-index.json');
      const before1 = readFileSync(recordPath1, 'utf8');
      const before2 = readFileSync(recordPath2, 'utf8');
      const indexBefore = readFileSync(indexPath, 'utf8');

      const report = buildFailureRecurrence(store.loadAllRecords());

      expect(report.entries.length).toBe(2);
      expect(readFileSync(recordPath1, 'utf8')).toBe(before1);
      expect(readFileSync(recordPath2, 'utf8')).toBe(before2);
      expect(readFileSync(indexPath, 'utf8')).toBe(indexBefore);
    } finally {
      dispose();
    }
  });

  test('catalog binding: AF-002 is present in the catalog and bound to its spec', { tag: ['@AF-002'] }, () => {
    const entry = TEST_CATALOG.find((c) => c.id === 'AF-002');
    expect(entry).toBeDefined();
    expect(entry?.status).toBe('automated');
    expect(entry?.specPath).toBe('tests/smoke/AF-002.spec.ts');
    expect(entry?.riskClass).toBe('read-only');
  });
});