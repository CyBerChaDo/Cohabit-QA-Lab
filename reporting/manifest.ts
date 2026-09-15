/**
 * Run manifest construction — the pure, tested half of the reporter.
 *
 * The reporter (reporting/run-manifest-reporter.ts) owns filesystem output and prose; this module
 * owns the manifest contract itself, so the schema cannot drift silently. INFRA-006 pins the
 * contract: totals math, flaky counting, setup/coverage separation, policy-violation capture,
 * failure-summary truncation, and host-only target recording.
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

export const MAX_FAILURE_SUMMARY_CHARS = 280;

export interface ManifestRecord {
  catalogId: string | null;
  /**
   * `setup` records establish session state and are not test cases. Kept distinct so setup tasks
   * can never be mistaken for coverage.
   */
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
  /** Single truncated line; never a full diff or DOM dump. */
  failureSummary: string | null;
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
}

export interface RunManifest {
  schemaVersion: 1;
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
    /** Host only: the full URL is deliberately never a field of the manifest. */
    baseUrlHost: string;
    production: boolean;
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
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    run: {
      runId: `${new Date(input.startedAtIso).toISOString().replace(/[-:.TZ]/g, '')}-${process.pid}`,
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
    tests: input.records,
  };
}