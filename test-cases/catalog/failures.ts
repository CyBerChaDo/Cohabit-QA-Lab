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
  {
    id: 'AF-002',
    title: 'The failure clustering store derives a deterministic cross-run recurrence report with NEW / RECURRING / RECOVERED classification',
    feature: 'AF',
    category: 'reliability',
    priority: 'P1',
    severity: 'MEDIUM',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The failure clustering store exists at the configured path with at least one recorded run; an unseeded store is still valid and yields an empty report.',
    ],
    dataRequirements: [
      'None beyond the immutable per-run failure records; the report is purely derived from existing records.',
    ],
    steps: [
      'Assert the recurrence engine carries schema version 1 and caps its report at 20 rows.',
      'Assert a cluster observed in the latest run for the first time is classified NEW.',
      'Assert a cluster observed in two or more runs including the latest is classified RECURRING.',
      'Assert a cluster previously observed but absent from the latest run is classified RECOVERED.',
      'Assert recurrence counts distinct observed runs per cluster, never the per-run occurrence count.',
      'Assert the report is deterministic, read-only, and fails closed on a corrupt or structurally invalid record.',
      'Assert the catalog export includes AF-002 and the report renders as stable text on stdout.',
    ],
    expected:
      'Cross-run failure recurrence is derived deterministically from the immutable per-run cluster records: every cluster is classified NEW, RECURRING or RECOVERED against the latest recorded run, counts distinct observed runs, is ordered deterministically, and is presented as stable stdout with no new persistent state and no mutation of the cluster store.',
    tags: ['failures', 'read-only', 'analytics', 'phase8'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/AF-002.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'The smoke spec owns an isolated store in its own temp directory (INFRA-011 pattern) so it never touches the repository cluster store. The recurrence report is a pure derived function of the existing immutable failure-run records (ADR-0032): it writes nothing, classifies evidence similarity only (ADR-0025), counts runs per ADR-0011 occurrence semantics, and is advisory. Read-only — no browser needed.',
  },
];
