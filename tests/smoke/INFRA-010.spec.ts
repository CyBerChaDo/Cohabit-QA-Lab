/**
 * INFRA-010 — eligibility enforces declared environments and the explicit production declaration.
 *
 * The catalog `environments` field is not metadata: it is what the planner and the runtime guard
 * enforce. This adversarial pure-logic test pins every direction of that contract:
 *
 *   - a check declared for local is eligible only for local, and the refusal reason names the
 *     declared environments rather than being a generic "not allowed";
 *   - a production-safe read-only check declared for all five environments is eligible everywhere,
 *     including production;
 *   - nothing is production-eligible without an explicit `production` declaration
 *     (assertProductionEligibilityIsSafe rejects implicit production in both directions), and a
 *     mutating profile is never safe no matter what it declares or what environments it lists;
 *   - destructive checks are refused in production outright and require COHABIT_ALLOW_DESTRUCTIVE
 *     in a mutable environment;
 *   - toRiskProfile carries the catalog environments, so the verifier, the planner and the runtime
 *     guard all consume the same set.
 *
 * Pure logic — no browser needed, like INFRA-006.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  assertProductionEligibilityIsSafe,
  evaluateEligibility,
  type RiskProfile,
} from '../../configuration/risk.ts';
import { ENVIRONMENTS, ENVIRONMENT_NAMES } from '../../configuration/environments.ts';
import { toRiskProfile, type TestCaseDefinition } from '../../test-cases/types.ts';

const OPTIONS = { allowDestructive: false };

/** Fabricated ID label; the verifier only binds literal "@..." tags, so these never look like real IDs. */
function label(seed: number): string {
  return `FABRICATED-${seed.toString().padStart(3, '0')}`;
}

test(
  'eligibility refuses environments outside the declared set, in both the production and mutable branches',
  { tag: ['@INFRA-010', '@smoke', '@read-only', '@eligibility', '@phase15'] },
  async () => {
    const localOnly: RiskProfile = {
      id: label(1),
      riskClass: 'read-only',
      productionSafe: false,
      expectedSideEffects: 'none',
      environments: ['local'],
    };

    // Local is the only declared environment, so it is the only one that may run it.
    expect(evaluateEligibility(localOnly, ENVIRONMENTS.local, OPTIONS).eligible).toBe(true);

    // Every mutable environment refuses, and the reason names the declared environments specifically.
    for (const name of ENVIRONMENT_NAMES.filter((candidate) => candidate !== 'local' && candidate !== 'production')) {
      const decision = evaluateEligibility(localOnly, ENVIRONMENTS[name], OPTIONS);
      expect(decision.eligible, `${name} must refuse a local-only check`).toBe(false);
      expect(decision.reason).toContain('declared environments');
      expect(decision.reason).toContain('local');
    }

    // Production refuses with its own, equally specific reason: this profile is not productionSafe.
    const productionRefusal = evaluateEligibility(localOnly, ENVIRONMENTS.production, OPTIONS);
    expect(productionRefusal.eligible).toBe(false);
    expect(productionRefusal.reason).toContain('productionSafe');

    // Production also enforces the declared set: a productionSafe profile that does not declare
    // production is refused, and that refusal names the declared environments.
    const productionSafeLocalOnly: RiskProfile = { ...localOnly, productionSafe: true };
    const productionSetRefusal = evaluateEligibility(productionSafeLocalOnly, ENVIRONMENTS.production, OPTIONS);
    expect(productionSetRefusal.eligible).toBe(false);
    expect(productionSetRefusal.reason).toContain('declared environments');
    expect(productionSetRefusal.reason).toContain('local');

    // A production-safe read-only check declared for all five environments is eligible everywhere,
    // including production — the explicit declaration is what makes it legal.
    const everywhere: RiskProfile = {
      id: label(2),
      riskClass: 'read-only',
      productionSafe: true,
      expectedSideEffects: 'none',
      environments: [...ENVIRONMENT_NAMES],
    };
    for (const name of ENVIRONMENT_NAMES) {
      expect(evaluateEligibility(everywhere, ENVIRONMENTS[name], OPTIONS).eligible, name).toBe(true);
    }

    // Declaring production is not enough on its own: an unreviewed check still cannot run there.
    const declaredNotSafe: RiskProfile = {
      ...localOnly,
      environments: ['local', 'production'],
    };
    expect(evaluateEligibility(declaredNotSafe, ENVIRONMENTS.production, OPTIONS).eligible).toBe(false);
  },
);

