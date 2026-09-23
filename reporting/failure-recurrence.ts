/**
 * Failure recurrence — the pure, derived half of cross-run failure intelligence.
 *
 * The failure clustering store (reporting/failures.ts) records one immutable
 * per-run observation file per run. This module derives a deterministic
 * recurrence report from those existing records: every distinct failure cluster
 * is classified NEW, RECURRING or RECOVERED against the latest recorded run.
 *
 * AF-002 pins the contract: schema version 1, a 20-row cap, classification
 * based on the latest run's own cluster id set, recurrence counts measured in
 * distinct observed runs (never the per-run occurrence count), deterministic
 * ordering, and fail-closed behaviour on corrupt or structurally invalid
 * records. It is a derived report only: it writes nothing, opens no network,
 * and never mutates the immutable run records or the cluster index (ADR-0032).
 *
 * "Occurrence" semantics follow ADR-0011's defect-export precedent: a cluster
 * that appears in a run is observed once for that run, regardless of how many
 * individual failures the cluster aggregated in it. Classification describes
 * evidence similarity (ADR-0025) — never root cause or causal relationship.
 *
 * The history-write isolation rule (verify-catalog #13) does not scan this
 * module — it lives in `reporting/`, never touches `recordRunToHistory`,
 * `defaultHistoryStore`, or `HISTORY_STORE_DIR`, and makes no writes at all.
 */

import {
  FAILURES_STORE_SCHEMA_VERSION,
  type FailureCluster,
  type FailureRunRecord,
} from './failures.ts';

export const RECURRENCE_SCHEMA_VERSION = 1 as const;
export const RECURRENCE_MAX_ROWS = 20;

export type RecurrenceClassification = 'NEW' | 'RECURRING' | 'RECOVERED';

export interface RecurrenceEntry {
  clusterId: string;
  catalogId: string | null;
  failureClass: string | null;
  signature: string;
  /** ISO timestamp of the earliest run record the cluster was observed in, or null. */
  firstSeen: string | null;
  /** ISO timestamp of the latest run record the cluster was observed in, or null. */
  lastSeen: string | null;
  /** Number of distinct observed runs for this cluster (never per-run occurrences). */
  recurrenceCount: number;
  /** Sum of per-run occurrenceCount values across all observed runs. */
  occurrenceTotal: number;
  /** Run ids the cluster was observed in, ascending. */
  observedRunIds: string[];
  classification: RecurrenceClassification;
}

export interface FailureRecurrence {
  schemaVersion: typeof RECURRENCE_SCHEMA_VERSION;
  generatedAt: string;
  /** Run id of the newest record in the store, or null when the store is empty. */
  latestRunId: string | null;
  /** Number of run records analysed. */
  runCount: number;
  /** Total distinct clusters observed across all records. */
  clusterCount: number;
  maxEntries: typeof RECURRENCE_MAX_ROWS;
  entries: RecurrenceEntry[];
}

export class RecurrenceStoreError extends Error {
  override readonly name = 'RecurrenceStoreError';
}

const CLASSIFICATION_ORDER: Record<RecurrenceClassification, number> = {
  NEW: 0,
  RECURRING: 1,
  RECOVERED: 2,
};

function parsedTime(iso: string | null): number {
  if (iso === null) return 0;
  const time = Date.parse(iso);
  return Number.isNaN(time) ? 0 : time;
}

/**
 * Validate a single cluster inside a record. Throws on any structurally invalid
 * field so a corrupt record cannot silently produce a misleading report.
 */
