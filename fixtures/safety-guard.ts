/**
 * Runtime policy guard (pure logic, wired in by fixtures/test.ts).
 *
 * This is the last of the three enforcement layers. Static verification and run planning
 * should already have prevented an ineligible test from reaching execution; this layer exists
 * because "should have" is not a guarantee, and the consequence of being wrong here is a
 * mutating test hitting production.
 *
 * A violation is reported as a test failure, never as a silent skip: a skip hides the defect.
 */

import { evaluateEligibility } from '../configuration/risk.ts';
import type { QaConfig } from '../configuration/env.ts';
import { findTestCase } from '../test-cases/index.ts';
import { toRiskProfile, type TestCaseDefinition } from '../test-cases/types.ts';
import { TEST_ID_PATTERN } from '../test-cases/domains.ts';

export interface GuardInput {
  title: string;
  file: string;
  tags: readonly string[];
}

export interface GuardResult {
  testCase: TestCaseDefinition;
}

export class PolicyViolationError extends Error {
  override readonly name = 'PolicyViolationError';
}

/**
 * Extracts the catalog ID a spec declares through its tags.
 *
 * Exactly one ID tag is required. Zero means the test has no stable identity and would be
 * invisible to coverage reporting; more than one means the test claims two identities, which
 * makes its results ambiguous.
 */
export function extractCatalogId(tags: readonly string[]): string | null {
  const candidates = tags
    .map((tag) => (tag.startsWith('@') ? tag.slice(1) : tag))
    .filter((tag) => TEST_ID_PATTERN.test(tag));
  if (candidates.length === 0) return null;
  if (candidates.length > 1) {
    throw new PolicyViolationError(
      `test declares ${candidates.length} catalog IDs (${candidates.join(', ')}); exactly one is required`,
    );
  }
  return candidates[0] ?? null;
}

export function assertTestIsEligible(input: GuardInput, config: QaConfig): GuardResult {
  const id = extractCatalogId(input.tags);

  if (id === null) {
    throw new PolicyViolationError(
      `test "${input.title}" (${input.file}) declares no catalog ID tag. ` +
        'Add the catalog ID as a tag, e.g. test("…", { tag: "@INFRA-001" }, …).',
    );
  }

  const testCase = findTestCase(id);
  if (testCase === null) {
    throw new PolicyViolationError(
      `test "${input.title}" (${input.file}) is tagged ${id}, which is not present in the catalog`,
    );
  }

  if (testCase.status !== 'automated') {
    throw new PolicyViolationError(
      `test "${input.title}" is tagged ${id}, but that catalog entry has status "${testCase.status}" and must not have an executable spec`,
    );
  }

  const decision = evaluateEligibility(toRiskProfile(testCase), config.environment, config.riskOptions);
  if (!decision.eligible) {
    throw new PolicyViolationError(
      `POLICY VIOLATION: ${id} is not eligible against environment "${config.environmentName}" — ${decision.reason}. ` +
        'This test must not run here; the run is stopped rather than the test skipped.',
    );
  }

  return { testCase };
}