test(
  'the verifier invariant rejects implicit production and mutating productionSafe profiles',
  { tag: ['@INFRA-010', '@smoke', '@read-only', '@eligibility', '@phase15'] },
  async () => {
    // productionSafe without a production declaration is a structural lie: rejected by the verifier.
    const safeLocalOnly = (): RiskProfile => ({
      id: label(3),
      riskClass: 'read-only',
      productionSafe: true,
      expectedSideEffects: 'none',
      environments: ['local'],
    });
    expect(() => assertProductionEligibilityIsSafe([safeLocalOnly()]), 'productionSafe without production declaration').toThrow(
      /production declaration/,
    );

    // A mutating profile is never safe: the mutating class alone is rejected regardless of the
    // declared side effects or the environments it lists.
    const mutatingSafe: RiskProfile = {
      id: label(4),
      riskClass: 'mutating',
      productionSafe: true,
      expectedSideEffects: 'none',
      environments: ['local', 'production'],
    };
    expect(
      () => assertProductionEligibilityIsSafe([mutatingSafe]),
      'mutating productionSafe must be rejected',
    ).toThrow(/read-only/);

    // The well-formed production-safe profile passes the verifier invariant.
    const correct: RiskProfile = {
      id: label(5),
      riskClass: 'read-only',
      productionSafe: true,
      expectedSideEffects: 'none',
      environments: [...ENVIRONMENT_NAMES],
    };
    expect(() => assertProductionEligibilityIsSafe([correct])).not.toThrow();
  },
);

test(
  'mutation class refuses production outright and destructive requires the allow flag in mutable environments',
  { tag: ['@INFRA-010', '@smoke', '@read-only', '@eligibility', '@phase15'] },
  async () => {
    const mutating: RiskProfile = {
      id: label(6),
      riskClass: 'mutating',
      productionSafe: true,
      expectedSideEffects: 'modified',
      environments: [...ENVIRONMENT_NAMES],
    };
    const productionDecision = evaluateEligibility(mutating, ENVIRONMENTS.production, OPTIONS);
    expect(productionDecision.eligible, 'mutating checks never run in production').toBe(false);
    expect(productionDecision.reason).toContain('forbidden in production');

    const destructive: RiskProfile = {
      id: label(7),
      riskClass: 'destructive',
      productionSafe: false,
      expectedSideEffects: 'deleted',
      environments: ['local'],
    };
    // Mutable environment without the flag: refused.
    expect(evaluateEligibility(destructive, ENVIRONMENTS.local, OPTIONS).eligible).toBe(false);
    // Mutable environment with the flag: permitted (production is structurally unreachable for it).
    expect(evaluateEligibility(destructive, ENVIRONMENTS.local, { allowDestructive: true }).eligible).toBe(true);
    // Production refuses destructive even with the allow flag: the flag has no effect there.
    expect(
      evaluateEligibility({ ...destructive, environments: ['local', 'production'] }, ENVIRONMENTS.production, {
        allowDestructive: true,
      }).eligible,
    ).toBe(false);
  },
);

test(
  'toRiskProfile carries the catalog environments into the risk engine',
  { tag: ['@INFRA-010', '@smoke', '@read-only', '@eligibility', '@phase15'] },
  async () => {
    const fabricated: TestCaseDefinition = {
      id: 'INFRA-010',
      title: 'fabricated entry for the environment-carrying contract',
      feature: 'INFRA',
      category: 'smoke',
      priority: 'P2',
      severity: 'LOW',
      roles: [],
      environments: ['local'],
      preconditions: [],
      dataRequirements: [],
      steps: ['No-op.'],
      expected: 'No-op.',
      tags: ['smoke'],
      status: 'automated',
      regression: 'active',
      riskClass: 'read-only',
      productionSafe: false,
      expectedSideEffects: 'none',
      specPath: 'tests/smoke/INFRA-010.spec.ts',
      blockedReason: null,
      retiredReason: null,
      notes: null,
    };

    const profile = toRiskProfile(fabricated);
    expect(profile.environments).toEqual(['local']);

    // The profile the planner/verifier consume is exactly what the runtime guard checks against:
    // eligibility for this profile and the catalog entry agree. Only local permits it, and the
    // catalog copy is the one that would be refused anywhere else.
    for (const name of ENVIRONMENT_NAMES) {
      const decision = evaluateEligibility(profile, ENVIRONMENTS[name], OPTIONS);
      expect(decision.eligible, name).toBe(name === 'local');
    }
  },
);