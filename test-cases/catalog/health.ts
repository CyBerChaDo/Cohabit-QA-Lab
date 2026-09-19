/**
 * Catalog entries for the HEALTH domain — read-only environment health.
 *
 * These are the first entries eligible to run against production, and that is the whole of their
 * scope: reachability and a non-degenerate, error-free document. Each one is deliberately
 * productionSafe (read-only, no expected side effects), so the production configuration path —
 * acknowledgement, host allowlist, restricted evidence — is exercised end to end. They make no
 * claim about any Cohabit feature; they prove the target answers and is not a blank stub, which
 * is the honest baseline a health suite is allowed to assert before real Cohabit behaviour is
 * documented.
 */

import type { TestCaseDefinition } from '../types.ts';

export const healthCases: readonly TestCaseDefinition[] = [
  {
    id: 'HEALTH-001',
    title: 'A target origin is reachable and renders a non-degenerate document',
    feature: 'HEALTH',
    category: 'smoke',
    priority: 'P1',
    severity: 'LOW',
    roles: [],
    environments: ['local', 'test', 'staging', 'beta', 'production'],
    preconditions: ['The target base URL resolves, or the local placeholder server is running on the target origin.'],
    dataRequirements: ['None. Only response metadata and page heading/title structure are read; no body content is captured.'],
    steps: [
      'Navigate to the origin root.',
      'Assert the navigation response exists and returns HTTP 200.',
      'Assert the response URL resolves within the target origin.',
      'Assert the document title is non-empty.',
      'Assert exactly one level-1 heading is present.',
    ],
    expected:
      'A reachable target serving HTTP 200 from its own origin and rendering a document that is not a blank stub: a non-empty title and a single level-1 heading.',
    tags: ['smoke', 'health', 'read-only'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: true,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/HEALTH-001.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Verified against the repository-owned placeholder page. Once a real Cohabit URL is supplied the same assertions run against it unchanged; "exactly one level-1 heading" is the honest degenerate-document minimum and is amended in this catalog if the real application legitimately differs. Every assertion is classified as verified, partially verified, unverified or blocked in documentation/health-readiness.md, which names the two most likely false alarms against a real target.',
  },

  {
    id: 'HEALTH-002',
    title: 'A target renders a usable read-only page free of console and network errors',
    feature: 'HEALTH',
    category: 'smoke',
    priority: 'P1',
    severity: 'LOW',
    roles: [],
    environments: ['local', 'test', 'staging', 'beta', 'production'],
    preconditions: ['The target base URL resolves, or the local placeholder server is running on the target origin.'],
    dataRequirements: ['None. Console/network observation reads metadata only; no body content is captured.'],
    steps: [
      'Navigate to the origin root with the shared diagnostics fixture attached.',
      'Assert the navigation response exists and returns HTTP 200.',
      'Assert the main landmark is visible.',
      'Assert at least one interactive button control exists, so the page is not a static stub.',
      'Assert that traffic was actually observed, proving the capture layer is working.',
      'Assert no console or page errors and no failed requests were observed.',
    ],
    expected:
      'A usable read-only page: a visible main landmark, at least one interactive control, real observed traffic, and a clean console and network record.',
    tags: ['smoke', 'health', 'read-only', 'diagnostics'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: true,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/HEALTH-002.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'The production-safe counterpart to INFRA-002/INFRA-008 on the same shared diagnostics fixture, so the capture layer is exercised rather than assumed. Local runs verify it against placeholder furniture; a real target gets the same assertions unchanged. In a restricted environment the captured console and network payload is withheld rather than retained (INFRA-016), so a production failure message can never carry it into the shareable manifest.',
  },

  {
    id: 'HEALTH-003',
    title: 'The environment configuration contract is enforced at the configuration layer',
    feature: 'HEALTH',
    category: 'smoke',
    priority: 'P1',
    severity: 'LOW',
    roles: [],
    environments: ['local', 'test', 'staging', 'beta', 'production'],
    preconditions: ['None. This test is pure logic and starts no browser.'],
    dataRequirements: ['None. Configuration values are fabricated in-test; no external source.'],
    steps: [
      'Load config with TEST_ENVIRONMENT=production, a placeholder base URL, a matching host allowlist, the read-only-health acknowledgement, and COHABIT_AUTH_REUSE=true.',
      'Assert the environment resolves as production with the restricted artifact policy and no rich evidence permitted.',
      'Assert the resolved host is the allowlisted one, and that session reuse is refused despite the opt-in flag.',
      'Assert that a missing acknowledgement, a missing allowlist, and a mismatched allowlist each fail configuration with ConfigurationError.',
      'Assert every non-local environment (test, staging, beta, production) resolves when its base URL host is allowlisted and fails configuration when the allowlist is missing or mismatched.',
      'Assert local is the only environment that tolerates a missing or mismatched allowlist, and only while the resolved target is the QA Lab placeholder origin; aimed at any other host it requires a matching allowlist, and at the placeholder it reports the mismatch as a warning rather than refusing.',
    ],
    expected:
      'The configuration contract is pinned by test for every environment class: valid input resolves to the restricted, no-reuse, allowlisted production contract; the host allowlist is mandatory for every non-local environment and fails fast when missing or wrong; and local is the documented single exception, and only for the QA Lab placeholder origin — it warns instead of refusing there, and requires a matching allowlist for any other host.',
    tags: ['smoke', 'health', 'read-only', 'configuration'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: true,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/HEALTH-003.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Pure logic: the config contract that the health gates depend on is asserted directly, so a broken gate is caught by tests rather than discovered during an actual run against a real environment.',
  },
];