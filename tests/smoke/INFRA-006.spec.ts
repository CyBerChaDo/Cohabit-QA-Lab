/**
 * INFRA-006 — the run-manifest contract is pinned by tests, not assumed.
 *
 * The manifest is the shareable, machine-readable record and the contractual input for future
 * regression triage. It is produced by a pure builder (reporting/manifest.ts) so its contract can
 * be asserted directly, without needing a real run to exist first: totals math, flaky counting,
 * setup/coverage separation, policy-violation capture, single-line truncation of failure text,
 * and the rule that only the base-URL host is ever recorded.
 *
 * Pure logic — no browser fixtures needed, like DATA-001.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  buildManifest,
  catalogIdFromTags,
  MAX_FAILURE_SUMMARY_CHARS,
  truncateFailureSummary,
  type ManifestRecord,
} from '../../reporting/manifest.ts';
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

test(
  'run manifest contract: totals, flaky, setup/coverage separation, policy violations, truncation, host-only target',
  { tag: ['@INFRA-006', '@smoke', '@read-only', '@reporting', '@phase15'] },
  async () => {
    const plan = buildRunPlan(qaConfig, TEST_CATALOG);

    // This spec is scanned by the catalog verifier, which counts every literal "@<ID>" in the file
    // as a bound identity. The fabricated records below must therefore build their tags without
    // writing literal "@<catalog-id>" strings, so the file binds exactly one ID (its own).
    const idTag = (id: string): string => `@${id}`;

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

    expect(manifest.schemaVersion).toBe(1);

    // Test/setup separation: the setup record is never coverage.
    expect(manifest.totals).toEqual({ total: 5, passed: 2, failed: 1, timedOut: 1, skipped: 1, interrupted: 0, flaky: 1 });
    expect(manifest.setup.totals).toEqual({ total: 1, passed: 1, failed: 0 });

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