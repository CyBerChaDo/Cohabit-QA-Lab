/**
 * INFRA-011 — the evidence history store is append-only, atomic and fail-closed.
 *
 * The run manifest is write-once, but accumulating it is what turns runs into trend data.
 * This spec pins the engine-side contract: recording is append-only and keyed by the
 * manifest's own stable run id; each artifact is written atomically; a missing index is an
 * empty store, but a corrupted index or a corrupted referenced manifest is raised rather than
 * hidden; and a write that fails never corrupts the history that exists. Each test owns an
 * isolated store instance in its own temp directory, so nothing here touches the repository's
 * artifacts/history. Integrity repair (scripts/history-repair.ts) is pinned here too: inspection
 * classifies valid/dangling/malformed precisely, a dry run mutates nothing, an apply removes only
 * dangling index references while keeping valid entries — including the fabricated-but-valid shape
 * this spec's own helpers produce — and recording stays loud (never run-fatal) while a store is
 * corrupt. Pure logic — no browser fixtures needed, like DATA-001.
 */

import { test, expect } from '../../fixtures/test.ts';
import { buildManifest, type ManifestRecord, type RunManifest } from '../../reporting/manifest.ts';
import { HistoryIntegrityError, HistoryStore } from '../../reporting/history.ts';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { qaConfig } from '../../configuration/env.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import { buildRunPlan, type RunPlan } from '../../configuration/plan.ts';

function buildRecord(catalogId: string): ManifestRecord {
  return {
    catalogId,
    kind: 'test',
    title: 'sample',
    file: 'tests/a.spec.ts',
    project: 'chromium-desktop',
    browser: 'chromium',
    tags: [`@${catalogId}`],
    outcome: 'passed',
    expectedStatus: 'passed',
    durationMs: 1,
    retry: 0,
    workerIndex: 0,
    failureSummary: null,
  };
}

function makeManifest(plan: RunPlan, startedAtIso: string, catalogId: string): RunManifest {
  return buildManifest({
    startedAtIso,
    durationMs: 100,
    expectedTests: 1,
    runStatus: 'passed',
    configProjects: ['chromium-desktop'],
    records: [buildRecord(catalogId)],
    plan,
    artifactPolicy: qaConfig.artifactPolicy,
  });
}

