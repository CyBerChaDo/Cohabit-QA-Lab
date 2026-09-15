/**
 * Catalog entries for the RESP domain — responsive behaviour.
 *
 * The viewport matrix is configuration, not test logic, and the matrix that is enabled today is a
 * single desktop profile. What can be proven before the matrix expands is that an injected
 * viewport actually reaches the page: if that link ever broke, the responsive suite would be
 * validated against nothing while still passing. This entry pins that link, profile-agnostically.
 */

import type { TestCaseDefinition } from '../types.ts';

export const respCases: readonly TestCaseDefinition[] = [
  {
    id: 'RESP-001',
    title: 'An injected viewport profile reaches the page',
    feature: 'RESP',
    category: 'responsive',
    priority: 'P3',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: ['The QA Lab placeholder server is running.'],
    dataRequirements: ['None.'],
    steps: [
      'Navigate to the placeholder page, which reports its own viewport in a status region.',
      'Read the viewport the project injected via page.viewportSize().',
      'Assert the page-reported viewport matches the injected viewport exactly.',
    ],
    expected:
      'The asserted viewport profile is what the page actually renders at, so the future responsive matrix measures real layout behaviour rather than a disconnected configuration value.',
    tags: ['responsive', 'read-only', 'matrix'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/RESP-001.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Profile-agnostic on purpose: the same assertion must hold under every viewport profile the matrix introduces. The matrix itself expands in Phase 3.',
  },
];