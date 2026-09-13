/**
 * Catalog entries for the INFRA domain — the QA Lab's own harness.
 *
 * These tests describe the test system, not Cohabit. They exist so that a green run means
 * something: if the harness cannot page, act and assert faithfully, no other result can be
 * trusted. Their severity is LOW by design — severity measures user harm, and a broken
 * harness harms no Cohabit user. Their priority is P1 because they must run constantly for
 * every other result to be meaningful. That gap between severity and priority is exactly why
 * the two axes are modelled separately.
 */

import type { TestCaseDefinition } from '../types.ts';

export const infraCases: readonly TestCaseDefinition[] = [
  {
    id: 'INFRA-001',
    title: 'Harness can page, interact and assert against a local page',
    feature: 'INFRA',
    category: 'smoke',
    priority: 'P1',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The QA Lab placeholder server is running (started automatically by the Playwright webServer setting).',
    ],
    dataRequirements: ['None. The placeholder page is repository-owned harness furniture and contains no Cohabit data.'],
    steps: [
      'Navigate to the placeholder page on the local origin.',
      'Assert the page heading is visible.',
      'Click the "Toggle details" control.',
      'Assert the revealed text is visible.',
      'Assert the browser context starts with no QA storage markers left by a previous run.',
    ],
    expected:
      'The heading and interaction behave as described, and the browser context is clean at the start of the test, proving per-test isolation.',
    tags: ['smoke', 'infra', 'read-only'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/INFRA-001.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Not productionSafe: this verifies the harness, so it has no meaning against the real system and must never be part of a production run plan.',
  },
];
