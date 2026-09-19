/**
 * INFRA-006 — the run-manifest contract is pinned by tests, not assumed.
 *
 * The manifest is the shareable, machine-readable record and the contractual input for future
 * regression triage. It is produced by a pure builder (reporting/manifest.ts) so its contract can
 * be asserted directly, without needing a real run to exist first: totals math, flaky counting,
 * setup/coverage separation, policy-violation capture, single-line truncation of failure text,
 * the rule that only the base-URL host is ever recorded, and completeness evaluation — a run that
 * reported fewer tests than it intended, or that was interrupted, is incomplete and must never be
 * read as green, which the history failure gate consumes as well.
 *
 * Pure logic — no browser fixtures needed, like DATA-001.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  buildManifest,
  catalogIdFromTags,
  findRunCompletenessDefect,
  findRunCoverageDefect,
  MAX_FAILURE_SUMMARY_CHARS,
  truncateFailureSummary,
  type ManifestRecord,
} from '../../reporting/manifest.ts';
import { evaluateHistoryFailureGate, type HistoryEntry } from '../../reporting/history.ts';
import { buildRunPlan } from '../../configuration/plan.ts';
import {
  BASE_URL_OVERRIDE_ENV_VAR,
  ALLOWED_HOSTS_ENV_VAR,
  ENVIRONMENT_NAMES,
  PRODUCTION_ACK_ENV_VAR,
  PRODUCTION_ACK_VALUE,
  TEST_ENVIRONMENT_ENV_VAR,
} from '../../configuration/environments.ts';
import { loadConfig, qaConfig } from '../../configuration/env.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import { type TestCaseDefinition } from '../../test-cases/types.ts';

/** Minimal fully-shaped record for a fabricated manifest; no literal catalog tags involved. */
function fabricatedRecord(
  seed: number,
  outcome: string,
  kind: 'test' | 'setup' = 'test',
  overrides: Partial<ManifestRecord> = {},
): ManifestRecord {
  const title = kind === 'setup' ? 'establish session state for local' : `fabricated test ${seed}`;
  return {
    catalogId: null,
    kind,
    title,
    file: kind === 'setup' ? 'tests/setup/auth.setup.ts' : `tests/fabricated-${seed}.spec.ts`,
    project: kind === 'setup' ? 'auth-setup' : 'chromium-desktop',
    browser: kind === 'setup' ? null : 'chromium',
    tags: [],
    outcome,
    expectedStatus: 'passed',
    durationMs: 10,
    retry: 0,
    workerIndex: 0,
    failureSummary: null,
    ...overrides,
  };
}

/** Wraps a manifest as a history entry the failure gate can evaluate. */
function asHistoryEntry(manifest: ReturnType<typeof buildManifest>, runId: string): HistoryEntry {
  return { runId, startedAt: manifest.run.startedAt, manifest };
}

/**
 * Builds a catalog id tag without writing a literal "@<catalog-id>" into this file. The verifier
 * counts literal tags as bound identities, so only this spec's own "@INFRA-006" literals may appear.
 */
const idTag = (id: string): string => `@${id}`;

/** A fabricated but structurally valid automated entry, used to scope plans this spec controls. */
function fabricatedCase(id: string): TestCaseDefinition {
  return {
    id,
    title: `fabricated ${id}`,
    feature: 'INFRA',
    category: 'smoke',
    priority: 'P1',
    severity: 'LOW',
    roles: [],
    environments: [...ENVIRONMENT_NAMES],
    preconditions: [],
    dataRequirements: [],
    steps: ['No-op.'],
    expected: 'No-op.',
    tags: ['smoke'],
    status: 'automated',
    regression: 'active',
    riskClass: 'read-only',
    productionSafe: true,
    expectedSideEffects: 'none',
    specPath: null,
    blockedReason: null,
    retiredReason: null,
    notes: null,
  };
}

/** A record carrying a resolvable catalog id — the shape the reporter produces for a tagged test. */
function coveredRecordFor(id: string, outcome: string = 'passed'): ManifestRecord {
  return {
    catalogId: id,
    kind: 'test',
    title: `fabricated ${id}`,
    file: `tests/fabricated-${id}.spec.ts`,
    project: 'chromium-desktop',
    browser: 'chromium',
    tags: [idTag(id)],
    outcome,
    expectedStatus: 'passed',
    durationMs: 5,
    retry: 0,
    workerIndex: 0,
    failureSummary: null,
  };
}

