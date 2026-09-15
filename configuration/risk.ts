/**
 * Risk classification and the production safety rule.
 *
 * The core rule this file exists to enforce:
 *
 *   Automated tests must NEVER mutate production. There is no override for this.
 *
 * A second, structural rule is enforced alongside it: a test may only run against
 * environments it declares (the catalog `environments` field). A check written and
 * reviewed for `local` cannot silently run against another environment, and a
 * production-eligible check must explicitly declare `production`.
 *
 * Any test that can create, edit or delete data, send messages, trigger notifications,
 * change permissions, create subscriptions, initiate payments, change listings or
 * profiles, perform moderation actions, or otherwise cause a persistent side effect is
 * classified `mutating` or `destructive`, and is structurally ineligible to run when the
 * resolved environment is production.
 *
 * Enforcement is layered, and no layer is a warning:
 *   1. static   — scripts/verify-catalog.ts refuses to accept a catalog that marks a
 *                 non-read-only test as production-eligible;
 *   2. planning — configuration/plan.ts removes ineligible tests from a production run
 *                 plan and reports which were excluded and why;
 *   3. runtime  — fixtures/test.ts guards every executing test against the resolved
 *                 environment and fails hard on a violation.
 */

import type { EnvironmentDefinition, EnvironmentName } from './environments.ts';

export type RiskClass = 'read-only' | 'mutating' | 'destructive';

/**
 * Persistence of the side effect a test can produce. `none` is the only value permitted
 * in production.
 */
export type SideEffect =
  | 'none'
  | 'created'
  | 'modified'
  | 'deleted'
  | 'message-sent'
  | 'notified'
  | 'permission-change'
  | 'subscription'
  | 'payment'
  | 'moderation'
  | 'other-persistent';

/**
 * The enumerated mutation surface from the safety policy. This list is the definition of
 * "mutating" for this project; a test that can do any of these is not production-eligible.
 */
export const PRODUCTION_FORBIDDEN_EFFECTS: readonly SideEffect[] = [
  'created',
  'modified',
  'deleted',
  'message-sent',
  'notified',
  'permission-change',
  'subscription',
  'payment',
  'moderation',
  'other-persistent',
];

export interface RiskProfile {
  id: string;
  riskClass: RiskClass;
  productionSafe: boolean;
  expectedSideEffects: SideEffect;
  /**
   * The environments the test is written and reviewed to run against, transcribed from
   * the catalog `environments` field. Eligibility refuses to run a test against any
   * environment outside this declared set, so a test that is only correct against
   * `local` can never quietly run against another environment.
   */
  environments: readonly EnvironmentName[];
}

export interface EligibilityDecision {
  eligible: boolean;
  /** Always populated, so exclusions are explained rather than silent. */
  reason: string;
}

export interface EligibilityOptions {
  /** Set from COHABIT_ALLOW_DESTRUCTIVE; has no effect in production. */
  allowDestructive: boolean;
}

/**
 * Single decision point for "may this test run against this environment?".
 * Both the planner and the runtime guard call this, so they can never disagree.
 */
export function evaluateEligibility(
  profile: RiskProfile,
  environment: EnvironmentDefinition,
  options: EligibilityOptions,
): EligibilityDecision {
  if (environment.safetyClass === 'production') {
    if (profile.riskClass !== 'read-only') {
      return {
        eligible: false,
        reason: `riskClass "${profile.riskClass}" is forbidden in production; automated tests never mutate production`,
      };
    }
    if (profile.expectedSideEffects !== 'none') {
      return {
        eligible: false,
        reason: `expectedSideEffects "${profile.expectedSideEffects}" is forbidden in production`,
      };
    }
    if (!profile.productionSafe) {
      return {
        eligible: false,
        reason: 'not classified productionSafe; only explicitly reviewed read-only checks may run against production',
      };
    }
    if (!profile.environments.includes('production')) {
      return {
        eligible: false,
        reason: `production is not among declared environments [${profile.environments.join(', ')}]`,
      };
    }
    return { eligible: true, reason: 'read-only, no expected side effects, explicitly productionSafe' };
  }

  if (!profile.environments.includes(environment.name)) {
    return {
      eligible: false,
      reason: `environment "${environment.name}" is not among declared environments [${profile.environments.join(', ')}]`,
    };
  }

  if (profile.riskClass === 'destructive' && !options.allowDestructive) {
    return {
      eligible: false,
      reason:
        'destructive tests require COHABIT_ALLOW_DESTRUCTIVE=true in a mutable environment (destructive tests are never production-eligible)',
    };
  }

  return { eligible: true, reason: 'mutable environment; risk class permitted' };
}

export interface RiskSummary {
  readOnly: number;
  mutating: number;
  destructive: number;
}

export function summariseRisk(profiles: readonly RiskProfile[]): RiskSummary {
  return {
    readOnly: profiles.filter((p) => p.riskClass === 'read-only').length,
    mutating: profiles.filter((p) => p.riskClass === 'mutating').length,
    destructive: profiles.filter((p) => p.riskClass === 'destructive').length,
  };
}

/**
 * Invariant checked by the verifier and the planner: a production-eligible test cannot
 * carry a mutation surface. Throws rather than warns.
 */
export function assertProductionEligibilityIsSafe(profiles: readonly RiskProfile[]): void {
  const violations = profiles.filter(
    (p) =>
      p.productionSafe &&
      (p.riskClass !== 'read-only' || p.expectedSideEffects !== 'none' || !p.environments.includes('production')),
  );
  if (violations.length > 0) {
    const detail = violations
      .map(
        (v) =>
          `${v.id} (riskClass=${v.riskClass}, expectedSideEffects=${v.expectedSideEffects}, declared=[${v.environments.join(', ')}])`,
      )
      .join('; ');
    throw new Error(
      `productionSafe requires read-only with no side effects and an explicit production declaration, violated by: ${detail}`,
    );
  }
}
