/**
 * Run manifest reporter.
 *
 * Produces the one artifact designed to be shareable: a machine-readable record of what ran,
 * against what, and with what outcome. It is the contractual input for the future dashboard and
 * for regression triage, which is why it is written on every run — including green ones.
 *
 * This file owns the filesystem side and the human summary only. The manifest contract itself
 * lives in reporting/manifest.ts, where INFRA-006 tests it: totals math, flaky counting,
 * setup/coverage separation, policy-violation capture, failure-summary truncation and host-only
 * target recording are all asserted rather than assumed.
 *
 * Deliberate artifact-security decisions (kept in the builder):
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
import { AUTH_SETUP_PROJECT } from '../configuration/auth.ts';
import {
  browserFromProjectName,
  buildManifest,
  catalogIdFromTags,
  truncateFailureSummary,
  type ManifestRecord,
} from './manifest.ts';

export interface RunManifestReporterOptions {
  outputFile?: string;
}

export default class RunManifestReporter implements Reporter {
  private readonly outputFile: string;
  private records: ManifestRecord[] = [];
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
      failureSummary: truncateFailureSummary(result.error?.message ?? result.errors[0]?.message),
    });
  }

  onEnd(result: FullResult): void {
    const plan = buildRunPlan(qaConfig, TEST_CATALOG);
    const manifest = buildManifest({
      startedAtIso: new Date(this.startedAtMs).toISOString(),
      durationMs: Date.now() - this.startedAtMs,
      expectedTests: this.expectedTests,
      runStatus: result.status,
      configProjects: this.configProjects,
      records: this.records,
      plan,
      artifactPolicy: qaConfig.artifactPolicy,
    });

    try {
      mkdirSync(dirname(this.outputFile), { recursive: true });
      writeFileSync(this.outputFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
      process.stdout.write(
        [
          '',
          `run manifest: ${this.outputFile}`,
          `  environment ${manifest.target.environment} (${manifest.target.safetyClass}) · host ${manifest.target.baseUrlHost} · projects ${manifest.projects.length}`,
          `  totals: ${manifest.totals.passed} passed, ${manifest.totals.failed} failed, ${manifest.totals.timedOut} timed out, ${manifest.totals.skipped} skipped · flaky ${manifest.totals.flaky}`,
          `  setup tasks (not coverage): ${manifest.setup.totals.passed}/${manifest.setup.totals.total}`,
          `  policy exclusions: ${manifest.coverage.excludedByPolicy} · non-automated: ${manifest.coverage.nonAutomated} · policy violations: ${manifest.policyViolations.length}`,
          '',
        ].join('\n'),
      );
    } catch (error) {
      // Never fail a run because the manifest could not be written; report it loudly instead.
      process.stderr.write(`run manifest could not be written to ${this.outputFile}: ${String(error)}\n`);
    }
  }
}