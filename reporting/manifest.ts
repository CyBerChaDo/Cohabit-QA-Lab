/**
 * Run manifest construction — the pure, tested half of the reporter.
 *
 * The reporter (reporting/run-manifest-reporter.ts) owns filesystem output and prose; this module
 * owns the manifest contract itself, so the schema cannot drift silently. INFRA-006 pins the
 * contract: totals math, flaky counting, setup/coverage separation, policy-violation capture,
 * failure-summary truncation, and host-only target recording.
 *
 * Coverage reconciliation is part of that contract: the manifest carries the plan's intended
 * automated coverage (`coverage.plannedCatalogIds`) alongside the records of what actually ran, and
 * `findRunCoverageDefect` cross-checks the two so a plan entry with no executed record — or an
 * executed record no plan entry declares — can never read as fully covered.
 *
 * Record ordering is part of that contract too, and it is a total order rather than a
 * best-effort sort: `tests` is serialized in canonical identity order so two runs reporting the
 * same results produce the same manifest bytes no matter how many workers were running. Every
 * downstream engine (failure clustering, defect export) inherits that determinism instead of
 * re-deriving it. See `manifestRecordOrderKey` and INFRA-018.
 *
 * Artifact-security rules this module enforces structurally:
 *  - the manifest only ever receives the base-URL *host*; the full URL never reaches it — it is
 *    not a field, so it cannot leak by accident;
 *  - failure text is a single truncated line, because full assertion diffs and DOM excerpts are
 *    A2-sensitive and belong in failure artifacts, not in a shareable manifest.
 */

import type { ArtifactPolicy } from '../configuration/artifacts.ts';
import type { RunPlan } from '../configuration/plan.ts';
import { policyViolationSummary } from '../helpers/failure-text.ts';
import { testIdsInTags } from '../test-cases/domains.ts';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

export const MAX_FAILURE_SUMMARY_CHARS = 280;

export interface ManifestRecord {
  catalogId: string | null;
  kind: 'test' | 'setup';
  title: string;
  file: string;
  project: string;
  browser: string | null;
  tags: string[];
  outcome: string;
  expectedStatus: string;
  durationMs: number;
  retry: number;
  workerIndex: number;
  failureSummary: string | null;
  failureClass?: string | null;
  evidencePaths?: string[];
}

export interface ManifestTotals {
  total: number;
  passed: number;
  failed: number;
  timedOut: number;
  skipped: number;
  interrupted: number;
  /** Passed only after a retry — a flakiness signal, not a success. */
  flaky: number;
}

export interface ManifestBuildInput {
  startedAtIso: string;
  durationMs: number;
  expectedTests: number;
  runStatus: string;
  configProjects: string[];
  records: readonly ManifestRecord[];
  plan: RunPlan;
  artifactPolicy: ArtifactPolicy;
  gitCommit?: string | null;
  runId?: string;
}

export interface RunManifest {
  schemaVersion: 2;
  generatedAt: string;
  run: {
    runId: string;
    startedAt: string;
    durationMs: number;
    expectedTests: number;
    status: string;
  };
  target: {
    environment: string;
    safetyClass: string;
    baseUrlHost: string;
    production: boolean;
  };
  gitCommit: string | null;
  catalogSnapshot: {
    catalogTotal: number;
    automatedTotal: number;
    nonRetiredTotal: number;
    nonAutomated: number;
  };
  projects: string[];
  artifactPolicy: {
    name: ArtifactPolicy['name'];
    trace: ArtifactPolicy['trace'];
    screenshot: ArtifactPolicy['screenshot'];
    video: ArtifactPolicy['video'];
    storageState: ArtifactPolicy['storageState'];
    consoleLogs: ArtifactPolicy['consoleLogs'];
    networkBodies: ArtifactPolicy['networkBodies'];
  };
  coverage: {
    catalogTotal: number;
    nonRetiredTotal: number;
    automatedTotal: number;
    nonAutomated: number;
    plannedEligible: number;
    excludedByPolicy: number;
    /**
     * The catalog IDs the plan declared eligible for this run, in plan order. Execution records are
     * reconciled against this list so that a planned test with no executed record — or an executed
     * record no plan entry declares — is visible rather than silently absorbed into the totals.
     */
    plannedCatalogIds: string[];
  };
  risk: RunPlan['riskSummary'];
  /** Policy exclusions are evidence: they explain what did not run against this environment and why. */
  excludedByPolicy: { id: string; status: string; riskClass: string; reason: string }[];
  /**
   * Non-automated entries (manual/planned/blocked) are listed so coverage reporting can never
   * mistake them for policy exclusions: they are not automated yet, which is a different gap.
   */
  nonAutomatedList: { id: string; status: string; title: string }[];
  policyViolations: { catalogId: string | null; title: string; summary: string | null }[];
  totals: ManifestTotals;
  setup: {
    projects: string[];
    authReuseVariants: string[];
    totals: { total: number; passed: number; failed: number };
  };
  tests: readonly ManifestRecord[];
}

