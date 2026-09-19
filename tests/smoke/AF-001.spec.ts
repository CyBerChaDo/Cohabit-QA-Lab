/**
 * AF-001 — the failure clustering store records each run as immutable
 * per-run observations with exact-signature clustering.
 *
 * The failure clustering store turns failed test executions into deterministic,
 * explainable clusters grouped by normalized failure signature. This spec
 * pins the engine-side contract: schema version 1, exact-signature clustering
 * based on (catalogId, failureClass, normalizedSignature), append-only
 * recording keyed by the run id, duplicate run ids refused, and
 * index/record consistency enforced. Each test owns an isolated store in
 * its own temp directory, so nothing here touches the repository cluster
 * store. Pure logic — no browser fixtures needed.
 */

import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import { FailuresStore, FailuresStoreError, normalizeFailureSignature, generateClusterId, FAILURES_STORE_SCHEMA_VERSION, type FailureCluster } from '../../reporting/failures.ts';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

test.describe('AF-001 failure clustering contract', () => {
  test('schema pin: the cluster store index carries schemaVersion 1', { tag: ['@AF-001'] }, () => {
    const { store, dispose } = tempStore();
    try {
      const index = store.loadIndex();
      expect(index.schemaVersion).toBe(FAILURES_STORE_SCHEMA_VERSION);
    } finally { dispose(); }
  });

  test('deterministic clustering: same input produces same cluster IDs and signatures', { tag: ['@AF-001'] }, () => {
    const sig1 = normalizeFailureSignature('expected 2 to be 3');
    const sig2 = normalizeFailureSignature('expected 2 to be 3');
    const id1 = generateClusterId('INFRA-001', 'assertion', sig1);
    const id2 = generateClusterId('INFRA-001', 'assertion', sig2);
    expect(sig1).toBe(sig2);
    expect(id1).toBe(id2);
    expect(id1).toBe(`AF-${id1.slice(3)}`);
  });

  test('exact signature only: different normalizedSignatures produce different clusters', { tag: ['@AF-001'] }, () => {
    const sig1 = normalizeFailureSignature('expected 2 to be 3');
    const sig2 = normalizeFailureSignature('timeout waiting for element');
    const id1 = generateClusterId('INFRA-001', 'assertion', sig1);
    const id2 = generateClusterId('RESP-001', null, sig2);
    expect(id1).not.toBe(id2);
  });

  test('immutability: a duplicate run id is refused rather than overwritten', { tag: ['@AF-001'] }, () => {
    const { store, dispose } = tempStore();
    try {
      const clusters = [syntheticCluster('run-001', 'INFRA-001', 'assertion', normalizeFailureSignature('test'))];
      store.recordRun(clusters, 'run-001', '2026-09-19T20:31:00.000Z');
      expect(() => store.recordRun(clusters, 'run-001', '2026-09-19T20:32:00.000Z')).toThrow(FailuresStoreError);
    } finally { dispose(); }
  });

  test('index/record consistency: the index references only existing records', { tag: ['@AF-001'] }, () => {
    const { store, dispose } = tempStore();
    try {
      const clusters = [syntheticCluster('run-001', 'INFRA-001', 'assertion', normalizeFailureSignature('test'))];
      store.recordRun(clusters, 'run-001', '2026-09-19T20:31:00.000Z');
      const failures = store.validateStore();
      expect(failures).toEqual([]);
    } finally { dispose(); }
  });

  test('catalog binding: AF-001 is present in the catalog and bound to its spec', { tag: ['@AF-001'] }, () => {
    const entry = TEST_CATALOG.find((c) => c.id === 'AF-001');
    expect(entry).toBeDefined();
    expect(entry?.status).toBe('automated');
    expect(entry?.specPath).toBe('tests/smoke/AF-001.spec.ts');
  });
});
