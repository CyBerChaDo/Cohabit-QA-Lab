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
import { enabledProjects, type ProjectDefinition } from './projects.ts';
import { countsTowardTotalCoverage, isAutomated, toRiskProfile, type TestCaseDefinition } from '../test-cases/types.ts';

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
  projects: ProjectDefinition[];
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

  const projects = enabledProjects();
  const automatedEligible = planned.length;
  const nonRetired = catalog.filter(countsTowardTotalCoverage);
  const notes: string[] = [];

  if (config.environment.safetyClass === 'production') {
    notes.push('Production plan: only read-only checks with no expected side effects can appear here.');
  }
  if (projects.length === 0) {
    notes.push('No projects are enabled; nothing would execute. See configuration/projects.ts.');
  }

  const riskSummary = summariseRisk(planned.map((entry) => toRiskProfile(entry.testCase)));

  return {
    generatedAt: new Date().toISOString(),
    environmentName: config.environmentName,
    safetyClass: config.environment.safetyClass,
    baseUrl: config.baseUrl,
    baseUrlHost: config.baseUrlHost,
    production: config.environment.safetyClass === 'production',
    projects,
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

export function describeProfiles(profiles: readonly RiskProfile[]): string {
  const summary = summariseRisk(profiles);
  return `read-only ${summary.readOnly} | mutating ${summary.mutating} | destructive ${summary.destructive}`;
}
