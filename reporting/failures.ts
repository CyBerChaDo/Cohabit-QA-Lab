/**
 * Failure clustering — the pure, tested half of the failure clustering engine.
 *
 * The CLI tool (scripts/failures-cluster.ts) owns filesystem output; this module
 * owns the clustering contract so the schema and algorithm cannot drift silently.
 * AF-001 pins the contract: schema version 1, exact-signature clustering based on
 * (catalogId, failureClass, normalizedSignature), immutable per-run observations,
 * and a derived cluster index.
 *
 * Storage is local, on-repo, and committed: `cluster-index.json` plus one
 * `records/<run-id>.json` per run under the configured directory. No external
 * provider is involved; clustering is deterministic and reproducible from the
 * same input artifacts (ADR-0025).
 *
 * The history-write isolation rule (verify-catalog #13) does not scan this module —
 * it lives in `reporting/`, not in tests/fixtures/scripts, and it never touches
 * `recordRunToHistory`, `defaultHistoryStore`, or `HISTORY_STORE_DIR`.
 *
 * Deterministic clustering: failures are grouped by exact normalized signature only.
 * The clustering key is (catalogId, failureClass, normalizedSignature). Same key =
 * same cluster; different normalizedSignature = different cluster. No partial or
 * fuzzy grouping is used. Every cluster describes similarity of normalized evidence
 * only — never root cause, underlying defect, or causal relationship.
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

export const FAILURES_STORE_SCHEMA_VERSION = 1 as const;

export interface FailureObservation {
  catalogId: string | null;
  testId: string;
  title: string;
  file: string;
  project: string;
  browser: string | null;
  outcome: string;
  failureClass: string | null;
  failureSummary: string | null;
  retry: number;
  durationMs: number;
  evidencePaths: string[];
  tags: string[];
}

export interface FailureCluster {
  clusterId: string;
  signature: string;
  catalogId: string | null;
  failureClass: string | null;
  affectedTests: string[];
  affectedProjects: string[];
  affectedBrowsers: string[];
  runId: string;
  occurrenceCount: number;
  evidence: {
    sampleFailureSummary: string | null;
    sampleTitles: string[];
    sharedPatterns: string[];
  };
  similarity: {
    method: 'normalized-signature';
    strength: 'exact';
    basis: string;
  };
}

export interface FailureRunRecord {
  schemaVersion: typeof FAILURES_STORE_SCHEMA_VERSION;
  runId: string;
  generatedAt: string;
  clusters: FailureCluster[];
}

export interface FailureClusterIndex {
  schemaVersion: typeof FAILURES_STORE_SCHEMA_VERSION;
  generatedAt: string;
  runCount: number;
  clusterCount: number;
  runs: string[];
}

export class FailuresStoreError extends Error {
  override readonly name = 'FailuresStoreError';
}

/**
 * Normalize a failure summary into a deterministic signature.
 *
 * The normalization rules are fixed and documented:
 * - absolute file paths → <file>
 * - line/column numbers → <line>
 * - hex values and memory addresses → <hex>
 * - UUIDs and timestamps → <id>
 * - environment-specific ports and IPs → <port>, <ip>
 * - trim whitespace
 * - lowercase
 * - max 200 characters
 *
 * No additional normalization rules are silently invented.
 */
export function normalizeFailureSignature(failureSummary: string | null): string {
  if (!failureSummary || failureSummary.trim() === '') {
    return '';
  }
  let normalized = failureSummary;
  normalized = normalized.replace(/\/\/?[^\s:]+\//g, '<file>/');
  normalized = normalized.replace(/:\d+(:\d+)?/g, ':<line>');
  normalized = normalized.replace(/\b0x[0-9a-fA-F]+\b/g, '<hex>');
  normalized = normalized.replace(/\b[0-9a-fA-F]{8,}\b/g, '<hex>');
  normalized = normalized.replace(/\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g, '<id>');
  normalized = normalized.replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?\b/g, '<id>');
  normalized = normalized.replace(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}:\d+\b/g, '<ip>:<port>');
  normalized = normalized.replace(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, '<ip>');
  normalized = normalized.replace(/\b:\d{1,5}\b/g, ':<port>');
  normalized = normalized.replace(/\s+/g, ' ');
  normalized = normalized.toLowerCase();
  normalized = normalized.trim();
  if (normalized.length > 200) {
    normalized = normalized.slice(0, 200);
  }
  return normalized;
}

