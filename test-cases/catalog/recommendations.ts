import type { TestCaseDefinition } from './../types.ts';

export const recommendationsCases: readonly TestCaseDefinition[] = [{
  id: 'REC-001',
  title: 'Deterministic QA recommendations are evidence-backed and safety-controlled',
  feature: 'REC',
  category: 'reliability',
  priority: 'P1',
  severity: 'MEDIUM',
  roles: [],
  environments: ['local'],
  preconditions: ['Quality Intelligence state is readable from existing analytics (policy, SLO, flake, clusters, metrics, trend)'],
  dataRequirements: ['Synthetic QI state only; no AI provider, no production telemetry'],
  steps: [
    'Assert recommendations are deterministic and reuse existing evidence only',
    'Assert observedFacts vs interpretation are separated and evidence is cited',
    'Assert safety controls: AI off by default, cost 0, no production mutation, fail-closed when QI unavailable',
    'Assert graceful degrade: empty history → no recommendations, not throw',
    'Assert catalog binds REC-001 to its smoke spec',
  ],
  expected: 'Recommendations are deterministic, evidence-backed, safety-controlled, and degrade gracefully without AI provider.',
  tags: ['recommendations', 'qa-intelligence', 'phase6'],
  status: 'automated',
  regression: 'active',
  riskClass: 'read-only',
  productionSafe: false,
  expectedSideEffects: 'none',
  specPath: 'tests/smoke/REC-001.spec.ts',
  blockedReason: null,
  retiredReason: null,
  notes: 'BUILD 6.3 foundation: deterministic `buildRecommendations` with `observedFacts` vs `interpretation`, `costCents=0`, `aiAssisted=false`, `MAX_RECOMMENDATIONS=5`, `AI_ASSIST_ENABLED=false`, `AI_COST_CENTS_LIMIT=0`, local-first/read-only, no new store/engine.'
}];
