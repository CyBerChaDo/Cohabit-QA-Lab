/** Deterministic flake analytics and advisory quarantine. */
import type { HistoryEntry } from "./history.ts";
import type { ManifestRecord } from "./manifest.ts";

export const FLAKE_STORE_SCHEMA_VERSION = 1 as const;
export const FLAKE_CANDIDATE_MIN_FLAKES = 2;
export const FLAKE_CANDIDATE_MIN_RATE_PERCENT = 20;

const TEST_ID_PATTERN = /^[A-Z][A-Z0-9]{1,7}-\d{3,}$/;

export interface FlakeTestStats {
  catalogId: string;
  observedRuns: number;
  flakyRuns: number;
  flakeRatePercent: number;
  evidenceRunIds: string[];
}

export interface FlakeCandidate extends FlakeTestStats {
  reason: string;
}

export interface FlakeQuarantineEntry {
  id: string;
  reason: string;
  evidenceRunIds: string[];
  approvedBy: string;
  createdAt: string;
  expiresAt: string | null;
}

export interface FlakeQuarantineRegistry {
  schemaVersion: typeof FLAKE_STORE_SCHEMA_VERSION;
  entries: FlakeQuarantineEntry[];
}

export interface FlakeAnalytics {
  schemaVersion: typeof FLAKE_STORE_SCHEMA_VERSION;
  analyzedRunCount: number;
  tests: FlakeTestStats[];
  candidates: FlakeCandidate[];
  quarantinedIds: string[];
}

function validCatalogId(value: string | null): value is string {
  return value !== null && TEST_ID_PATTERN.test(value);
}

function catalogRecords(history: HistoryEntry[], catalogId: string): Map<string, ManifestRecord[]> {
  const runs = new Map<string, ManifestRecord[]>();
  for (const entry of history) {
    const records = entry.manifest.tests.filter((record) => record.kind === "test" && record.catalogId === catalogId);
    if (records.length > 0) runs.set(entry.runId, records);
  }
  return runs;
}

function isFlakyRun(records: ManifestRecord[]): boolean {
  const hardFailure = records.some((record) => record.outcome === "failed" || record.outcome === "timedOut" || record.outcome === "interrupted");
  const passedAfterRetry = records.some((record) => record.outcome === "passed" && record.retry > 0);
  return !hardFailure && passedAfterRetry;
}

export function analyzeFlakes(history: readonly HistoryEntry[], registry: FlakeQuarantineRegistry = { schemaVersion: FLAKE_STORE_SCHEMA_VERSION, entries: [] }, asOf: string | null = null): FlakeAnalytics {
  if (registry.schemaVersion !== FLAKE_STORE_SCHEMA_VERSION) throw new Error("unsupported flake quarantine schema");

  const catalogIds = new Set<string>();
  for (const entry of history) {
    for (const record of entry.manifest.tests) {
      if (record.kind === "test" && validCatalogId(record.catalogId)) catalogIds.add(record.catalogId);
    }
  }

  const tests: FlakeTestStats[] = [];
  for (const catalogId of [...catalogIds].sort()) {
    const runs = catalogRecords([...history], catalogId);
    const observedRuns = runs.size;
    const evidenceRunIds = [...runs.keys()].sort();
    const flakyRuns = evidenceRunIds.filter((runId) => isFlakyRun(runs.get(runId)!)).length;
    const flakeRatePercent = observedRuns === 0 ? 0 : Number(((flakyRuns / observedRuns) * 100).toFixed(2));
    tests.push({ catalogId, observedRuns, flakyRuns, flakeRatePercent, evidenceRunIds });
  }

  const candidates: FlakeCandidate[] = tests.filter((item) =>
    item.flakyRuns >= FLAKE_CANDIDATE_MIN_FLAKES &&
    item.flakeRatePercent >= FLAKE_CANDIDATE_MIN_RATE_PERCENT
  ).map((item) => ({
    ...item,
    reason: `${item.flakyRuns} flaky runs across ${item.observedRuns} observed runs (${item.flakeRatePercent}%).`
  }));

  const quarantinedIds = registry.entries
    .filter((entry) => asOf === null || entry.expiresAt === null || entry.expiresAt > asOf)
    .map((entry) => entry.id)
    .sort();

  return {
    schemaVersion: FLAKE_STORE_SCHEMA_VERSION,
    analyzedRunCount: history.length,
    tests,
    candidates,
    quarantinedIds
  };
}
export function validateQuarantineRegistry(value: unknown): FlakeQuarantineRegistry {
  if (value === null || typeof value !== "object") throw new Error("invalid flake quarantine registry");
  const raw = value as { schemaVersion?: unknown; entries?: unknown };
  if (raw.schemaVersion !== FLAKE_STORE_SCHEMA_VERSION) throw new Error("unsupported flake quarantine schema");
  if (!Array.isArray(raw.entries)) throw new Error("invalid flake quarantine entries");
  const seen = new Set<string>();
  const entries = raw.entries.map((entry, index) => {
    if (entry === null || typeof entry !== "object") throw new Error(`invalid quarantine entry at index ${index}`);
    const item = entry as Record<string, unknown>;
    const id = item.id;
    const reason = item.reason;
    const evidenceRunIds = item.evidenceRunIds;
    const approvedBy = item.approvedBy;
    const createdAt = item.createdAt;
    const expiresAt = item.expiresAt;
    if (typeof id !== "string" || !TEST_ID_PATTERN.test(id) || seen.has(id)) throw new Error(`invalid or duplicate quarantine id: ${String(id)}`);
    if (typeof reason !== "string" || reason.trim() === "") throw new Error(`invalid quarantine reason for ${id}`);
    if (!Array.isArray(evidenceRunIds) || evidenceRunIds.some((runId) => typeof runId !== "string" || runId.trim() === "")) throw new Error(`invalid quarantine evidence for ${id}`);
    if (typeof approvedBy !== "string" || approvedBy.trim() === "") throw new Error(`invalid quarantine approver for ${id}`);
    if (typeof createdAt !== "string" || Number.isNaN(Date.parse(createdAt))) throw new Error(`invalid quarantine createdAt for ${id}`);
    if (expiresAt !== null && (typeof expiresAt !== "string" || Number.isNaN(Date.parse(expiresAt)))) throw new Error(`invalid quarantine expiresAt for ${id}`);
    seen.add(id);
    return { id, reason, evidenceRunIds: [...new Set(evidenceRunIds)].sort(), approvedBy, createdAt, expiresAt: expiresAt as string | null };
  });
  return { schemaVersion: FLAKE_STORE_SCHEMA_VERSION, entries: entries.sort((a, b) => a.id.localeCompare(b.id)) };
}