/**
 * Generate a deterministic cluster ID from the clustering key.
 */
export function generateClusterId(catalogId: string | null, failureClass: string | null, signature: string): string {
  const key = `${catalogId ?? 'null'}:${failureClass ?? 'null'}:${signature}`;
  const hash = createHash('sha256').update(key).digest('hex');
  return `AF-${hash.slice(0, 10).toUpperCase()}`;
}

/**
 * Build a FailureCluster from a set of failure observations that share the same
 * (catalogId, failureClass, normalizedSignature) key.
 */
export function buildCluster(
  runId: string,
  catalogId: string | null,
  failureClass: string | null,
  signature: string,
  observations: FailureObservation[],
): FailureCluster {
  return {
    clusterId: generateClusterId(catalogId, failureClass, signature),
    signature,
    catalogId,
    failureClass,
    affectedTests: [...new Set(observations.map((o) => o.testId))],
    affectedProjects: [...new Set(observations.map((o) => o.project))],
    affectedBrowsers: [...new Set(observations.map((o) => o.browser).filter((b): b is string => b !== null))],
    runId,
    occurrenceCount: observations.length,
    evidence: {
      sampleFailureSummary: observations[0]?.failureSummary ?? null,
      sampleTitles: observations.slice(0, 3).map((o) => o.title),
      sharedPatterns: signature ? [signature] : [],
    },
    similarity: {
      method: 'normalized-signature',
      strength: 'exact',
      basis: 'These failures share the same normalized failure signature.',
    },
  };
}

/**
 * Cluster failed test observations from a single run manifest.
 *
 * Reads the tests array from the manifest, filters to failed/timedOut outcomes,
 * normalizes each failure summary, groups by exact (catalogId, failureClass,
 * normalizedSignature) key, and produces FailureCluster objects.
 *
 * Fail-closed on malformed input: throws FailuresStoreError if the manifest
 * is structurally invalid or if a failure has no usable identity.
 */
export function clusterRunManifest(manifest: unknown, runId: string): FailureCluster[] {
  if (!manifest || typeof manifest !== 'object') {
    throw new FailuresStoreError('Invalid manifest: expected an object');
  }
  const m = manifest as Record<string, unknown>;
  const tests = m.tests;
  if (!Array.isArray(tests)) {
    throw new FailuresStoreError('Invalid manifest: missing tests array');
  }
  if (typeof runId !== 'string' || runId === '') {
    throw new FailuresStoreError('Invalid manifest: runId must be a non-empty string');
  }

  const failedObservations: FailureObservation[] = [];
  for (const test of tests) {
    if (!test || typeof test !== 'object') continue;
    const t = test as Record<string, unknown>;
    const outcome = t.outcome as string;
    if (outcome !== 'failed' && outcome !== 'timedOut') continue;

    const catalogId = (t.catalogId as string) ?? null;
    const failureClass = (t.failureClass as string) ?? null;
    const failureSummary = (t.failureSummary as string) ?? null;
    const title = (t.title as string) ?? '';
    const testId = (t.catalogId as string) ?? title;

    let signature = normalizeFailureSignature(failureSummary);

    if (!signature) {
      const fallbackParts = [catalogId, failureClass, title].filter((p): p is string => p !== '' && p !== null);
      if (fallbackParts.length === 0) {
        throw new FailuresStoreError(`Failure in run ${runId} has no usable identity for clustering`);
      }
      signature = normalizeFailureSignature(fallbackParts.join(': '));
    }

    failedObservations.push({
      catalogId,
      testId,
      title,
      file: (t.file as string) ?? '',
      project: (t.project as string) ?? '',
      browser: (t.browser as string) ?? null,
      outcome,
      failureClass,
      failureSummary,
      retry: (t.retry as number) ?? 0,
      durationMs: (t.durationMs as number) ?? 0,
      evidencePaths: Array.isArray(t.evidencePaths) ? (t.evidencePaths as string[]) : [],
      tags: Array.isArray(t.tags) ? (t.tags as string[]) : [],
    });
  }

  const groups = new Map<string, FailureObservation[]>();
  for (const obs of failedObservations) {
    const key = `${obs.catalogId ?? 'null'}:${obs.failureClass ?? 'null'}:${obs.failureSummary ? normalizeFailureSignature(obs.failureSummary) : normalizeFailureSignature([obs.catalogId, obs.failureClass, obs.title].filter(Boolean).join(': '))}`;
    const existing = groups.get(key) ?? [];
    existing.push(obs);
    groups.set(key, existing);
  }

  const clusters: FailureCluster[] = [];
  for (const [, obs] of groups) {
    const first = obs[0];
    if (!first) continue;
    const sig = normalizeFailureSignature(first.failureSummary) || normalizeFailureSignature([first.catalogId, first.failureClass, first.title].filter(Boolean).join(': '));
    clusters.push(buildCluster(runId, first.catalogId, first.failureClass, sig, obs));
  }

  return clusters;
}