/**
 * Phase 18.4 (S8) — structural guard for a run manifest.
 *
 * True when the value carries a non-empty run id, a tests array, and totals: enough to treat
 * it as a recorded run. Used by per-run history reads; identical in intent to the dashboard's
 * former local guard, now shared so readers cannot disagree on what counts as a manifest.
 */
export function isRunManifest(value: unknown): value is RunManifest {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  const run = candidate.run;
  if (typeof run !== 'object' || run === null) return false;
  const runId = (run as Record<string, unknown>).runId;
  if (typeof runId !== 'string' || runId === '') return false;
  if (!Array.isArray(candidate.tests)) return false;
  const totals = candidate.totals;
  if (typeof totals !== 'object' || totals === null) return false;
  return true;
}

/** Reduces arbitrary failure text to a single safe line, truncated to the manifest limit. */
export function truncateFailureSummary(value: string | undefined): string | null {
  if (value === undefined) return null;
  const line = value.split('\n').find((candidate) => candidate.trim() !== '')?.trim() ?? '';
  if (line === '') return null;
  return line.length > MAX_FAILURE_SUMMARY_CHARS ? `${line.slice(0, MAX_FAILURE_SUMMARY_CHARS)}…` : line;
}

/** Catalog IDs are declared as tags, e.g. "@INFRA-001". Backed by the canonical ID parser. */
export function catalogIdFromTags(tags: readonly string[]): string | null {
  const matches = testIdsInTags(tags);
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

export function browserFromProjectName(projectName: string): string | null {
  const [browser] = projectName.split('-');
  return browser ?? null;
}

/**
 * The canonical order of manifest records — a total order, so parallel runs serialize identically.
 *
 * WHY THIS EXISTS
 *
 * The reporter records tests in `onTestEnd`, which is *completion* order. With one worker that is
 * the schedule; with two or more it is a race, so the same set of results would serialize
 * differently from run to run. That is not cosmetic. `reporting/failures.ts` samples
 * `observations[0]` as a cluster's representative failure and emits clusters in first-encounter
 * order, and `reporting/defect-export.ts` appends its evidence in manifest order. Both engines
 * claim deterministic, reproducible output from the same input evidence (ADR-0025); completion
 * order silently broke that claim the moment a second worker existed. Ordering the records here
 * fixes every consumer at the source rather than at each read site.
 *
 * WHY A TOTAL ORDER AND NOT A TIMESTAMP
 *
 * A record carries no timestamp of its own — `run.startedAt` is a single value shared by the whole
 * run — so a time-based key cannot break a tie: every record has the same time, and a run whose
 * tests all report within one millisecond would be ambiguous even with per-record times. The order
 * is therefore derived from a record's *identity* — which project, file, title and retry attempt
 * it is — which Playwright guarantees is unique per reported test. The key falls back to the whole
 * record, so even fabricated or duplicated input still yields one determinate sequence. Two records
 * that are byte-identical are indistinguishable, so the order between them is unobservable rather
 * than ambiguous.
 *
 * COMPARISON IS CODEPOINT, NOT LOCALE
 *
 * `localeCompare` depends on the machine's locale and collation table, so the same evidence would
 * order differently on the development machine and on a CI runner. The comparison below is plain
 * code-unit ordering, which is identical everywhere.
 */

/** Unit separator: cannot occur in a Playwright project name, file path, tag or test title. */
const ORDER_FIELD_SEPARATOR = '\u0000';

/**
 * The canonical sort key for one record. Exported so a caller can reason about (and pin) the order
 * without re-deriving it, and so INFRA-018 can assert what the order is made of.
 */
export function manifestRecordOrderKey(record: ManifestRecord): string {
  return [
    record.project,
    record.file,
    record.title,
    // Zero-padded so the attempt number orders numerically, not lexically ("10" would sort before "2").
    String(record.retry).padStart(6, '0'),
    record.kind,
    record.catalogId ?? '',
    record.expectedStatus,
    record.outcome,
    record.failureClass ?? '',
    record.failureSummary ?? '',
    record.tags.join(' '),
    (record.evidencePaths ?? []).join(' '),
  ].join(ORDER_FIELD_SEPARATOR);
}

/**
 * Total order over manifest records. Returns 0 only for two byte-identical records.
 *
 * `Array.prototype.sort` is stable, but a stable sort is not a total order: two records that
 * compare equal would keep whatever relative order the input happened to have, and the input is
 * completion order. Falling through to the full record removes that last tie, so the result is a
 * determinate sequence for any input permutation.
 */
export function compareManifestRecords(a: ManifestRecord, b: ManifestRecord): number {
  const keyA = manifestRecordOrderKey(a);
  const keyB = manifestRecordOrderKey(b);
  if (keyA !== keyB) return keyA < keyB ? -1 : 1;
  const fullA = JSON.stringify(a);
  const fullB = JSON.stringify(b);
  if (fullA === fullB) return 0;
  return fullA < fullB ? -1 : 1;
}

/** The records in canonical order. Pure: the input array is never mutated. */
export function sortManifestRecords(records: readonly ManifestRecord[]): ManifestRecord[] {
  return [...records].sort(compareManifestRecords);
}

export function buildManifest(input: ManifestBuildInput): RunManifest {
  const { plan } = input;
  const testRecords = input.records.filter((record) => record.kind === 'test');
  const setupRecords = input.records.filter((record) => record.kind === 'setup');

  // Canonical order, applied once here so every consumer of `tests` inherits it. The reporter
  // collects records in completion order, which a second worker turns into a race; sorting by
  // identity instead makes the serialized manifest a pure function of the record *set*.
  const orderedRecords = sortManifestRecords(input.records);

  const totals: ManifestTotals = {
    total: testRecords.length,
    passed: testRecords.filter((record) => record.outcome === 'passed').length,
    failed: testRecords.filter((record) => record.outcome === 'failed').length,
    timedOut: testRecords.filter((record) => record.outcome === 'timedOut').length,
    skipped: testRecords.filter((record) => record.outcome === 'skipped').length,
    interrupted: testRecords.filter((record) => record.outcome === 'interrupted').length,
    flaky: testRecords.filter((record) => record.outcome === 'passed' && record.retry > 0).length,
  };
  const setupTotals = {
    total: setupRecords.length,
    passed: setupRecords.filter((record) => record.outcome === 'passed').length,
    failed: setupRecords.filter((record) => record.outcome === 'failed').length,
  };

  const policyViolations = input.records
    .filter((record) => record.failureSummary !== null && policyViolationSummary(record.failureSummary) !== null)
    .map((record) => ({
      catalogId: record.catalogId,
      title: record.title,
      summary: record.failureSummary,
    }));

  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    run: {
      runId:
        input.runId ??
        `${new Date(input.startedAtIso).toISOString().replace(/[-:.TZ]/g, '')}-${process.pid}-${randomUUID()}`,
      startedAt: input.startedAtIso,
      durationMs: input.durationMs,
      expectedTests: input.expectedTests,
      status: input.runStatus,
    },
    target: {
      environment: plan.environmentName,
      safetyClass: plan.safetyClass,
      baseUrlHost: plan.baseUrlHost,
      production: plan.production,
    },
    gitCommit: input.gitCommit ?? null,
    catalogSnapshot: {
      catalogTotal: plan.counts.catalogTotal,
      automatedTotal: plan.counts.automatedTotal,
      nonRetiredTotal: plan.counts.nonRetiredTotal,
      nonAutomated: plan.counts.nonAutomated,
    },
    projects: input.configProjects,
    artifactPolicy: {
      name: input.artifactPolicy.name,
      trace: input.artifactPolicy.trace,
      screenshot: input.artifactPolicy.screenshot,
      video: input.artifactPolicy.video,
      storageState: input.artifactPolicy.storageState,
      consoleLogs: input.artifactPolicy.consoleLogs,
      networkBodies: input.artifactPolicy.networkBodies,
    },
    coverage: {
      catalogTotal: plan.counts.catalogTotal,
      nonRetiredTotal: plan.counts.nonRetiredTotal,
      automatedTotal: plan.counts.automatedTotal,
      nonAutomated: plan.counts.nonAutomated,
      plannedEligible: plan.counts.automatedEligible,
      excludedByPolicy: plan.counts.excludedByPolicy,
      plannedCatalogIds: plan.planned.map((entry) => entry.testCase.id),
    },
    risk: plan.riskSummary,
    excludedByPolicy: plan.excludedByPolicy.map((entry) => ({
      id: entry.testCase.id,
      status: entry.testCase.status,
      riskClass: entry.testCase.riskClass,
      reason: entry.decision.reason,
    })),
    nonAutomatedList: plan.nonAutomatedCases.map((entry) => ({
      id: entry.id,
      status: entry.status,
      title: entry.title,
    })),
    policyViolations,
    totals,
    setup: {
      projects: plan.setupProjects,
      authReuseVariants: plan.authenticatedVariants,
      totals: setupTotals,
    },
    tests: orderedRecords.map((record) => ({
      ...record,
      failureClass: record.failureClass ?? null,
      evidencePaths: record.evidencePaths ?? [],
    })),
  };
}

