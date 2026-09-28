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

export function buildManifest(input: ManifestBuildInput): RunManifest {
  const { plan } = input;
  const testRecords = input.records.filter((record) => record.kind === 'test');
  const setupRecords = input.records.filter((record) => record.kind === 'setup');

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
    tests: input.records.map((record) => ({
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