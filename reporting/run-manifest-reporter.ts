/**
 * Run manifest reporter.
 *
 * Produces the one artifact designed to be shareable: a machine-readable record of what ran,
 * against what, and with what outcome. It is the contractual input for the future dashboard and
 * for regression triage, which is why it is written on every run — including green ones.
 *
 * Deliberate artifact-security decisions:
 *  - only the base-URL *host* is recorded; the full URL never is;
 *  - failure text is reduced to a single truncated line, because full assertion diffs and DOM
 *    excerpts are A2-sensitive and belong in failure artifacts, not in a shareable manifest;
 *  - no request/response bodies, tokens or cookies are ever read or stored here.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import { qaConfig } from '../configuration/env.ts';
import { buildRunPlan } from '../configuration/plan.ts';
import { TEST_CATALOG } from '../test-cases/index.ts';
import { policyViolationSummary } from '../helpers/failure-text.ts';
import { AUTH_SETUP_PROJECT } from '../configuration/auth.ts';

export interface RunManifestReporterOptions {
  outputFile?: string;
}

interface TestRecord {
  catalogId: string | null;
  /**
   * `setup` records establish session state and are not test cases. Kept distinct so setup tasks can
   * never be mistaken for coverage.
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

interface ManifestTotals {
  total: number;
  passed: number;
  failed: number;
  timedOut: number;
  skipped: number;
  interrupted: number;
  /** Passed only after a retry — a flakiness signal, not a success. */
  flaky: number;
}

const MAX_FAILURE_SUMMARY_CHARS = 280;

function firstLine(value: string | undefined): string | null {
  if (value === undefined) return null;
  const line = value.split('\n').find((candidate) => candidate.trim() !== '')?.trim() ?? '';
  if (line === '') return null;
  return line.length > MAX_FAILURE_SUMMARY_CHARS ? `${line.slice(0, MAX_FAILURE_SUMMARY_CHARS)}…` : line;
}

/** Catalog IDs are declared as tags, e.g. "@INFRA-001". */
function catalogIdFromTags(tags: readonly string[]): string | null {
  const matches = tags
    .map((tag) => (tag.startsWith('@') ? tag.slice(1) : tag))
    .filter((tag) => /^[A-Z][A-Z0-9]{1,7}-\d{3,}$/.test(tag));
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

function browserFromProjectName(projectName: string): string | null {
  const [browser] = projectName.split('-');
  return browser ?? null;
}

export default class RunManifestReporter implements Reporter {
  private readonly outputFile: string;
  private records: TestRecord[] = [];
  private startedAtMs = 0;
  private expectedTests = 0;
  private configProjects: string[] = [];

  constructor(options: RunManifestReporterOptions = {}) {
    this.outputFile = resolve(options.outputFile ?? 'artifacts/run-manifest.json');
  }

  onBegin(config: FullConfig, suite: Suite): void {
    this.startedAtMs = Date.now();
    this.expectedTests = suite.allTests().length;
    // Recorded so a manifest is useful even if the run dies before any test reports.
    this.configProjects = config.projects.map((project) => project.name);
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const tags = [...test.tags];
    const projectName = test.parent.project()?.name ?? 'unknown';
    this.records.push({
      catalogId: catalogIdFromTags(tags),
      kind: projectName === AUTH_SETUP_PROJECT ? 'setup' : 'test',
      title: test.title,
      file: test.location.file,
      project: projectName,
      browser: browserFromProjectName(projectName),
      tags,
      outcome: result.status,
      expectedStatus: test.expectedStatus,
      durationMs: result.duration,
      retry: result.retry,
      workerIndex: result.workerIndex,
      failureSummary: firstLine(result.error?.message ?? result.errors[0]?.message),
    });
  }

  onEnd(result: FullResult): void {
    const testRecords = this.records.filter((record) => record.kind === 'test');
    const setupRecords = this.records.filter((record) => record.kind === 'setup');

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

    const plan = buildRunPlan(qaConfig, TEST_CATALOG);
    const policyViolations = this.records.filter(
      (record) => record.failureSummary !== null && policyViolationSummary(record.failureSummary) !== null,
    );

    const manifest = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      run: {
        runId: `${new Date(this.startedAtMs).toISOString().replace(/[-:.TZ]/g, '')}-${process.pid}`,
        startedAt: new Date(this.startedAtMs).toISOString(),
        durationMs: Date.now() - this.startedAtMs,
        expectedTests: this.expectedTests,
        status: result.status,
      },
      target: {
        environment: plan.environmentName,
        safetyClass: plan.safetyClass,
        // Host only: the full URL is deliberately not recorded.
        baseUrlHost: plan.baseUrlHost,
        production: plan.production,
      },
      projects: this.configProjects,
      artifactPolicy: {
        name: qaConfig.artifactPolicy.name,
        trace: qaConfig.artifactPolicy.trace,
        screenshot: qaConfig.artifactPolicy.screenshot,
        video: qaConfig.artifactPolicy.video,
        storageState: qaConfig.artifactPolicy.storageState,
        consoleLogs: qaConfig.artifactPolicy.consoleLogs,
        networkBodies: qaConfig.artifactPolicy.networkBodies,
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
      /** Policy exclusions are evidence: they explain what did not run and why. */
      excludedByPolicy: plan.excluded.map((entry) => ({
        id: entry.testCase.id,
        status: entry.testCase.status,
        riskClass: entry.testCase.riskClass,
        reason: entry.decision.reason,
      })),
      policyViolations: policyViolations.map((record) => ({
        catalogId: record.catalogId,
        title: record.title,
        summary: record.failureSummary,
      })),
      totals,
      setup: { projects: plan.setupProjects, authReuseVariants: plan.authenticatedVariants, totals: setupTotals },
      tests: this.records,
    };

    try {
      mkdirSync(dirname(this.outputFile), { recursive: true });
      writeFileSync(this.outputFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
      process.stdout.write(
        [
          '',
          `run manifest: ${this.outputFile}`,
          `  environment ${plan.environmentName} (${plan.safetyClass}) · host ${plan.baseUrlHost} · projects ${this.configProjects.length}`,
          `  totals: ${totals.passed} passed, ${totals.failed} failed, ${totals.timedOut} timed out, ${totals.skipped} skipped · flaky ${totals.flaky}`,
          `  setup tasks (not coverage): ${setupTotals.passed}/${setupTotals.total}`,
          `  policy exclusions: ${plan.counts.excludedByPolicy} · policy violations: ${policyViolations.length}`,
          '',
        ].join('\n'),
      );
    } catch (error) {
      // Never fail a run because the manifest could not be written; report it loudly instead.
      process.stderr.write(`run manifest could not be written to ${this.outputFile}: ${String(error)}\n`);
    }
  }
}