/**
 * Evaluates whether a run recorded every test it intended to run. A run is complete only when the
 * recorded test and setup records match the collected suite count (expectedTests), with no
 * interrupted outcomes and a run status other than 'interrupted'. Returns null for a complete run,
 * otherwise a concise description of the defect. Pure: reads the manifest only, no I/O.
 */
export function findRunCompletenessDefect(manifest: RunManifest): string | null {
  const recorded = manifest.totals.total + manifest.setup.totals.total;
  if (manifest.run.expectedTests !== recorded) {
    return `run INCOMPLETE: ${recorded} of ${manifest.run.expectedTests} intended tests reported`;
  }
  if (manifest.totals.interrupted > 0) {
    return `run INCOMPLETE: ${manifest.totals.interrupted} test(s) were left running when the run stopped`;
  }
  if (manifest.run.status === 'interrupted') {
    return 'run INCOMPLETE: the run was interrupted before completing';
  }
  return null;
}

/**
 * Cross-checks the plan's intended coverage against what the run actually executed. Returns null
 * when every planned catalog ID has at least one executed record and every executed catalog ID was
 * planned, otherwise a deterministic description of the gap in both directions.
 *
 * This is deliberately separate from completeness: `expectedTests` accounts for the tests the run
 * collected, while this rule accounts for the catalog entries the plan declared eligible. A run can
 * be runtime-complete yet still not cover the plan — a deliberately partial `--grep` or restricted
 * `--project` invocation is exactly that — and a gap must never read as a fully covered run.
 *
 * Pure and reads only the manifest. Records with no catalog id are not coverage and are ignored;
 * duplicate records for the same catalog id collapse to a single execution.
 */
