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
 *
 * EVIDENCE LINKAGE AND ENFORCEMENT
 *
 * A failure with no pointer to its own artifacts is expensive to triage, so each record now carries
 * the artifacts-root-relative paths of the evidence this run actually produced (reporting/evidence.ts),
 * and the summary states plainly when nothing was retained and why. Paths are always relative and
 * always inside the artifacts root: absolute machine paths never enter a shareable manifest.
 *
 * The same module decides what may exist here at all. Playwright writes an `error-context.md`
 * (DOM snapshot, A2) for every failure regardless of the artifact policy, so a restricted
 * environment would otherwise leave A2 evidence on disk and in the failure-evidence upload path.
 * Anything this environment's policy forbids is therefore removed at the end of the run and named
 * in the summary, so the restriction is enforced rather than intended.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ARTIFACTS_ROOT } from '../configuration/artifacts.ts';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import { qaConfig } from '../configuration/env.ts';
import { buildRunPlan } from '../configuration/plan.ts';
import { TEST_CATALOG } from '../test-cases/index.ts';
import { AUTH_SETUP_PROJECT } from '../configuration/auth.ts';
import {
  browserFromProjectName,
  buildManifest,
  catalogIdFromTags,
  findRunCompletenessDefect,
  findRunCoverageDefect,
  truncateFailureSummary,
  classifyFailure,
  readGitCommit,
  type ManifestRecord,
} from './manifest.ts';
import { recordRunToHistory } from './history-boundary.ts';
import { permittedEvidenceClasses, removeForbiddenEvidence, selectEvidence } from './evidence.ts';

export interface RunManifestReporterOptions {
  outputFile?: string;
}

export default class RunManifestReporter implements Reporter {
  private readonly outputFile: string;
  private records: ManifestRecord[] = [];
  private startedAtMs = 0;
  private expectedTests = 0;
  private configProjects: string[] = [];
  /** Absolute paths of evidence the current environment's artifact policy forbids. */
  private forbiddenEvidence: string[] = [];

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

    // What this run actually produced, split by what this environment may keep. Absolute paths never
    // reach the manifest: `retained` is artifacts-root-relative and POSIX-shaped.
    const evidence = selectEvidence(result.attachments, qaConfig.artifactPolicy, ARTIFACTS_ROOT);
    this.forbiddenEvidence.push(...evidence.forbidden);

    const record: ManifestRecord = {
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
      evidencePaths: evidence.retained,
    };
    record.failureClass = classifyFailure(record);
    this.records.push(record);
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
      gitCommit: readGitCommit(),
      runId: qaConfig.runId,
    });
    try {
      recordRunToHistory(manifest);
    } catch (error) {
      // A corrupt store must not be written into; report it loudly instead of failing the run.
      process.stderr.write(`run manifest could not be recorded to the history store: ${String(error)}\n`);
    }

    // Enforcement first: evidence this environment forbids must not survive the run, even if the
    // manifest below cannot be written. The removal names what it deleted rather than doing it quietly.
    let removedEvidence: string[] = [];
    try {
      removedEvidence = removeForbiddenEvidence(this.forbiddenEvidence, ARTIFACTS_ROOT);
    } catch (error) {
      process.stderr.write(
        `evidence this environment forbids could not be removed (${this.forbiddenEvidence.length} path(s)): ${String(error)}\n`,
      );
    }

    const failures = manifest.tests.filter(
      (record) => record.outcome === 'failed' || record.outcome === 'timedOut',
    );
    const failuresWithEvidence = failures.filter((record) => (record.evidencePaths ?? []).length > 0);
    const permitted = permittedEvidenceClasses(qaConfig.artifactPolicy);
    const completenessDefect = findRunCompletenessDefect(manifest);
    const coverageDefect = findRunCoverageDefect(manifest);

    try {
      mkdirSync(dirname(this.outputFile), { recursive: true });
      writeFileSync(this.outputFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
      const lines = [
        '',
        `run manifest: ${this.outputFile}`,
        `  environment ${manifest.target.environment} (${manifest.target.safetyClass}) · host ${manifest.target.baseUrlHost} · projects ${manifest.projects.length}`,
        `  totals: ${manifest.totals.passed} passed, ${manifest.totals.failed} failed, ${manifest.totals.timedOut} timed out, ${manifest.totals.skipped} skipped · flaky ${manifest.totals.flaky}`,
        `  setup tasks (not coverage): ${manifest.setup.totals.passed}/${manifest.setup.totals.total}`,
        `  policy exclusions: ${manifest.coverage.excludedByPolicy} · non-automated: ${manifest.coverage.nonAutomated} · policy violations: ${manifest.policyViolations.length}`,
      ];
      if (completenessDefect !== null) {
        lines.push(`  ${completenessDefect}`);
      }
      if (coverageDefect !== null) {
        lines.push(`  ${coverageDefect}`);
      }
      if (failures.length > 0) {
        lines.push(
          `  failure evidence: ${failuresWithEvidence.length}/${failures.length} failing test(s) have a recorded artifact path`,
        );
        for (const record of failuresWithEvidence) {
          lines.push(`    ${record.catalogId ?? record.title}: ${(record.evidencePaths ?? []).join(', ')}`);
        }
        if (failuresWithEvidence.length === 0) {
          // Absence is stated, not left to be inferred from an empty list.
          lines.push(
            `    none retained — policy "${qaConfig.artifactPolicy.name}" collects only: ${permitted.join(', ')}`,
          );
        }
      }
      if (removedEvidence.length > 0) {
        lines.push(
          `  evidence removed by policy: ${removedEvidence.length} file(s) forbidden by "${qaConfig.artifactPolicy.name}" were deleted`,
        );
        for (const path of removedEvidence) lines.push(`    ${path}`);
      }
      lines.push('');
      process.stdout.write(lines.join('\n'));
    } catch (error) {
      // Never fail a run because the manifest could not be written; report it loudly instead.
      process.stderr.write(`run manifest could not be written to ${this.outputFile}: ${String(error)}\n`);
    }
  }
}