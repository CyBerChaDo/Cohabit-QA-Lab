import { test, expect } from "../../fixtures/test.ts";
import { analyzeFlakes, FLAKE_CANDIDATE_MIN_FLAKES, FLAKE_CANDIDATE_MIN_RATE_PERCENT } from "../../reporting/flake.ts";
import type { HistoryEntry } from "../../reporting/history.ts";
import type { ManifestRecord } from "../../reporting/manifest.ts";

function record(id: string, outcome: string, retry = 0): ManifestRecord { return { catalogId: id, kind: "test", title: id, file: "/tmp/spec.ts", project: "chromium", browser: "chromium", tags: [`@${id}`], outcome, expectedStatus: "passed", durationMs: 1, retry, workerIndex: 0, failureSummary: null }; }
function run(runId: string, records: ManifestRecord[]): HistoryEntry { return { runId, startedAt: runId, manifest: { run: { runId, startedAt: runId, durationMs: 1, expectedTests: records.length, status: "passed" }, tests: records } as any }; }

test.describe("AG-001 flake analytics contract", () => {
  test("thresholds are pinned", { tag: ["@AG-001"] }, () => { expect(FLAKE_CANDIDATE_MIN_FLAKES).toBe(2); expect(FLAKE_CANDIDATE_MIN_RATE_PERCENT).toBe(20); });
  test("passed-after-retry is flaky and failed runs are not", { tag: ["@AG-001"] }, () => { const result = analyzeFlakes([run("r1", [record("AG-001", "passed", 1)]), run("r2", [record("AG-001", "failed")])]); const stats = result.tests.find((x) => x.catalogId === "AG-001"); expect(stats?.observedRuns).toBe(2); expect(stats?.flakyRuns).toBe(1); expect(stats?.flakeRatePercent).toBe(50); });
  test("candidate generation is deterministic", { tag: ["@AG-001"] }, () => { const history = [run("r1", [record("AG-001", "passed", 1)]), run("r2", [record("AG-001", "passed", 1)])]; const a = analyzeFlakes(history); const b = analyzeFlakes(history); expect(a).toEqual(b); expect(a.candidates.map((x) => x.catalogId)).toEqual(["AG-001"]); });
  test("quarantine is advisory and respects asOf", { tag: ["@AG-001"] }, () => { const registry = { schemaVersion: 1 as const, entries: [{ id: "AG-001", reason: "test", evidenceRunIds: ["r1"], approvedBy: "human", createdAt: "2026-01-01T00:00:00.000Z", expiresAt: "2026-12-31T00:00:00.000Z" }] }; const active = analyzeFlakes([], registry, "2026-09-19T00:00:00.000Z"); const expired = analyzeFlakes([], registry, "2027-01-01T00:00:00.000Z"); expect(active.quarantinedIds).toEqual(["AG-001"]); expect(expired.quarantinedIds).toEqual([]); });
});