export function findRunCoverageDefect(manifest: RunManifest): string | null {
  const plannedIds = manifest.coverage.plannedCatalogIds;
  // Pre-fix history artifacts carry no planned list, so there is nothing to reconcile against.
  if (!Array.isArray(plannedIds)) return null;

  const planned = new Set(plannedIds);
  const executed = new Set<string>();
  for (const record of manifest.tests) {
    if (record.kind !== 'test' || record.catalogId === null) continue;
    executed.add(record.catalogId);
  }

  const missing = [...planned].filter((id) => !executed.has(id)).sort();
  const unplanned = [...executed].filter((id) => !planned.has(id)).sort();

  const parts: string[] = [];
  if (missing.length > 0) parts.push(`planned but not executed: ${missing.join(', ')}`);
  if (unplanned.length > 0) parts.push(`executed but not planned: ${unplanned.join(', ')}`);
  if (parts.length === 0) return null;
  return `coverage GAP: ${parts.join('; ')}`;
}

/** Returns the current git commit hash, or null when Git state is unavailable. */
export function readGitCommit(): string | null {
  try {
    const result = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 5_000 });
    if (result.error || result.status !== 0) return null;
    return result.stdout.trim() || null;
  } catch {
    return null;
  }
}

/** Classifies a failure into a safe, shareable category. */
export function classifyFailure(record: ManifestRecord): string | null {
  if (record.failureSummary !== null && policyViolationSummary(record.failureSummary) !== null) return 'policy';
  if (record.outcome === 'timedOut') return 'timeout';
  if (record.outcome === 'failed') return 'assertion';
  return null;
}