/** A unique, isolated store per test, cleaned up afterwards. */
function tempHistory(): { dir: string; store: HistoryStore; dispose: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'cohabit-history-'));
  const store = new HistoryStore(dir);
  let disposed = false;
  return {
    dir,
    store,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Craft the index so it also references a manifest file that does not exist (a dangling entry). */
function appendDanglingEntry(dir: string, runId: string): void {
  const indexPath = join(dir, 'index.json');
  const index: unknown[] = JSON.parse(readFileSync(indexPath, 'utf8'));
  index.push({ runId, startedAt: '2026-09-15T00:00:02.000Z', manifest: { schemaVersion: 2 } });
  writeFileSync(indexPath, `${JSON.stringify(index, null, 2)}\n`, 'utf8');
}

test(
  'evidence history is append-only and keyed by the run id',
  { tag: ['@INFRA-011', '@smoke', '@read-only', '@reporting', '@phase15'] },
  () => {
    const plan = buildRunPlan(qaConfig, TEST_CATALOG);
    const { store, dispose } = tempHistory();
    try {
      const manifestA = makeManifest(plan, '2026-09-15T00:00:00.000Z', 'INFRA-001');
      const manifestB = makeManifest(plan, '2026-09-15T00:00:01.000Z', 'INFRA-002');

      store.recordManifest(manifestA);
      store.recordManifest(manifestB);

      const history = store.loadHistory();
      const ids = history.map((entry) => entry.runId);
      expect(ids).toContain(manifestA.run.runId);
      expect(ids).toContain(manifestB.run.runId);
      expect(ids.filter((id) => id === manifestA.run.runId)).toHaveLength(1);
      expect(ids.filter((id) => id === manifestB.run.runId)).toHaveLength(1);

      // Both runs are present in recording order: the store is append-only, never overwrites.
      expect(history).toHaveLength(2);
      expect(history[0]).toBeDefined();
      expect(history[1]).toBeDefined();
      expect(history[0]!.runId).toBe(manifestA.run.runId);
      expect(history[1]!.runId).toBe(manifestB.run.runId);
    } finally {
      dispose();
    }
  },
);

test(
  'duplicate run ID rejection — second record of same run ID is a no-op',
  { tag: ['@INFRA-011', '@smoke', '@reporting', '@p11'] },
  () => {
    const plan = buildRunPlan(qaConfig, TEST_CATALOG);
    const { store, dispose } = tempHistory();
    try {
      const manifest = makeManifest(plan, '2026-09-15T00:00:00.000Z', 'DEDUP-DUP');

      // Recording the same run id twice never overwrites and never grows the store.
      store.recordManifest(manifest);
      store.recordManifest(manifest);

      const history = store.loadHistory();
      expect(history).toHaveLength(1);
      expect(history[0]!.runId).toBe(manifest.run.runId);
      expect(store.appendOnlyVerified()).toBe(true);
    } finally {
      dispose();
    }
  },
);

test(
  'malformed index handling — corrupted index.json raises an integrity error naming the artifact',
  { tag: ['@INFRA-011', '@smoke', '@reporting', '@p11'] },
  () => {
    const { dir, store, dispose } = tempHistory();
    try {
      writeFileSync(join(dir, 'index.json'), 'this is not json@#$%', 'utf8');

      let caught: unknown = null;
      try {
        store.loadHistory();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(HistoryIntegrityError);
      expect(caught).toHaveProperty('artifact', join(dir, 'index.json'));

      expect(() => store.validate()).toThrow(HistoryIntegrityError);

      // Repair refuses on a corrupt index rather than guessing — nothing is removed, nothing fixed.
      const report = store.repairHistory(false);
      expect(report.refusedReason).not.toBeNull();
      expect(report.removed).toEqual([]);
    } finally {
      dispose();
    }
  },
);

test(
  'malformed manifest handling — a manifest the index references is validated, not hidden',
  { tag: ['@INFRA-011', '@smoke', '@reporting', '@p11'] },
  () => {
    const plan = buildRunPlan(qaConfig, TEST_CATALOG);
    const { dir, store, dispose } = tempHistory();
    try {
      const manifest = makeManifest(plan, '2026-09-15T00:00:00.000Z', 'MF-CORRUPT');
      store.recordManifest(manifest);

      // Corrupt the manifest artifact the index references.
      writeFileSync(join(dir, `${manifest.run.runId}.manifest.json`), '{bad json}', 'utf8');

      let caught: unknown = null;
      try {
        store.loadHistory();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(HistoryIntegrityError);
      expect(caught).toHaveProperty('artifact', join(dir, `${manifest.run.runId}.manifest.json`));
    } finally {
      dispose();
    }
  },
);

test(
  'interrupted write — leftover temp and orphan files are not history entries',
  { tag: ['@INFRA-011', '@smoke', '@reporting', '@p11'] },
  () => {
    const plan = buildRunPlan(qaConfig, TEST_CATALOG);
    const { dir, store, dispose } = tempHistory();
    try {
      const manifest = makeManifest(plan, '2026-09-15T00:00:00.000Z', 'PARTIAL-TEST');
      store.recordManifest(manifest);

      // Leftovers from an interrupted write: an abandoned temp file and an orphan manifest
      // that never made it into the index. Neither may surface as a history entry.
      writeFileSync(join(dir, '.index.json.tmp.leftover'), 'partial garbage', 'utf8');
      writeFileSync(join(dir, 'orphan.manifest.json'), `${JSON.stringify({ orphan: true })}\n`, 'utf8');

      const history = store.loadHistory();
      expect(history).toHaveLength(1);
      expect(history[0]!.runId).toBe(manifest.run.runId);
      expect(store.appendOnlyVerified()).toBe(true);
    } finally {
      dispose();
    }
  },
);

test(
  'append-only preservation after a failed write — a failed record never corrupts history',
  { tag: ['@INFRA-011', '@smoke', '@reporting', '@p11'] },
  () => {
    const plan = buildRunPlan(qaConfig, TEST_CATALOG);
    const { dir, store, dispose } = tempHistory();
    try {
      const manifestA = makeManifest(plan, '2026-09-15T00:00:00.000Z', 'FAILURE-TEST');
      const manifestB = makeManifest(plan, '2026-09-15T00:00:01.000Z', 'FAILURE-TEST-2');

      // Shadow the second run's manifest target with a directory: the same-directory rename
      // fails deterministically, even when tests run as root (which ignores permission bits).
      mkdirSync(join(dir, `${manifestB.run.runId}.manifest.json`), { recursive: true });

      store.recordManifest(manifestA);
      store.recordManifest(manifestB);

      const history = store.loadHistory();
      expect(history).toHaveLength(1);
      expect(history[0]!.runId).toBe(manifestA.run.runId);
      expect(store.appendOnlyVerified()).toBe(true);

      // The index is exactly the single real entry — the failed write touched nothing.
      expect(JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'))).toHaveLength(1);
    } finally {
      dispose();
    }
  },
);

test(
  'dangling reference — an index entry whose manifest is missing is detected and named precisely',
  { tag: ['@INFRA-011', '@smoke', '@read-only', '@reporting', '@phase15'] },
  () => {
    const plan = buildRunPlan(qaConfig, TEST_CATALOG);
    const { dir, store, dispose } = tempHistory();
    try {
      const manifest = makeManifest(plan, '2026-09-15T00:00:00.000Z', 'INFRA-001');
      store.recordManifest(manifest);
      appendDanglingEntry(dir, '20260915000000000-18557');

      // The store fails closed on the dangling reference, exactly as the operator observed.
      let caught: unknown = null;
      try {
        store.loadHistory();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(HistoryIntegrityError);
      expect(caught).toHaveProperty('artifact', join(dir, '20260915000000000-18557.manifest.json'));

      // The inspection classifies it precisely: the valid entry plus the dangling one.
      const report = store.inspectHistory();
      expect(report.valid).toEqual([manifest.run.runId]);
      expect(report.dangling).toEqual(['20260915000000000-18557']);
      expect(report.malformed).toEqual([]);
      expect(report.refusedReason).toBeNull();
    } finally {
      dispose();
    }
  },
);

test(
  'history repair dry run — reports the dangling reference but mutates nothing',
  { tag: ['@INFRA-011', '@smoke', '@read-only', '@reporting', '@phase15'] },
  () => {
    const plan = buildRunPlan(qaConfig, TEST_CATALOG);
    const { dir, store, dispose } = tempHistory();
    try {
      const manifestA = makeManifest(plan, '2026-09-15T00:00:00.000Z', 'INFRA-001');
      store.recordManifest(manifestA);
      appendDanglingEntry(dir, '20260915000000000-18557');

      const before = readFileSync(join(dir, 'index.json'), 'utf8');
      const report = store.repairHistory(false);

      expect(report.dangling).toEqual(['20260915000000000-18557']);
      expect(report.removed).toEqual([]);
      expect(report.refusedReason).toBeNull();

      // No mutation: the index is byte-for-byte identical and the store still fails closed.
      expect(readFileSync(join(dir, 'index.json'), 'utf8')).toBe(before);
      expect(() => store.loadHistory()).toThrow(HistoryIntegrityError);
    } finally {
      dispose();
    }
  },
);

test(
  'history repair apply — removes only the dangling entry, keeps valid entries, and is idempotent',
  { tag: ['@INFRA-011', '@smoke', '@read-only', '@reporting', '@phase15'] },
  () => {
    const plan = buildRunPlan(qaConfig, TEST_CATALOG);
    const { dir, store, dispose } = tempHistory();
    try {
      // Valid entries using the fabricated-but-valid shape this spec's own helpers produce
      // (file tests/a.spec.ts, tagged INFRA-001 and INFRA-002) — these must survive.
      const manifestA = makeManifest(plan, '2026-09-15T00:00:00.000Z', 'INFRA-001');
      const manifestB = makeManifest(plan, '2026-09-15T00:00:01.000Z', 'INFRA-002');
      store.recordManifest(manifestA);
      store.recordManifest(manifestB);
      appendDanglingEntry(dir, '20260915000000000-18557');
      appendDanglingEntry(dir, '20260915000001000-18557');
      const filesBefore = readdirSync(dir).sort();

      const report = store.repairHistory(true);

      expect(report.dangling).toEqual(['20260915000000000-18557', '20260915000001000-18557']);
      expect(report.removed).toEqual(['20260915000000000-18557', '20260915000001000-18557']);
      expect(report.refusedReason).toBeNull();

      // After repair the store loads, with exactly the valid runs retained in original order.
      const history = store.loadHistory();
      expect(history.map((entry) => entry.runId)).toEqual([manifestA.run.runId, manifestB.run.runId]);
      expect(store.appendOnlyVerified()).toBe(true);

      // Only the index was rewritten; every manifest file, including the fabricated-but-valid
      // ones, is still on disk and untouched.
      const filesAfter = readdirSync(dir).sort();
      expect(filesAfter).toEqual(filesBefore);

      // Repeated apply is idempotent: nothing left to remove, index unchanged.
      const afterApply = readFileSync(join(dir, 'index.json'), 'utf8');
      const second = store.repairHistory(true);
      expect(second.dangling).toEqual([]);
      expect(second.removed).toEqual([]);
      expect(second.refusedReason).toBeNull();
      expect(readFileSync(join(dir, 'index.json'), 'utf8')).toBe(afterApply);
    } finally {
      dispose();
    }
  },
);

test(
  'repair refuses instead of guessing when a referenced manifest is present but malformed',
  { tag: ['@INFRA-011', '@smoke', '@read-only', '@reporting', '@phase15'] },
  () => {
    const plan = buildRunPlan(qaConfig, TEST_CATALOG);
    const { dir, store, dispose } = tempHistory();
    try {
      const manifest = makeManifest(plan, '2026-09-15T00:00:00.000Z', 'MF-CORRUPT');
      store.recordManifest(manifest);
      writeFileSync(join(dir, `${manifest.run.runId}.manifest.json`), '{bad json}', 'utf8');

      const dry = store.repairHistory(false);
      expect(dry.malformed).toEqual([manifest.run.runId]);
      expect(dry.dangling).toEqual([]);
      expect(dry.refusedReason).not.toBeNull();

      // Apply refuses too: a malformed-but-present manifest is never auto-deleted, and no
      // partial guess is made that would leave the store half-fixed.
      const applied = store.repairHistory(true);
      expect(applied.refusedReason).not.toBeNull();
      expect(applied.removed).toEqual([]);
      expect(() => store.loadHistory()).toThrow(HistoryIntegrityError);
    } finally {
      dispose();
    }
  },
);

test(
  'history-recording failure is loud and never corrupts — a corrupt store refuses writes, and recording resumes after repair',
  { tag: ['@INFRA-011', '@smoke', '@read-only', '@reporting', '@phase15'] },
  () => {
    const plan = buildRunPlan(qaConfig, TEST_CATALOG);
    const { dir, store, dispose } = tempHistory();
    try {
      const manifestA = makeManifest(plan, '2026-09-15T00:00:00.000Z', 'INFRA-001');
      store.recordManifest(manifestA);
      appendDanglingEntry(dir, '20260915000000000-18557');

      // Recording into a corrupt store fails closed: this raise is exactly what the run-manifest
      // reporter catches and reports on stderr, already without ever failing the run.
      const manifestC = makeManifest(plan, '2026-09-15T00:00:02.000Z', 'INFRA-002');
      expect(() => store.recordManifest(manifestC)).toThrow(HistoryIntegrityError);
      expect(() => store.loadHistory()).toThrow(HistoryIntegrityError);

      // After the explicit operator repair, recording resumes and the new run is retained.
      const report = store.repairHistory(true);
      expect(report.removed).toEqual(['20260915000000000-18557']);
      store.recordManifest(manifestC);
      const history = store.loadHistory();
      expect(history.map((entry) => entry.runId)).toEqual([manifestA.run.runId, manifestC.run.runId]);
      expect(store.appendOnlyVerified()).toBe(true);
    } finally {
      dispose();
    }
  },
);