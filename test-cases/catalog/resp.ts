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
  {
    id: 'RESP-002',
    title: 'The canonical placeholder state renders consistently across every viewport profile',
    feature: 'RESP',
    category: 'responsive',
    priority: 'P3',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The QA Lab placeholder server is running.',
      'Reference snapshots exist for every enabled viewport profile and have been operator-reviewed.',
    ],
    dataRequirements: [
      'None beyond the committed reference images. The canonical state is the placeholder default (viewport label, no interaction).',
    ],
    steps: [
      'Navigate to the placeholder page under each enabled viewport profile.',
      'Assert the rendered viewport state matches the committed reference snapshot for that profile within threshold.',
    ],
    expected:
      'The canonical placeholder state matches its committed, operator-reviewed reference snapshot at every viewport profile in the matrix, within the measured pixel threshold. Responsive regressions that alter layout without breaking assertions are flagged with -diff.png evidence.',
    tags: ['responsive', 'read-only', 'matrix', '@phase9'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/RESP-002.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Named RESP-002.spec.ts so the existing project-routing convention (non-desktop projects run only RESP-*.spec.ts) gives it all seven viewport profiles; desktop runs it as one of the full-suite desktop projects. Uses Playwright-native toHaveScreenshot with the same measured thresholds as VISUAL-002. Reference PNGs committed under *-snapshots/; runtime mismatches stay gitignored A2 evidence. Not productionSafe.',
  },
];