function assertValidCluster(runId: string, cluster: FailureCluster): void {
  if (!cluster || typeof cluster !== 'object') {
    throw new RecurrenceStoreError(`Failure in run ${runId} is missing its cluster object`);
  }
  if (typeof cluster.clusterId !== 'string' || cluster.clusterId === '') {
    throw new RecurrenceStoreError(`Failure in run ${runId} has an empty clusterId`);
  }
  if (cluster.runId !== runId) {
    throw new RecurrenceStoreError(
      `Failure in run ${runId} has cluster ${cluster.clusterId} attributed to run ${cluster.runId}`,
    );
  }
  if (!Number.isInteger(cluster.occurrenceCount) || cluster.occurrenceCount < 1) {
    throw new RecurrenceStoreError(
      `Cluster ${cluster.clusterId} in run ${runId} has an invalid occurrenceCount`,
    );
  }
}

/**
 * Derive the deterministic cross-run failure recurrence report from the
 * immutable per-run cluster records.
 *
 * Fail-closed on corrupt or structurally invalid input: throws
 * RecurrenceStoreError. An empty record set is valid and yields an empty
 * report (unseeded store), matching how the clustering store treats a missing
 * cluster-index.json as valid-but-unseeded.
 *
 * Classification:
 * - NEW       — observed in the latest run, recurrenceCount === 1
 * - RECURRING — observed in the latest run, recurrenceCount >= 2
 * - RECOVERED — previously observed, absent from the latest run
 *
 * Ordering: NEW → RECURRING → RECOVERED, then recurrenceCount desc, then
 * lastSeen desc (ISO parse), then clusterId asc. Entries are capped at
 * RECURRENCE_MAX_ROWS.
 */
export function buildFailureRecurrence(
  records: readonly FailureRunRecord[],
  options?: { generatedAt?: string },
): FailureRecurrence {
  const sorted = [...records].sort((a, b) => (a.runId < b.runId ? -1 : a.runId > b.runId ? 1 : 0));

  const latestRunId = sorted.length > 0 ? (sorted[sorted.length - 1]?.runId ?? null) : null;

  interface Accumulator {
    catalogId: string | null;
    failureClass: string | null;
    signature: string;
    observedRunIds: string[];
    occurrenceTotal: number;
    firstSeen: string | null;
    lastSeen: string | null;
  }
  const byCluster = new Map<string, Accumulator>();

  for (const record of sorted) {
    if (!record || typeof record !== 'object') {
      throw new RecurrenceStoreError('Failure run record is not an object');
    }
    if (record.schemaVersion !== FAILURES_STORE_SCHEMA_VERSION) {
      throw new RecurrenceStoreError(
        `Failure run record ${record.runId ?? '(unknown run id)'} has schemaVersion ${String(record.schemaVersion)}, expected ${String(FAILURES_STORE_SCHEMA_VERSION)}`,
      );
    }
    if (typeof record.runId !== 'string' || record.runId === '') {
      throw new RecurrenceStoreError('Failure run record has an invalid run id');
    }
    if (typeof record.generatedAt !== 'string' || record.generatedAt === '') {
      throw new RecurrenceStoreError(`Failure run record ${record.runId} has an invalid generatedAt`);
    }
    if (!Array.isArray(record.clusters)) {
      throw new RecurrenceStoreError(`Failure run record ${record.runId} is missing its clusters array`);
    }

    for (const cluster of record.clusters) {
      assertValidCluster(record.runId, cluster);
      const existing = byCluster.get(cluster.clusterId);
      if (existing !== undefined) {
        if (existing.observedRunIds.includes(record.runId)) {
          throw new RecurrenceStoreError(
            `Failure run record ${record.runId} has duplicate clusterId ${cluster.clusterId}`,
          );
        }
        if (existing.catalogId !== cluster.catalogId || existing.failureClass !== cluster.failureClass || existing.signature !== cluster.signature) {
          throw new RecurrenceStoreError(
            `Cluster ${cluster.clusterId} has inconsistent attributes across run records`,
          );
        }
        existing.observedRunIds.push(record.runId);
        existing.occurrenceTotal += cluster.occurrenceCount;
        const seenTime = parsedTime(record.generatedAt);
        if (existing.firstSeen === null || seenTime < parsedTime(existing.firstSeen)) {
          existing.firstSeen = record.generatedAt;
        }
        if (existing.lastSeen === null || seenTime > parsedTime(existing.lastSeen)) {
          existing.lastSeen = record.generatedAt;
        }
        continue;
      }
      byCluster.set(cluster.clusterId, {
        catalogId: cluster.catalogId,
        failureClass: cluster.failureClass,
        signature: cluster.signature,
        observedRunIds: [record.runId],
        occurrenceTotal: cluster.occurrenceCount,
        firstSeen: record.generatedAt,
        lastSeen: record.generatedAt,
      });
    }
  }

  const entries: RecurrenceEntry[] = [];
  for (const [clusterId, acc] of byCluster) {
    const observedInLatest = latestRunId !== null && acc.observedRunIds.includes(latestRunId);
    const classification: RecurrenceClassification = observedInLatest
      ? acc.observedRunIds.length === 1
        ? 'NEW'
        : 'RECURRING'
      : 'RECOVERED';
    entries.push({
      clusterId,
      catalogId: acc.catalogId,
      failureClass: acc.failureClass,
      signature: acc.signature,
      firstSeen: acc.firstSeen,
      lastSeen: acc.lastSeen,
      recurrenceCount: acc.observedRunIds.length,
      occurrenceTotal: acc.occurrenceTotal,
      observedRunIds: acc.observedRunIds,
      classification,
    });
  }

  entries.sort((a, b) => {
    const byClass = CLASSIFICATION_ORDER[a.classification] - CLASSIFICATION_ORDER[b.classification];
    if (byClass !== 0) return byClass;
    const byRuns = b.recurrenceCount - a.recurrenceCount;
    if (byRuns !== 0) return byRuns;
    const byLast = parsedTime(b.lastSeen) - parsedTime(a.lastSeen);
    if (byLast !== 0) return byLast;
    return a.clusterId < b.clusterId ? -1 : a.clusterId > b.clusterId ? 1 : 0;
  });

  return {
    schemaVersion: RECURRENCE_SCHEMA_VERSION,
    generatedAt: options?.generatedAt ?? new Date().toISOString(),
    latestRunId,
    runCount: sorted.length,
    clusterCount: byCluster.size,
    maxEntries: RECURRENCE_MAX_ROWS,
    entries: entries.slice(0, RECURRENCE_MAX_ROWS),
  };
}