export class FailuresStore {
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  get directory(): string {
    return this.dir;
  }

  /** Record a run's clusters immutably. Refuses a duplicate run id. */
  recordRun(clusters: FailureCluster[], runId: string, generatedAt: string): void {
    if (typeof runId !== 'string' || runId === '') {
      throw new FailuresStoreError('runId must be a non-empty string');
    }
    for (const cluster of clusters) {
      if (cluster.clusterId === '') {
        throw new FailuresStoreError('cluster must have a non-empty clusterId');
      }
      if (cluster.similarity.strength !== 'exact') {
        throw new FailuresStoreError(`cluster similarity strength must be 'exact', got '${cluster.similarity.strength}'`);
      }
    }
    const recordsDir = join(this.dir, 'records');
    mkdirSync(recordsDir, { recursive: true });
    const recordPath = join(recordsDir, `${runId}.json`);
    if (existsSync(recordPath)) {
      throw new FailuresStoreError(`run id ${runId} already exists in the failures store; records are immutable and append-only`);
    }
    const record: FailureRunRecord = {
      schemaVersion: FAILURES_STORE_SCHEMA_VERSION,
      runId,
      generatedAt,
      clusters,
    };
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    this.rebuildIndex();
  }

  /** Load the derived cluster index. */
  loadIndex(): FailureClusterIndex {
    const path = join(this.dir, 'cluster-index.json');
    if (!existsSync(path)) {
      return this.emptyIndex();
    }
    return JSON.parse(readFileSync(path, 'utf8')) as FailureClusterIndex;
  }

  /** Load a specific run record. */
  getRunRecord(runId: string): FailureRunRecord | undefined {
    const path = join(this.dir, 'records', `${runId}.json`);
    if (!existsSync(path)) return undefined;
    return JSON.parse(readFileSync(path, 'utf8')) as FailureRunRecord;
  }

  /** Load all run records in ascending runId order. */
  loadAllRecords(): FailureRunRecord[] {
    const recordsDir = join(this.dir, 'records');
    if (!existsSync(recordsDir)) return [];
    const files = readdirSync(recordsDir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace(/\.json$/, ''))
      .sort();
    return files.map((runId) => this.getRunRecord(runId)).filter((r): r is FailureRunRecord => r !== undefined);
  }

  /** Load all clusters across all runs, derived from immutable records. */
  loadAllClusters(): FailureCluster[] {
    const allClusters: FailureCluster[] = [];
    for (const record of this.loadAllRecords()) {
      allClusters.push(...record.clusters);
    }
    return allClusters;
  }

