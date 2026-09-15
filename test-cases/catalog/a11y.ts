/**
 * Catalog entries for the A11Y domain — accessibility semantics.
 *
 * Accessibility is measurable in both directions: a detector must prove it finds real problems,
 * and must prove it stays quiet on a clean page. A check that always returns nothing would pass
 * forever without detecting anything — the same failure mode the rest of the harness guards
 * against — so the automated entry here binds to cranked furniture as well as to the healthy page.
 *
 * Full WCAG coverage is explicitly out of scope for this phase: a real scanner (axe-core) is
 * deferred under ADR-0002 until the harness architecture earns it.
 */

import type { TestCaseDefinition } from '../types.ts';

export const a11yCases: readonly TestCaseDefinition[] = [
  {
    id: 'A11Y-001',
    title: 'Accessibility semantics are measurable, and the detectors are sharp in both directions',
    feature: 'A11Y',
    category: 'accessibility',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: ['The QA Lab placeholder server is running.'],
    dataRequirements: ['None. Both pages are repository-owned harness furniture.'],
    steps: [
      'Navigate to the healthy placeholder page.',
      'Run the dependency-free accessibility finding collector.',
      'Assert the healthy page produces zero findings.',
      'Navigate to the deliberately defective harness page (unlabeled input, unnamed button, heading-order jump).',
      'Assert the collector surfaces every planted defect kind.',
    ],
    expected:
      'The accessibility measurement layer is provably sharp: clean pages stay clean and each planted defect is detected, so a future suite built on this collector cannot silently certify broken pages.',
    tags: ['accessibility', 'read-only', 'foundation', 'a11y'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/A11Y-001.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Documented under ADR-0002: a full WCAG scanner (axe-core) is deferred to Phase 3. This is the dependency-free baseline that exists now, and its two-direction sharpness is what keeps that baseline honest.',
  },
];