/**
 * Render the recurrence report as deterministic plain text. Stable for identical
 * reports; used by the read-only CLI and nothing else stores it.
 */
export function renderRecurrenceReportText(report: FailureRecurrence): string {
  const lines: string[] = [];
  lines.push('Failure recurrence report');
  lines.push(`Schema version: ${report.schemaVersion}`);
  lines.push(`Generated: ${report.generatedAt}`);
  lines.push(`Runs analysed: ${report.runCount}`);
  lines.push(`Latest run: ${report.latestRunId ?? '(none)'}`);
  lines.push(`Distinct clusters: ${report.clusterCount}`);
  lines.push(`Max rows: ${report.maxEntries}`);
  lines.push('');
  lines.push(
    'Classification: NEW = first observed in the latest run; RECURRING = observed in 2+ runs including the latest; RECOVERED = previously observed, absent from the latest run.',
  );
  lines.push('');
  if (report.entries.length === 0) {
    lines.push('No failure clusters recorded in the failures store.');
  } else {
    for (const entry of report.entries) {
      lines.push(
        `${entry.clusterId}  ${entry.classification}  runs=${entry.recurrenceCount}  occurrences=${entry.occurrenceTotal}  first=${entry.firstSeen ?? '-'}  last=${entry.lastSeen ?? '-'}  catalog=${entry.catalogId ?? '-'}  class=${entry.failureClass ?? '-'}`,
      );
      lines.push(`  signature: ${entry.signature || '-'}`);
    }
  }
  return lines.join('\n');
}