import type { TestCaseDefinition } from '../types.ts';

export const performanceCases: readonly TestCaseDefinition[] = [
  {
    id: 'PERF-001',
    title: 'The perf evidence contract is pinned: schema-versioned provenance, unique metrics, aligned sizes/samples, and fail-closed construction',
    feature: 'PERF',
    category: 'performance',
    priority: 'P3',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The pure perf engine (reporting/performance.ts) is importable; nothing else is needed — no store, no browser, no filesystem.',
    ],
    dataRequirements: [
      'None beyond in-memory fabricated sample lists; the spec never reads artifacts or evidence files.',
    ],
    steps: [
      'Assert the evidence schema version is pinned to 1 and the produced tool identity is exactly perf-measure.',
      'Assert every metric in a built evidence record carries a non-empty id and description and the unit is ms.',
      'Assert buildPerfEvidence records the environment fingerprint and recordedAt verbatim on the evidence.',
      'Assert every metric reports exactly one summary and one verdict per declared size, in ascending size order.',
      'Assert verdict wiring: the first size of every metric is no-baseline and every later size compares against the previous size median.',
      'Assert flagged is true exactly when at least one verdict is regression.',
      'Assert fail-closed construction: empty metrics, duplicate metricIds, empty recordedAt, misaligned sizes/samples, empty sample lists, and non-ascending sizes all raise PerfError.',
      'Assert the catalog export includes PERF-001 as automated and bound to this spec.',
    ],
    expected:
      'The perf evidence contract is pinned: output is always schema-versioned, tool-stamped, fully derived from the supplied in-memory samples, and structurally invalid input fails loudly instead of producing evidence that could be mistaken for a real result.',
    tags: ['performance', 'read-only', 'analytics', 'phase11'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/PERF-001.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Phase 11 Build 1 (C1). The engine is pure and I/O-free; the CLI owns wall-clock timing and the artifacts/perf/ evidence write. Not productionSafe: it describes the QA Lab measurement harness, not the product.',
  },
  {
    id: 'PERF-002',
    title: 'The perf analysis is mathematically pinned: median, nearest-rank p95, regression ratios, and the strict ratio boundary',
    feature: 'PERF',
    category: 'performance',
    priority: 'P3',
    severity: 'LOW',
    roles: [],
    environments: ['local'],
    preconditions: [
      'The pure perf engine (reporting/performance.ts) is importable; analysis uses fabricated in-memory samples only.',
    ],
    dataRequirements: [
      'None: sample lists are fabricated literals; nothing is measured, no wall clock is read, and no evidence file is required.',
    ],
    steps: [
      'Assert analyzeSamples computes count, medianMs (middle average for even counts), p95Ms by nearest-rank ceil(0.95n), and maxMs for curated odd and even sample sets.',
      'Assert the default ratio limit is pinned to 8.',
      'Assert compareToBaseline yields no-baseline for a null, zero, negative or non-finite baseline and a non-positive ratio limit.',
      'Assert a current median within the ratio limit is nominal and one strictly above it is a regression, with ratio = current/baseline.',
      'Assert the boundary is strict: ratio exactly equal to the limit is nominal.',
      'Assert analyzeSamples raises PerfError on an empty sample list and on non-finite or negative samples.',
      'Assert buildPerfEvidence wiring end to end: a metric whose later size is exactly 8x the earlier median stays nominal, and one strictly past 8x is flagged.',
      'Assert the catalog export includes PERF-002 as automated and bound to this spec.',
    ],
    expected:
      'The perf analysis is deterministic and pinned: medians, percentiles and verdicts are exactly specified, the regression boundary is strict at ratio 8, and unsupported input raises PerfError instead of fabricating a number.',
    tags: ['performance', 'read-only', 'analytics', 'phase11'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: false,
    expectedSideEffects: 'none',
    specPath: 'tests/smoke/PERF-002.spec.ts',
    blockedReason: null,
    retiredReason: null,
    notes:
      'Phase 11 Build 1 (C1). Pins the math and verdict wiring deterministically in memory (no wall clock, no evidence file) so qa:all stays reproducible without depending on gitignored artifacts. Not productionSafe: it describes the QA Lab measurement harness, not the product.',
  },
];