import type { TestCaseDefinition } from '../types.ts';

export const failuresCases: readonly TestCaseDefinition[] = [
  {
    id: 'AF-001',
    title: 'The failure clustering store records each run as immutable per-run observations with exact-signature clustering',
    feature: 'AF',
    category: 'reliability',
    priority: 'P1',
    severity: 'MEDIUM',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The failure clustering store exists at the configured path and the run manifest for the current run is available.',
    ],
    dataRequirements: [
      'None beyond the run manifest; the spec reads the local cluster store and the manifest, no browser.',
    ],
    steps: [
      'Assert the cluster store index carries schemaVersion 1.',
      'Assert clustering produces exact-signature clusters (catalogId, failureClass, normalizedSignature) with no partial or fuzzy grouping.',
      'Assert recording a run appends immutable per-run observations keyed by the run id and a duplicate run id is refused.',
      'Assert the index references only existing records and every record matches the schema.',
      'Assert the catalog export includes AF-001 and the index/record count is consistent.',
    ],
    expected:
      'The failure clustering store is schema-pinned, append-only and index-consistent: failed test executions are grouped by exact normalized failure signature only, a recorded run can never be silently overwritten, a corrupt index or a missing record is raised loudly, and the catalog keeps the capability traceable.',
    tags: ['failures', 'read-only', 'analytics', 'phase5'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/AF-001.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'The smoke spec owns an isolated store in its own temp directory (INFRA-011 pattern) so it never touches the repository cluster store. Clustering uses exact-signature matching only; no partial or fuzzy grouping. Not productionSafe: it describes the QA Lab failure clustering engine, not the product.',
  },
];
