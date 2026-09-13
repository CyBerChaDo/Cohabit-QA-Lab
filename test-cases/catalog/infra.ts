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
      'Assert no session cookie or session storage marker is present, since this project does not opt into auth reuse.',
    ],
    expected:
      'The heading and interaction behave as described, and the browser context is clean at the start of the test, proving per-test isolation and proving that auth reuse does not leak into the default projects.',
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

  {
    id: 'INFRA-002',
    title: 'Console and network diagnostics observe a page load and report no errors',
    feature: 'INFRA',
    category: 'smoke',
    priority: 'P1',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: ['The QA Lab placeholder server is running.'],
    dataRequirements: ['None.'],
    steps: [
      'Attach console, page-error, request and request-failed listeners.',
      'Navigate to the placeholder page.',
      'Assert the navigation response status is 200.',
      'Assert at least one request was observed, proving the capture layer works at all.',
      'Assert no console errors and no failed requests occurred.',
    ],
    expected:
      'Traffic is demonstrably observed and the page reports no console errors or failed requests. Both directions are checked because an observer that silently captures nothing is indistinguishable from a clean page.',
    tags: ['smoke', 'infra', 'read-only', 'diagnostics'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/INFRA-002.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Not productionSafe: this test describes the QA Lab harness and has no product meaning. It exists because all future failure evidence depends on this capture layer working.',
  },

  {
    id: 'INFRA-004',
    title: 'Absent controls resolve to nothing while the page is demonstrably populated',
    feature: 'INFRA',
    category: 'smoke',
    priority: 'P1',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: ['The QA Lab placeholder server is running.'],
    dataRequirements: ['None.'],
    steps: [
      'Navigate to the placeholder page.',
      'Assert two specific, absent controls resolve to zero elements.',
      'Assert the page does contain buttons and exactly one level-1 heading, so the page is not empty.',
      'Assert a control that does exist resolves exactly once.',
    ],
    expected:
      'Precise locators resolve to nothing when the control is absent and to exactly one element when it is present, while the page is verified to be populated.',
    tags: ['smoke', 'infra', 'read-only', 'locators'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/INFRA-004.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Guards against the most dangerous UI-test failure mode: an over-broad locator that matches anything and therefore makes an assertion pass without checking anything.',
  },

  {
    id: 'INFRA-005',
    title: 'Session state from the setup project is reused without being recreated',
    feature: 'INFRA',
    category: 'smoke',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The auth-setup project has run and written storage state for the current environment.',
      'This test executes in the authenticated project variant, which declares auth-setup as a dependency.',
    ],
    dataRequirements: ['Harness-owned placeholder session state. No Cohabit credentials and no real user data.'],
    steps: [
      'Navigate to the placeholder page.',
      'Assert the session cookie from the setup project is present in this context.',
      'Assert the session storage marker was restored.',
      'Assert the values match exactly what the setup project wrote rather than being freshly generated.',
    ],
    expected:
      'Session state produced once by the setup project is loaded into a project that deliberately opts in, and its exact values are preserved.',
    tags: ['smoke', 'infra', 'read-only', 'auth-reuse'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/auth-reuse/INFRA-005.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Verifies the auth-reuse *plumbing* on harness-owned placeholder state. It is deliberately INFRA rather than AUTH: no Cohabit authentication has been supplied, so no AUTH-* identity should be spent on it. The AUTH domain stays reserved for the real sign-in flow.',
  },
];
