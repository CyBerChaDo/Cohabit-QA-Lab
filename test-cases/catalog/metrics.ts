import type { TestCaseDefinition } from '../types.ts';

export const metricsCases: readonly TestCaseDefinition[] = [
  {
    id: 'METRICS-001',
    title: 'The metrics store records each verified run immutably and exposes a schema-pinned, index-consistent store',
    feature: 'METRICS',
    category: 'reliability',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The metrics store exists at the configured path and the run manifest for the current run is available.',
    ],
    dataRequirements: [
      'None beyond the run manifest; the spec reads the local metrics store and the manifest, no browser.',
    ],
    steps: [
      'Assert the metrics store index carries schemaVersion 1.',
      'Assert recording a run appends an immutable record keyed by the run id and a duplicate run id is refused.',
      'Assert the index references only manifest files that exist and every record matches the schema.',
      'Assert the catalog export includes METRICS-001 and the index/record count is consistent.',
    ],
    expected:
      'The metrics store is schema-pinned, append-only and index-consistent: a recorded run can never be silently overwritten, a corrupt index or a missing record is raised loudly, and the catalog keeps the capability traceable.',
    tags: ['metrics', 'read-only', 'analytics', 'phase5'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/METRICS-001.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'The smoke spec owns an isolated store in its own temp directory (INFRA-011 pattern) so it never touches the repository metrics store. Not productionSafe: it describes the QA Lab telemetry engine, not the product.',
  },
  {
    id: 'METRICS-002',
    title: 'The alert engine evaluates registered rules against the latest run record and decides the gate deterministically',
    feature: 'METRICS',
    category: 'reliability',
    priority: 'P2',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The alert rules contract (rules id/field/op/threshold/severity) and a latest run record are available; evaluation is pure and needs no store or browser.',
    ],
    dataRequirements: [
      'None: the spec evaluates normalized rules and one fabricated MetricsRecord entirely in memory.',
    ],
    steps: [
      'Assert the alert schema version is pinned to 1 and a missing or empty rules config normalizes to schemaVersion 1 with no rules.',
      'Assert dot-path field resolution reads deep values and returns undefined on a missing branch.',
      'Assert numeric comparison across all six operators fires only in its own direction and that non-numeric or NaN values never fire.',
      'Assert evaluateAlertRules fires only the satisfying rule, in rule order, with deterministic fields and no wall-clock committedAt.',
      'Assert decideExitCode stays green by default, exits 1 on any store failure, and exits 1 for a critical alert only when failOnCritical is set.',
      'Assert an explicit negative control: a fully green record fires none of the real production rule shapes.',
      'Assert the catalog export includes METRICS-002 as automated and bound to this spec.',
    ],
    expected:
      'The alert engine is pinned and deterministic: rules are normalized consistently, field resolution and comparison are exactly specified, fired alerts are the pure trigger signal the CLI stamps and writes, and the exit gate fails closed on store corruption and fails open on alerts unless explicitly gated.',
    tags: ['metrics', 'read-only', 'analytics', 'phase10'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/METRICS-002.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'The spec evaluates in memory only and never touches the repository metrics store, rules, alerts, or the CLI (ADR-0034). Not productionSafe: it describes the QA Lab alert engine, not the product.',
  },
];
