/**
 * The run planner.
 *
 * Before anything runs, the plan answers: against this environment, with these projects,
 * which catalog entries are eligible, which are excluded, and why. Exclusions are always
 * reported — a test silently skipped for policy reasons is indistinguishable from a test
 * that does not exist, and that ambiguity is how unsafe runs happen.
 */

import type { QaConfig } from './env.ts';
import { evaluateEligibility, summariseRisk, type EligibilityDecision, type RiskProfile, type RiskSummary } from './risk.ts';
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
  excluded: PlannedTest[];
  counts: {
    catalogTotal: number;
    nonRetiredTotal: number;
    automatedTotal: number;
    automatedEligible: number;
    nonAutomated: number;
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
  const excluded: PlannedTest[] = [];

  for (const testCase of catalog) {
    if (testCase.status === 'retired') continue;
    const decision = evaluateEligibility(toRiskProfile(testCase), config.environment, config.riskOptions);
    const entry: PlannedTest = { testCase, decision };
    if (decision.eligible && isAutomated(testCase)) {
      planned.push(entry);
    } else {
      excluded.push(entry);
    }
  }

  const executionHost = executionHostFor(config.isCi);
  const projects = enabledProjects(executionHost);
  const automatedEligible = planned.length;

  // Auth reuse is only offered where a session can be established honestly; nowhere else does a
  // storage-state-dependent project exist, so no run can silently depend on unimplemented login.
  const authReuseAvailable = canEstablishSession(config);
  const setupProjects = authReuseAvailable ? [AUTH_SETUP_PROJECT] : [];
  const authenticatedVariants = authReuseAvailable
    ? projects.map((project) => `${project.name}${AUTH_REUSE_PROJECT_SUFFIX}`)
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
    // restricted to a specific project break that assumption, so the estimate is labelled and the
    // difference is stated rather than left to be discovered from a surprising test count.
    notes.push(
      'some specs are restricted to particular projects (auth-reuse), so per-project test counts differ ' +
        'from the matrix-based estimate above',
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
    excluded,
    counts: {
      catalogTotal: catalog.length,
      nonRetiredTotal: nonRetired.length,
      automatedTotal: catalog.filter(isAutomated).length,
      automatedEligible,
      nonAutomated: catalog.filter((testCase) => !isAutomated(testCase)).length,
      excludedByPolicy: excluded.length,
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

export function describeProfiles(profiles: readonly RiskProfile[]): string {
  const summary = summariseRisk(profiles);
  return `read-only ${summary.readOnly} | mutating ${summary.mutating} | destructive ${summary.destructive}`;
}
