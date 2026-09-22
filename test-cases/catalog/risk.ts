import type { TestCaseDefinition } from './../types.ts';

export const riskCases: readonly TestCaseDefinition[] = [{
  id: 'RISK-001',
  title: 'Per-test risk scoring and anomaly detection are deterministic and evidence-backed',
  feature: 'RISK',
  category: 'reliability',
  priority: 'P1',
  severity: 'MEDIUM',
  roles: [],
  environments: ['local'],
  preconditions: ['Execution history and existing trend/metrics evidence are readable'],
  dataRequirements: ['Synthetic QA Lab history only; no AI provider, no production telemetry'],
  steps: [
    'Assert per-test risk scores reuse flake, regression, defect-density and trend evidence',
    'Assert risk factors and observedFacts are separated from interpretation',
    'Assert anomaly detection reuses trend/metrics pass-rate/evaluated data deterministically',
    'Assert graceful degrade: empty history → no risks/anomalies, not throw',
    'Assert catalog binds RISK-001 to its smoke spec',
  ],
  expected: 'Risk scores and anomalies are deterministic, evidence-backed, and degrade gracefully without AI provider.',
  tags: ['risk', 'anomaly', 'qa-intelligence', 'phase6'],
  status: 'automated',
  regression: 'active',
  riskClass: 'read-only',
  productionSafe: false,
  expectedSideEffects: 'none',
  specPath: 'tests/smoke/RISK-001.spec.ts',
  blockedReason: null,
  retiredReason: null,
  notes: 'BUILD 6.4: deterministic `buildRiskScores`/`detectAnomalies` with `RISK_SCHEMA_VERSION=1`, `MAX_RISK=100`, `cost 0`, `aiAssisted false`, local-first/read-only, no new store.'
}];
