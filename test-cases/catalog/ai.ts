import type { TestCaseDefinition } from './../types.ts';

export const aiCases: readonly TestCaseDefinition[] = [{
  id: 'AI-001',
  title: 'Trend threshold and rollback-review comparison policy is deterministic',
  feature: 'AI',
  category: 'reliability',
  priority: 'P1',
  severity: 'HIGH',
  roles: [],
  environments: ['local'],
  preconditions: ['Execution history is readable and contains an explicit older baseline plus a current execution run.'],
  dataRequirements: ['Synthetic QA Lab history only; no product or production telemetry.'],
  steps: [
    'Assert the fixed SLO and comparison thresholds.',
    'Assert a clean baseline-to-current comparison produces no threshold breaches.',
    'Assert regressions, introduced failures, dropped checks, and excessive pass-rate loss require rollback review.',
    'Assert rollback review is advisory only and performs no mutation or automatic rollback.',
    'Assert the catalog binds AI-001 to its smoke spec.'
  ],
  expected: 'AI produces a deterministic advisory threshold comparison and rollback-review signal from QA Lab execution history without mutating runs, baselines, or external systems.',
  tags: ['trend-policy', 'rollback-review', 'analytics', 'phase5'],
  status: 'automated',
  regression: 'active',
  riskClass: 'read-only',
  productionSafe: false,
  expectedSideEffects: 'none',
  specPath: 'tests/smoke/AI-001.spec.ts',
  blockedReason: null,
  retiredReason: null,
  notes: 'Standalone Phase 5 enrichment. rollbackReviewRequired is an operator review signal only; no automatic rollback is ever performed.'
}];
