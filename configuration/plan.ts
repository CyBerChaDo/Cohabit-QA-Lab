/**
 * The run planner.
 *
 * Before anything runs, the plan answers: against this environment, with these projects,
 * which catalog entries are eligible, which are excluded, and why. Exclusions are always
 * reported — a test silently skipped for policy reasons is indistinguishable from a test
 * that does not exist, and that ambiguity is how unsafe runs happen.
 */

import type { QaConfig } from './env.ts';
import { evaluateEligibility, summariseRisk, type EligibilityDecision, type RiskSummary } from './risk.ts';
import {
  assertProjectMatrixCoherent,
  enabledProjects,
  executionHostFor,
  type ExecutionHost,
  type ProjectDefinition,
} from './projects.ts';
import { countsTowardTotalCoverage, isAutomated, toRiskProfile, type TestCaseDefinition } from '../test-cases/types.ts';
import { BROWSER_EXECUTION_DECISION } from './projects.ts';
import { AUTH_REUSE_PROJECT_SUFFIX, AUTH_SETUP_PROJECT, canEstablishSession } from './auth.ts';

export interface PlannedTest {
  testCase: TestCaseDefinition;
  decision: EligibilityDecision;
}

export interface RunPlan {
  generatedAt: string;
  environmentName: string;
  safetyClass: string;
  baseUrl: string;
  baseUrlHost: string;
  production: boolean;
  /** Where this run is taking place; decides which projects are eligible at all. */
  executionHost: ExecutionHost;
  projects: ProjectDefinition[];
  /** Projects that only establish session state and produce no test cases. */
  setupProjects: string[];
  /** Execution variants that load session state produced by the setup project. */
  authenticatedVariants: string[];
  planned: PlannedTest[];
  /**
   * Automated entries excluded by eligibility policy. This is the *policy* gap: tests that
   * could have run but must not against this environment (mutating in production, or declared
   * environments that do not include the target).
   */
  excludedByPolicy: PlannedTest[];
  /**
   * Non-automated entries (manual/planned/blocked). Structurally not executable, so they are a
   * *coverage* gap, not a policy decision — kept separate so neither is ever hidden inside the other.
   */
  nonAutomatedCases: TestCaseDefinition[];
  /** Union of the two exclusion kinds, for ordered reporting. */
  excluded: PlannedTest[];
  counts: {
    catalogTotal: number;
    nonRetiredTotal: number;
    automatedTotal: number;
    automatedEligible: number;
    /** Non-retired entries that are not automated (manual/planned/blocked). */
    nonAutomated: number;
    /** Automated entries excluded by eligibility policy for this environment. */
    excludedByPolicy: number;
    enabledProjects: number;
    /** automatedEligible × enabledProjects — an estimate, not a promise about test count. */
    estimatedTestExecutions: number;
  };
  riskSummary: RiskSummary;
  notes: string[];
  warnings: string[];
}