test(
  'run manifest contract: totals, flaky, setup/coverage separation, policy violations, truncation, host-only target, completeness',
  { tag: ['@INFRA-006', '@smoke', '@read-only', '@reporting', '@phase15'] },
  async () => {
    const plan = buildRunPlan(qaConfig, TEST_CATALOG);

    // This spec is scanned by the catalog verifier, which counts every literal "@<ID>" in the file
    // as a bound identity. The fabricated records below therefore build their tags via the
    // module-scope idTag helper, so the file binds only its own catalog ID literals.

    const records: ManifestRecord[] = [
      {
        catalogId: 'INFRA-001',
        kind: 'test',
        title: 'plain pass',
        file: 'tests/a.spec.ts',
        project: 'chromium-desktop',
        browser: 'chromium',
        tags: [idTag('INFRA-001')],
        outcome: 'passed',
        expectedStatus: 'passed',
        durationMs: 10,
        retry: 0,
        workerIndex: 0,
        failureSummary: null,
      },
      {
        catalogId: 'DATA-001',
        kind: 'test',
        title: 'flaky pass',
        file: 'tests/b.spec.ts',
        project: 'chromium-desktop',
        browser: 'chromium',
        tags: [idTag('DATA-001')],
        outcome: 'passed',
        expectedStatus: 'failed',
        durationMs: 20,
        retry: 1,
        workerIndex: 0,
        failureSummary: null,
      },
      {
        catalogId: 'INFRA-002',
        kind: 'test',
        title: 'policy-violating failure',
        file: 'tests/c.spec.ts',
        project: 'chromium-desktop',
        browser: 'chromium',
        tags: [idTag('INFRA-002')],
        outcome: 'failed',
        expectedStatus: 'passed',
        durationMs: 30,
        retry: 0,
        workerIndex: 0,
        failureSummary: 'POLICY VIOLATION: INFRA-002 is not eligible here — xyz',
      },
      {
        catalogId: 'INFRA-004',
        kind: 'test',
        title: 'timeout',
        file: 'tests/d.spec.ts',
        project: 'chromium-desktop',
        browser: 'chromium',
        tags: [idTag('INFRA-004')],
        outcome: 'timedOut',
        expectedStatus: 'passed',
        durationMs: 30_000,
        retry: 0,
        workerIndex: 0,
        failureSummary: null,
      },
      {
        catalogId: null,
        kind: 'test',
        title: 'skipped',
        file: 'tests/e.spec.ts',
        project: 'chromium-desktop',
        browser: 'chromium',
        tags: [],
        outcome: 'skipped',
        expectedStatus: 'passed',
        durationMs: 0,
        retry: 0,
        workerIndex: 0,
        failureSummary: null,
      },
      {
        catalogId: null,
        kind: 'setup',
        title: 'establish session state for local',
        file: 'tests/setup/auth.setup.ts',
        project: 'auth-setup',
        browser: null,
        tags: [],
        outcome: 'passed',
        expectedStatus: 'passed',
        durationMs: 5,
        retry: 0,
        workerIndex: 0,
        failureSummary: null,
      },
    ];

    const manifest = buildManifest({
      startedAtIso: '2026-09-15T00:00:00.000Z',
      durationMs: 1234,
      expectedTests: 6,
      runStatus: 'failed',
      configProjects: ['auth-setup', 'chromium-desktop', 'chromium-desktop-authenticated'],
      records,
      plan,
      artifactPolicy: qaConfig.artifactPolicy,
    });

    expect(manifest.schemaVersion).toBe(2);

    // Test/setup separation: the setup record is never coverage.
    expect(manifest.totals).toEqual({ total: 5, passed: 2, failed: 1, timedOut: 1, skipped: 1, interrupted: 0, flaky: 1 });
    expect(manifest.setup.totals).toEqual({ total: 1, passed: 1, failed: 0 });

    // A. Completeness: every intended test (expectedTests) is accounted for by the recorded test
    // and setup records, so a run meeting that contract produces no defect. A run that does not is
    // incomplete no matter how many of its reported tests passed.
    expect(findRunCompletenessDefect(manifest)).toBeNull();
    expect(manifest.run.expectedTests).toBe(manifest.totals.total + manifest.setup.totals.total);

    // The history gate keeps its existing behaviour on a manifest that satisfies completeness but
    // still contains a failed record: it fails on the failed total, and carries no incompleteness.
    const gate = evaluateHistoryFailureGate([asHistoryEntry(manifest, 'infra006-clean')]);
    expect(gate.failed).toBe(true);
    expect(gate.incomplete).toBeNull();

    // A genuinely clean run is complete, reconciles its coverage, and passes the gate with no
    // incompleteness at all. It is scoped to a plan whose every planned id actually executes, so
    // the coverage reconciliation stays clean rather than reporting a partial-plan gap.
    const cleanPlan = buildRunPlan(qaConfig, [fabricatedCase('FAB-C-001'), fabricatedCase('FAB-C-002')]);
    const cleanPassed = buildManifest({
      startedAtIso: '2026-09-15T00:00:00.000Z',
      durationMs: 100,
      expectedTests: 2,
      runStatus: 'passed',
      configProjects: ['chromium-desktop'],
      records: [coveredRecordFor('FAB-C-001'), coveredRecordFor('FAB-C-002')],
      plan: cleanPlan,
      artifactPolicy: qaConfig.artifactPolicy,
    });
    expect(findRunCompletenessDefect(cleanPassed)).toBeNull();
    expect(findRunCoverageDefect(cleanPassed)).toBeNull();
    const cleanGate = evaluateHistoryFailureGate([asHistoryEntry(cleanPassed, 'infra006-allpassed')]);
    expect(cleanGate.failed).toBe(false);
    expect(cleanGate.incomplete).toBeNull();
    expect(cleanGate.coverageGap).toBeNull();

    // B. A run that reported fewer tests than it intended is incomplete, and the history gate fails
    // even though every reported test passed. expectedTests is 6, but only four test records and
    // one setup record were reported: the run was interrupted before every intended test ran.
    const deficit = buildManifest({
      startedAtIso: '2026-09-15T00:00:00.000Z',
      durationMs: 500,
      expectedTests: 6,
      runStatus: 'interrupted',
      configProjects: ['auth-setup', 'chromium-desktop'],
      records: [
        fabricatedRecord(1, 'passed'),
        fabricatedRecord(2, 'passed'),
        fabricatedRecord(3, 'passed'),
        fabricatedRecord(4, 'passed'),
        fabricatedRecord(0, 'passed', 'setup'),
      ],
      plan,
      artifactPolicy: qaConfig.artifactPolicy,
    });
    expect(deficit.run.expectedTests).toBe(6);
    expect(deficit.totals.total).toBe(4);
    expect(deficit.setup.totals.total).toBe(1);
    const deficitDefect = findRunCompletenessDefect(deficit);
    expect(deficitDefect).not.toBeNull();
    expect(deficitDefect).toContain('5 of 6 intended tests reported');
    const deficitGate = evaluateHistoryFailureGate([asHistoryEntry(deficit, 'interrupted-deficit')]);
    expect(deficitGate.failed, 'an incomplete run must never read as green').toBe(true);
    expect(deficitGate.incomplete).toBe(deficitDefect);

    // C. Interrupted outcomes mark a run incomplete even when every intended test was reported.
    // runStatus stays 'passed' so the interrupted outcome is the only defect present: the branch
    // under test is interrupted-count reporting, not the run-status branch.
    const interruptedOutcomes = buildManifest({
      startedAtIso: '2026-09-15T00:00:00.000Z',
      durationMs: 500,
      expectedTests: 6,
      runStatus: 'passed',
      configProjects: ['auth-setup', 'chromium-desktop'],
      records: [
        fabricatedRecord(1, 'passed'),
        fabricatedRecord(2, 'interrupted'),
        fabricatedRecord(3, 'passed'),
        fabricatedRecord(4, 'passed'),
        fabricatedRecord(5, 'passed'),
        fabricatedRecord(0, 'passed', 'setup'),
      ],
      plan,
      artifactPolicy: qaConfig.artifactPolicy,
    });
    expect(interruptedOutcomes.run.expectedTests).toBe(
      interruptedOutcomes.totals.total + interruptedOutcomes.setup.totals.total,
    );
    expect(interruptedOutcomes.totals.interrupted).toBe(1);
    const interruptedDefect = findRunCompletenessDefect(interruptedOutcomes);
    expect(interruptedDefect).not.toBeNull();
    expect(interruptedDefect).toBe('run INCOMPLETE: 1 test(s) were left running when the run stopped');
    const interruptedGate = evaluateHistoryFailureGate([
      asHistoryEntry(interruptedOutcomes, 'interrupted-outcomes'),
    ]);
    expect(interruptedGate.failed, 'interrupted outcomes must fail the gate').toBe(true);
    expect(interruptedGate.incomplete).toBe(interruptedDefect);

    // Coverage figures come from the same plan the run uses.
    expect(manifest.coverage.automatedTotal).toBe(plan.counts.automatedTotal);
    expect(manifest.coverage.nonRetiredTotal).toBe(plan.counts.nonRetiredTotal);
    expect(manifest.risk).toEqual(plan.riskSummary);

    // A policy violation surfaces as its own category, never blended into ordinary failures.
    expect(manifest.policyViolations).toHaveLength(1);
    expect(manifest.policyViolations[0]?.catalogId).toBe('INFRA-002');

    // Failure text is a single safe line within the truncation limit.
    const longMultiLine = `${'x'.repeat(MAX_FAILURE_SUMMARY_CHARS)}first line\nsecond line`;
    const truncated = truncateFailureSummary(longMultiLine);
    expect(truncated).not.toBeNull();
    expect(truncated?.includes('\n')).toBe(false);
    expect(truncated?.length).toBeLessThanOrEqual(MAX_FAILURE_SUMMARY_CHARS + 1);
    expect(truncated?.endsWith('…')).toBe(true);

    // Host-only target recording: only the host may appear, never a full URL.
    expect(manifest.target.baseUrlHost).toBe(plan.baseUrlHost);
    const serialized = JSON.stringify(manifest);
    expect(serialized).not.toMatch(/^https?:\/\//);
    expect(serialized).not.toContain(plan.baseUrl);

    // Tag helpers used by the reporter are pinned here too.
    expect(catalogIdFromTags(['@INFRA-006', '@smoke'])).toBe('INFRA-006');
    // An invalid catalog-style tag (hyphen in the domain part) is rejected: it is not counted as a
    // candidate, so a single valid ID still resolves instead of being poisoned by the malformed one.
    expect(catalogIdFromTags(['@A-B-001', '@INFRA-006'])).toBe('INFRA-006');
    // A lone invalid-shaped tag leaves no candidate at all.
    expect(catalogIdFromTags(['@A-B-001'])).toBeNull();
    // Non-ID tags alone leave no candidate at all.
    expect(catalogIdFromTags(['@smoke', '@read-only'])).toBeNull();
    // Two distinct valid catalog IDs are ambiguous; the reporter claims no ID rather than guessing.
    expect(catalogIdFromTags([idTag('DATA-002'), idTag('INFRA-006')])).toBeNull();
  },
);

test(
  'plan keeps policy exclusions and non-automated entries in separate honest buckets',
  { tag: ['@INFRA-006', '@smoke', '@read-only', '@reporting', '@phase15'] },
  async () => {
    const prodConfig = loadConfig({
      [TEST_ENVIRONMENT_ENV_VAR]: 'production',
      [BASE_URL_OVERRIDE_ENV_VAR]: 'https://prod.example.test',
      [ALLOWED_HOSTS_ENV_VAR]: 'prod.example.test',
      [PRODUCTION_ACK_ENV_VAR]: PRODUCTION_ACK_VALUE,
    });

    // A fabricated mixed catalog: one production-eligible check, one local-only check (policy
    // exclusion in production), three non-automated entries, one retired. IDs are built without a
    // literal "@" prefix so the verifier scan of this file binds nothing extra.
    const weakCase: TestCaseDefinition = {
      id: 'FAB-E-001', title: 'fabricated production-health', feature: 'HEALTH', category: 'smoke',
      priority: 'P1', severity: 'LOW', roles: [], environments: [...ENVIRONMENT_NAMES],
      preconditions: [], dataRequirements: [], steps: ['No-op.'], expected: 'No-op.', tags: ['smoke'],
      status: 'automated', regression: 'active', riskClass: 'read-only', productionSafe: true,
      expectedSideEffects: 'none', specPath: null, blockedReason: null, retiredReason: null, notes: null,
    };
    const localOnly: TestCaseDefinition = {
      ...weakCase, id: 'FAB-E-002', title: 'fabricated local-only', productionSafe: false,
      environments: ['local'],
    };
    const nonAutomatedBase: Omit<TestCaseDefinition, 'id' | 'title' | 'status'> = {
      feature: 'API', category: 'api', priority: 'P3', severity: 'MEDIUM', roles: [],
      environments: ['local', 'test', 'staging'], preconditions: [], dataRequirements: [],
      steps: ['scheduled'], expected: 'covered manually', tags: [],
      regression: 'candidate', riskClass: 'mutating', productionSafe: false,
      expectedSideEffects: 'created', specPath: null, blockedReason: null, retiredReason: null, notes: null,
    };
    const manual: TestCaseDefinition = { ...nonAutomatedBase, id: 'FAB-M-001', title: 'manual step', status: 'manual' };
    const planned: TestCaseDefinition = { ...nonAutomatedBase, id: 'FAB-M-002', title: 'planned case', status: 'planned' };
    const blocked: TestCaseDefinition = {
      ...nonAutomatedBase, id: 'FAB-M-003', title: 'blocked case', status: 'blocked', blockedReason: 'dependency missing',
    };
    const retired: TestCaseDefinition = {
      ...weakCase, id: 'FAB-R-001', title: 'retired case', status: 'retired', retiredReason: 'superseded',
    };

    const plan = buildRunPlan(prodConfig, [weakCase, localOnly, manual, planned, blocked, retired]);

    // The two eligible-for-production categories are separated: non-automated is a coverage gap,
    // automated-ineligible is a policy decision.
    expect(plan.planned.map((entry) => entry.testCase.id)).toEqual(['FAB-E-001']);
    expect(plan.excludedByPolicy.map((entry) => entry.testCase.id)).toEqual(['FAB-E-002']);
    expect(plan.nonAutomatedCases.map((entry) => entry.id)).toEqual(['FAB-M-001', 'FAB-M-002', 'FAB-M-003']);
    expect(plan.counts.automatedTotal).toBe(2);
    expect(plan.counts.nonAutomated).toBe(3);
    expect(plan.counts.excludedByPolicy).toBe(1);
    expect(plan.counts.automatedEligible).toBe(1);

    // Every policy exclusion is an automated entry; every non-automated entry is a status gap.
    expect(plan.excludedByPolicy.every((entry) => entry.testCase.status === 'automated')).toBe(true);
    expect(plan.excludedByPolicy[0]?.decision.reason).toContain('productionSafe');

    // The manifest records the same, separately enumerated truth.
    const manifest = buildManifest({
      startedAtIso: '2026-09-15T00:00:00.000Z',
      durationMs: 1,
      expectedTests: 1,
      runStatus: 'passed',
      configProjects: ['chromium-desktop'],
      records: [{ catalogId: 'FAB-E-001', kind: 'test', title: 'weak', file: 'tests/weak.spec.ts', project: 'chromium-desktop', browser: 'chromium', tags: [], outcome: 'passed', expectedStatus: 'passed', durationMs: 1, retry: 0, workerIndex: 0, failureSummary: null }],
      plan,
      artifactPolicy: qaConfig.artifactPolicy,
    });
    expect(manifest.coverage.nonAutomated).toBe(3);
    expect(manifest.coverage.excludedByPolicy).toBe(1);
    expect(manifest.excludedByPolicy.map((entry) => entry.id)).toEqual(['FAB-E-002']);
    expect(manifest.nonAutomatedList.map((entry) => entry.id)).toEqual(['FAB-M-001', 'FAB-M-002', 'FAB-M-003']);
    expect(manifest.nonAutomatedList.map((entry) => entry.status)).toEqual(['manual', 'planned', 'blocked']);
    expect(manifest.policyViolations).toEqual([]);
  },
);

test(
  'coverage reconciliation: planned ids must execute, a fully executed plan is clean, and plannedCatalogIds comes from the plan',
  { tag: ['@INFRA-006', '@smoke', '@read-only', '@reporting', '@phase15'] },
  async () => {
    const plan = buildRunPlan(qaConfig, [fabricatedCase('FAB-C-001'), fabricatedCase('FAB-C-002')]);
    expect(plan.planned.map((entry) => entry.testCase.id)).toEqual(['FAB-C-001', 'FAB-C-002']);

    // D. Missing planned execution: the run is runtime-complete (every selected test reported),
    // but one planned catalog id never executed. That is the exact false-confidence gap the
    // reconciliation exists to make visible — it must fail the gate, not read as green.
    const missingD = buildManifest({
      startedAtIso: '2026-09-15T00:00:00.000Z',
      durationMs: 100,
      expectedTests: 1,
      runStatus: 'passed',
      configProjects: ['chromium-desktop'],
      records: [coveredRecordFor('FAB-C-002')],
      plan,
      artifactPolicy: qaConfig.artifactPolicy,
    });
    expect(findRunCompletenessDefect(missingD)).toBeNull();
    const missingDefect = findRunCoverageDefect(missingD);
    expect(missingDefect).not.toBeNull();
    expect(missingDefect).toContain('FAB-C-001');
    expect(missingDefect).toContain('planned but not executed');
    const missingGate = evaluateHistoryFailureGate([asHistoryEntry(missingD, 'infra006-missing-d')]);
    expect(missingGate.failed, 'a coverage gap must never read as green').toBe(true);
    expect(missingGate.incomplete, 'the coverage gap is distinct from an incomplete run').toBeNull();
    expect(missingGate.coverageGap).toBe(missingDefect);

    // E. Complete planned execution: every planned id executes at least once, duplicates collapse
    // rather than counting as a defect, and an untagged record is not coverage either way.
    const completeE = buildManifest({
      startedAtIso: '2026-09-15T00:00:00.000Z',
      durationMs: 100,
      expectedTests: 4,
      runStatus: 'passed',
      configProjects: ['chromium-desktop'],
      records: [
        coveredRecordFor('FAB-C-001'),
        coveredRecordFor('FAB-C-002'),
        { ...coveredRecordFor('FAB-C-001'), title: 'duplicate record for the same id' },
        { ...coveredRecordFor('FAB-C-002'), catalogId: null, tags: [], title: 'untagged test is not coverage' },
      ],
      plan,
      artifactPolicy: qaConfig.artifactPolicy,
    });
    expect(findRunCoverageDefect(completeE)).toBeNull();
    const completeGate = evaluateHistoryFailureGate([asHistoryEntry(completeE, 'infra006-complete-e')]);
    expect(completeGate.failed).toBe(false);
    expect(completeGate.incomplete).toBeNull();
    expect(completeGate.coverageGap).toBeNull();

    // plannedCatalogIds comes from the plan's actual planned automated entries, never from the
    // executed records.
    expect(completeE.coverage.plannedCatalogIds).toEqual(plan.planned.map((entry) => entry.testCase.id));

    // Reverse direction: an executed catalog id that no plan entry declares is reported too.
    const unplannedF = buildManifest({
      startedAtIso: '2026-09-15T00:00:00.000Z',
      durationMs: 100,
      expectedTests: 2,
      runStatus: 'passed',
      configProjects: ['chromium-desktop'],
      records: [coveredRecordFor('FAB-C-001'), coveredRecordFor('FAB-C-999')],
      plan,
      artifactPolicy: qaConfig.artifactPolicy,
    });
    const unplannedDefect = findRunCoverageDefect(unplannedF);
    expect(unplannedDefect).not.toBeNull();
    expect(unplannedDefect).toContain('FAB-C-999');
    expect(unplannedDefect).toContain('executed but not planned');
  },
);