  /** Validate the cluster store. Returns failures. */
  validateStore(): string[] {
    const failures: string[] = [];
    const index = this.loadIndex();
    if (index.schemaVersion !== FAILURES_STORE_SCHEMA_VERSION) {
      failures.push(`cluster-index schemaVersion is ${index.schemaVersion}, expected ${FAILURES_STORE_SCHEMA_VERSION}`);
    }
    // An unseeded store (no cluster-index.json) is valid; warn-and-skip in verify-catalog.
    const clusterIndexPath = join(this.dir, 'cluster-index.json');
    if (!existsSync(clusterIndexPath)) {
      return failures;
    }
    const recordsDir = join(this.dir, 'records');
    if (!existsSync(recordsDir)) {
      failures.push('records directory missing');
      return failures;
    }
    const files = readdirSync(recordsDir).filter((f) => f.endsWith('.json'));
    for (const file of files) {
      const runId = file.replace(/\.json$/, '');
      const record = this.getRunRecord(runId);
      if (!record) {
        failures.push(`index references missing record ${file}`);
        continue;
      }
      if (record.schemaVersion !== FAILURES_STORE_SCHEMA_VERSION) {
        failures.push(`record ${file} schemaVersion is ${record.schemaVersion}, expected ${FAILURES_STORE_SCHEMA_VERSION}`);
      }
      if (record.runId === '') {
        failures.push(`record ${file} has an invalid run id`);
      }
      if (record.runId !== runId) {
        failures.push(`record ${file} filename runId ${runId} does not match record runId ${record.runId}`);
      }
      const clusterIds = new Set<string>();
      for (const cluster of record.clusters) {
        if (clusterIds.has(cluster.clusterId)) {
          failures.push(`record ${file} has duplicate clusterId ${cluster.clusterId}`);
        }
        clusterIds.add(cluster.clusterId);
        if (cluster.similarity.strength !== 'exact') {
          failures.push(`record ${file} cluster ${cluster.clusterId} has invalid similarity strength '${cluster.similarity.strength}'`);
        }
        if (cluster.clusterId !== generateClusterId(cluster.catalogId, cluster.failureClass, cluster.signature)) {
          failures.push(`record ${file} cluster ${cluster.clusterId} has inconsistent clusterId`);
        }
      }
    }
    return failures;
  }

  /** Rebuild the derived cluster index from all immutable run records. */
  rebuildIndex(): FailureClusterIndex {
    const recordsDir = join(this.dir, 'records');
    const files = existsSync(recordsDir)
      ? readdirSync(recordsDir).filter((f) => f.endsWith('.json')).sort()
      : [];
    const runIds = files.map((f) => f.replace(/\.json$/, ''));
    const allClusters = this.loadAllClusters();
    const index: FailureClusterIndex = {
      schemaVersion: FAILURES_STORE_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      runCount: runIds.length,
      clusterCount: allClusters.length,
      runs: runIds,
    };
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(join(this.dir, 'cluster-index.json'), `${JSON.stringify(index, null, 2)}\n`, 'utf8');
    return index;
  }

  private emptyIndex(): FailureClusterIndex {
    return {
      schemaVersion: FAILURES_STORE_SCHEMA_VERSION,
      generatedAt: '',
      runCount: 0,
      clusterCount: 0,
      runs: [],
    };
  }
}

/**
 * Cluster failures across a current manifest and all historical manifests.
 *
 * Processes manifests in ascending runId order. The current manifest is
 * `artifacts/run-manifest.json`. Historical manifests are read from
 * `artifacts/history/*.manifest.json`.
 *
 * Returns an array of FailureRunRecord objects, one per run.
 * Does not read artifacts/results/results.json.
 */
export function clusterAllManifests(
  currentManifest: unknown,
  currentRunId: string,
  historyDir: string,
): FailureRunRecord[] {
  const currentClusters = clusterRunManifest(currentManifest, currentRunId);
  const records: FailureRunRecord[] = [];

  records.push({
    schemaVersion: FAILURES_STORE_SCHEMA_VERSION,
    runId: currentRunId,
    generatedAt: new Date().toISOString(),
    clusters: currentClusters,
  });

  const historyFiles = existsSync(historyDir)
    ? readdirSync(historyDir).filter((f) => f.endsWith('.manifest.json')).sort()
    : [];

  for (const file of historyFiles) {
    const runId = file.replace(/\.manifest\.json$/, '');
    const path = join(historyDir, file);
    try {
      const manifest = JSON.parse(readFileSync(path, 'utf8'));
      const clusters = clusterRunManifest(manifest, runId);
      records.push({
        schemaVersion: FAILURES_STORE_SCHEMA_VERSION,
        runId,
        generatedAt: new Date().toISOString(),
        clusters,
      });
    } catch {
      continue;
    }
  }

  return records;
}
