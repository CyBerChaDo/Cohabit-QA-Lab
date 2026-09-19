/**
 * The test-case model.
 *
 * The catalog is the source of truth for *intended* coverage — including tests that are not
 * automated, not yet runnable, or deliberately retired. Keeping those in the same structure as
 * automated tests is what makes total QA coverage measurable separately from automation
 * coverage; a spec file can only ever describe what has already been automated.
 *
 * Nothing here is Cohabit-specific knowledge. Fields that depend on Cohabit (roles, routes,
 * APIs) stay generic until that information is supplied.
 *
 * CONVENTION: one test case per spec file. A spec binds exactly one catalog ID through its tags, which
 * keeps every ID traceable to exactly one file and makes the catalog's `specPath` unambiguous. The
 * verifier enforces this.
 */

import type { RiskClass, RiskProfile, SideEffect } from '../configuration/risk.ts';
import type { EnvironmentName } from '../configuration/environments.ts';

/** Lifecycle state of a catalog entry. Only `automated` entries have an executable spec. */
export type TestStatus = 'automated' | 'manual' | 'planned' | 'blocked' | 'retired';

export type TestCategory =
  | 'smoke'
  | 'functional'
  | 'regression'
  | 'responsive'
  | 'accessibility'
  | 'authentication'
  | 'authorization'
  | 'security'
  | 'error-handling'
  | 'integration'
  | 'api'
  | 'performance'
  | 'reliability'
  | 'visual'
  | 'exploratory'
  | 'network';

/** Run cadence and urgency — deliberately independent of severity. */
export type Priority = 'P1' | 'P2' | 'P3' | 'P4';

/** User harm if the behaviour breaks. A property of the failure, not of the scheduling. */
export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO';

/**
 * Whether a test belongs in the growing regression set.
 * Roadmap-reserved: not yet consumed by the planner; kept as catalog metadata for the
 * regression-set build-out (regression/LAB-002 in the roadmap) rather than removed.
 */
export type RegressionStatus = 'active' | 'candidate' | 'excluded';

export interface TestCaseDefinition {
  /** Stable identity, independent of file location: <DOMAIN>-<NNN>. Never reused. */
  id: string;
  title: string;
  /** Domain code from test-cases/domains.ts. */
  feature: string;
  category: TestCategory;
  priority: Priority;
  severity: Severity;
  /**
   * Roles the test concerns. Free-form on purpose: Cohabit's role model has not been supplied,
   * and inventing one here would be a fabricated contract.
   */
  roles: readonly string[];
  /** Environments this test is *intended* to run against. Eligibility is still policy-checked. */
  environments: readonly EnvironmentName[];
  preconditions: readonly string[];
  dataRequirements: readonly string[];
  steps: readonly string[];
  expected: string;
  tags: readonly string[];
  status: TestStatus;
  regression: RegressionStatus;

  /** Mutation classification — drives production safety. */
  riskClass: RiskClass;
  productionSafe: boolean;
  expectedSideEffects: SideEffect;

  /** Required when status is 'automated'; must be null otherwise. */
  specPath: string | null;
  /** Required when status is 'blocked'. */
  blockedReason: string | null;
  /** Required when status is 'retired'. */
  retiredReason: string | null;
  notes: string | null;
}

/** Projects the catalog entry down to the fields the risk engine needs. */
export function toRiskProfile(testCase: TestCaseDefinition): RiskProfile {
  return {
    id: testCase.id,
    riskClass: testCase.riskClass,
    productionSafe: testCase.productionSafe,
    expectedSideEffects: testCase.expectedSideEffects,
    environments: testCase.environments,
  };
}

/** True when this entry is expected to have an executable spec. */
export function isAutomated(testCase: TestCaseDefinition): boolean {
  return testCase.status === 'automated';
}

/** Counted in total QA coverage: everything the QA system claims responsibility for. */
export function countsTowardTotalCoverage(testCase: TestCaseDefinition): boolean {
  return testCase.status !== 'retired';
}
