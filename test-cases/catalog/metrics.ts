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
];