export function buildRunPlan(config: QaConfig, catalog: readonly TestCaseDefinition[]): RunPlan {
  // Fails fast if the matrix contradicts the recorded browser decision (ADR-0001).
  assertProjectMatrixCoherent();

  const planned: PlannedTest[] = [];
  const excludedByPolicy: PlannedTest[] = [];
  const nonAutomatedCases: TestCaseDefinition[] = [];

  for (const testCase of catalog) {
    if (testCase.status === 'retired') continue;
    if (!isAutomated(testCase)) {
      nonAutomatedCases.push(testCase);
      continue;
    }
    const decision = evaluateEligibility(toRiskProfile(testCase), config.environment, config.riskOptions);
    const entry: PlannedTest = { testCase, decision };
    if (decision.eligible) {
      planned.push(entry);
    } else {
      excludedByPolicy.push(entry);
    }
  }

  const executionHost = executionHostFor(config.isCi);
  const projects = enabledProjects(executionHost);
  const automatedEligible = planned.length;
  const excluded: PlannedTest[] = [
    // Non-automated entries carry the same "why not in this run" shape as policy exclusions,
    // but only inside the display union: the buckets themselves stay clean.
    ...nonAutomatedCases.map((testCase): PlannedTest => ({
      testCase,
      decision: {
        eligible: false,
        reason: `status "${testCase.status}" is not automated; this entry has no executable spec`,
      },
    })),
    ...excludedByPolicy,
  ];
  const nonAutomated = nonAutomatedCases.length;

  // Auth reuse is only offered where a session can be established honestly; nowhere else does a
  // storage-state-dependent project exist, so no run can silently depend on unimplemented login.
  // Variants exist for the desktop reference only — the auth-reuse specs assert session plumbing and
  // are not responsive, so a viewport variant would be a redundant project (Phase 3, decision 6).
  // The same filter is applied in playwright.config.ts, so what the banner reports is what runs.
  const authReuseAvailable = canEstablishSession(config);
  const setupProjects = authReuseAvailable ? [AUTH_SETUP_PROJECT] : [];
  const authenticatedVariants = authReuseAvailable
    ? projects
        .filter((project) => project.profile.name === 'desktop')
        .map((project) => `${project.name}${AUTH_REUSE_PROJECT_SUFFIX}`)
    : [];
  const nonRetired = catalog.filter(countsTowardTotalCoverage);
  const notes: string[] = [];

  if (config.environment.safetyClass === 'production') {
    notes.push('Production plan: only read-only checks with no expected side effects can appear here.');
  }
  if (projects.length === 0) {
    notes.push('No projects are enabled; nothing would execute. See configuration/projects.ts.');
  }
  if (executionHost === 'local') {
    const deferred = buildRunPlanDeferralNote();
    if (deferred !== null) notes.push(deferred);
  }

if (authenticatedVariants.length > 0) {
    // The execution estimate assumes an eligible test runs in every enabled browser project. Specs
    // restricted to a particular project break that assumption, so the estimate is labelled and the
    // difference is stated rather than left to be discovered from a surprising test count.
    notes.push(
      'some specs are restricted to particular projects (auth-reuse), so per-project test counts differ ' +
        'from the matrix-based estimate above',
    );
  }

  if (projects.some((project) => project.profile.name !== 'desktop')) {
    // Viewport projects run responsive specs only (decision 6), so allowed tests are NOT multiplied
    // by every profile. The estimate above is deliberately upper-bound; the real count is available
    // from the configured matrix in playwright.config.ts, which applies the same rule.
    notes.push(
      `viewport projects run responsive specs only (decision 6): total executions are well below the ` +
        `matrix-based estimate (${String(projects.length)} enabled projects, one of which runs the full suite)`,
    );
  }

  if (setupProjects.length > 0) {
    notes.push(
      `auth reuse is available for this environment: ${setupProjects.join(', ')} establishes session state and ` +
        `${authenticatedVariants.join(', ')} are the only projects that load it (deliberate, never ambient) — ` +
        'harness-owned placeholder state, not Cohabit authentication',
    );
  }

  const riskSummary = summariseRisk(planned.map((entry) => toRiskProfile(entry.testCase)));

  return {
    generatedAt: new Date().toISOString(),
    environmentName: config.environmentName,
    safetyClass: config.environment.safetyClass,
    baseUrl: config.baseUrl,
    baseUrlHost: config.baseUrlHost,
    production: config.environment.safetyClass === 'production',
    executionHost,
    projects,
    setupProjects,
    authenticatedVariants,
    planned,
    excludedByPolicy,
    nonAutomatedCases,
    excluded,
    counts: {
      catalogTotal: catalog.length,
      nonRetiredTotal: nonRetired.length,
      automatedTotal: catalog.filter(isAutomated).length,
      automatedEligible,
      nonAutomated,
      excludedByPolicy: excludedByPolicy.length,
      enabledProjects: projects.length,
      estimatedTestExecutions: automatedEligible * projects.length,
    },
    riskSummary,
    notes,
    warnings: config.warnings,
  };
}

/**
 * Invariant, not a warning: if we are pointed at production and anything in the plan can
 * mutate, the run is aborted before a browser starts.
 */
export function assertRunPlanIsSafe(plan: RunPlan): void {
  if (!plan.production) return;
  const offenders = plan.planned.filter(
    (entry) =>
      entry.testCase.riskClass !== 'read-only' || entry.testCase.expectedSideEffects !== 'none' || !entry.testCase.productionSafe,
  );
  if (offenders.length > 0) {
    const detail = offenders
      .map((entry) => `${entry.testCase.id} (riskClass=${entry.testCase.riskClass}, sideEffects=${entry.testCase.expectedSideEffects})`)
      .join('; ');
    throw new Error(
      `PRODUCTION SAFETY VIOLATION: run aborted before launch. ${offenders.length} ineligible test(s) present in a production plan: ${detail}`,
    );
  }
}

function buildRunPlanDeferralNote(): string | null {
  const locallyDeferred = BROWSER_EXECUTION_DECISION.remoteBrowsers
    .filter((browser) => !BROWSER_EXECUTION_DECISION.localBrowsers.includes(browser))
    .join(', ');
  if (locallyDeferred === '') return null;
  return (
    `${locallyDeferred} execute in the remote/CI environment only (ADR-0001); ` +
    'cross-browser coverage is therefore not verified by local runs'
  );
}
