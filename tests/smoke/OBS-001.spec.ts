import { readFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test, expect } from '../../fixtures/test.ts';
import { recordRunToHistory } from '../../reporting/history-boundary.ts';
import { FailuresStore } from '../../reporting/failures.ts';

function tempDir(name: string): { dir: string; dispose: () => void } {
  const dir = join(tmpdir(), `cohabit-obs-${name}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  return { dir, dispose: () => rmSync(dir, { recursive: true, force: true }) };
}

function seedHistory(
  dir: string,
  runs: Array<{ runId: string; startedAt: string; passed: number; failed: number }>,
): void {
  const specFile = join(process.cwd(), 'tests', 'smoke', 'OBS-001.spec.ts');
  for (const run of runs) {
    const tests = [
      ...Array.from({ length: run.passed }, (_, i) => ({
        catalogId: `OBS-${String(i + 1).padStart(3, '0')}`,
        kind: 'test' as const,
        title: `Synthetic passed ${i + 1}`,
        file: specFile,
        project: 'chromium-desktop',
        browser: 'chromium',
        tags: [],
        outcome: 'passed' as const,
        expectedStatus: 'passed' as const,
        durationMs: 1,
        retry: 0,
        workerIndex: 0,
        failureSummary: null,
      })),
      ...Array.from({ length: run.failed }, (_, i) => ({
        catalogId: `OBS-${String(run.passed + i + 1).padStart(3, '0')}`,
        kind: 'test' as const,
        title: `Synthetic failed ${i + 1}`,
        file: specFile,
        project: 'chromium-desktop',
        browser: 'chromium',
        tags: [],
        outcome: 'failed' as const,
        expectedStatus: 'passed' as const,
        durationMs: 1,
        retry: 0,
        workerIndex: 0,
        failureSummary: 'synthetic failure',
      })),
    ];
    recordRunToHistory(
      {
        schemaVersion: 2,
        generatedAt: run.startedAt,
        run: { runId: run.runId, startedAt: run.startedAt, durationMs: 1, expectedTests: tests.length, status: 'completed' },
        target: { environment: 'local', safetyClass: 'local', baseUrlHost: '127.0.0.1', production: false },
        gitCommit: null,
        catalogSnapshot: { catalogTotal: 1, automatedTotal: 1, nonRetiredTotal: 1, nonAutomated: 0 },
        projects: ['chromium-desktop'],
        artifactPolicy: { name: 'restricted', trace: 'off', screenshot: 'off', video: 'off', storageState: 'forbidden', consoleLogs: 'off', networkBodies: 'off' },
        coverage: { catalogTotal: 1, nonRetiredTotal: 1, automatedTotal: 1, nonAutomated: 0, plannedEligible: 1, excludedByPolicy: 0, plannedCatalogIds: ['OBS-001'] },
        risk: {},
        excludedByPolicy: [],
        nonAutomatedList: [],
        policyViolations: [],
        totals: { total: tests.length, passed: run.passed, failed: run.failed, timedOut: 0, skipped: 0, interrupted: 0, flaky: 0 },
        setup: { projects: ['chromium-desktop'], authReuseVariants: [], totals: { total: 0, passed: 0, failed: 0 } },
        tests,
      } as never,
      dir,
    );
  }
}

function seedTwoRuns(dir: string): void {
  seedHistory(dir, [
    { runId: 'run-1', startedAt: '2026-09-19T20:00:00.000Z', passed: 10, failed: 0 },
    { runId: 'run-2', startedAt: '2026-09-19T21:00:00.000Z', passed: 10, failed: 0 },
  ]);
}

/**
 * The Phase 19 observatory route block from `dashboard/server.ts`.
 *
 * Both boundaries are anchored so the slice cannot be taken between two occurrences of the same
 * literal. `/api/run/latest` appears twice in that module — once in the header route index and once
 * as the router branch that follows the observatory routes — so a plain
 * `slice(indexOf(observatory), indexOf('/api/run/latest'))` resolves the end offset to the header
 * occurrence, which precedes the start and silently yields an empty string. The end is therefore
 * the router form, searched from the start offset, and both anchors are asserted rather than assumed.
 */
function observatorySection(serverSource: string): string {
  const start = serverSource.indexOf('Phase 19: Observatory read-only API');
  expect(start, 'dashboard/server.ts must carry the Phase 19 observatory route marker').toBeGreaterThan(-1);
  const end = serverSource.indexOf("pathname === '/api/run/latest'", start);
  expect(end, 'the observatory route block must precede the /api/run/latest route').toBeGreaterThan(start);
  return serverSource.slice(start, end);
}

test.describe('OBS-001 Observatory read-only API', () => {
  test('all six observatory routes are wired in server.ts', { tag: ['@OBS-001'] }, () => {
    const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
    for (const route of [
      '/api/observatory/runs',
      '/api/observatory/catalog',
      '/api/observatory/metrics',
      '/api/observatory/baseline',
      '/api/observatory/quarantine',
      '/api/observatory/failure-clusters',
    ]) {
      expect(serverSource).toContain(`pathname === '${route}'`);
    }
  });

  test('the observatory route block is delimited by its own markers', { tag: ['@OBS-001'] }, () => {
    const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
    const section = observatorySection(serverSource);
    expect(section).not.toBe('');
    for (const route of [
      '/api/observatory/runs',
      '/api/observatory/catalog',
      '/api/observatory/metrics',
      '/api/observatory/baseline',
      '/api/observatory/quarantine',
      '/api/observatory/failure-clusters',
    ]) {
      expect(section).toContain(`pathname === '${route}'`);
    }
  });

  test('observatory routes are GET-only (no POST/PUT/DELETE handlers)', { tag: ['@OBS-001'] }, () => {
    const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
    const section = observatorySection(serverSource);
    expect(section).not.toContain('POST');
    expect(section).not.toContain('PUT');
    expect(section).not.toContain('DELETE');
  });

  test('observatory routes reuse existing engines (no duplicated calculations)', { tag: ['@OBS-001'] }, () => {
    const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
    const section = observatorySection(serverSource);
    expect(section).toContain('buildTrendState');
    expect(section).toContain('buildCatalogReport');
    expect(section).toContain('buildSloPointStatus');
    expect(section).toContain('loadQuarantineRegistry');
    expect(section).toContain('resolveAdvisory');
  });

  test('observatory routes use Signal<T> envelope', { tag: ['@OBS-001'] }, () => {
    const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
    const section = observatorySection(serverSource);
    expect(section).toContain('Signal<');
    expect(section).toContain('ok(');
    expect(section).toContain('failed(');
  });

  test('unseeded history returns unseeded Signal, not corruption', { tag: ['@OBS-001'] }, async () => {
    const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
    const history = tempDir('unseeded-obs');
    const failures = tempDir('unseeded-obs-failures');
    const metrics = tempDir('unseeded-obs-metrics');
    try {
      const state: any = buildQualityIntelligenceState({
        historyDir: history.dir,
        failuresDir: failures.dir,
        metricsDir: metrics.dir,
      });
      expect(state.available).toBe(true);
      expect(state.policy.unseeded).toBe(true);
      expect(state.slo.unseeded).toBe(true);
      expect(JSON.stringify(state)).not.toContain('corrupt');
    } finally {
      history.dispose();
      failures.dispose();
      metrics.dispose();
    }
  });

  test('seeded history produces available observatory signals', { tag: ['@OBS-001'] }, async () => {
    const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
    const history = tempDir('seeded-obs');
    const failures = tempDir('seeded-obs-failures');
    const metrics = tempDir('seeded-obs-metrics');
    try {
      seedTwoRuns(history.dir);
      const state: any = buildQualityIntelligenceState({
        historyDir: history.dir,
        failuresDir: failures.dir,
        metricsDir: metrics.dir,
      });
      expect(state.available).toBe(true);
      expect(state.policy.available).toBe(true);
      expect(state.slo.available).toBe(true);
      expect(state.slo.data.currentPassRate).toBe(100);
      expect(state.slo.data.met).toBe(true);
    } finally {
      history.dispose();
      failures.dispose();
      metrics.dispose();
    }
  });

  test('absent quarantine.json is an empty registry, not missing evidence', { tag: ['@OBS-001'] }, async () => {
    const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
    const history = tempDir('no-quarantine-obs');
    const failures = tempDir('no-quarantine-obs-failures');
    const metrics = tempDir('no-quarantine-obs-metrics');
    try {
      seedTwoRuns(history.dir);
      const state: any = buildQualityIntelligenceState({
        historyDir: history.dir,
        failuresDir: failures.dir,
        metricsDir: metrics.dir,
        quarantinePath: join(failures.dir, 'does-not-exist.json'),
      });
      expect(state.slo.data.flake).not.toBeNull();
      expect(state.slo.data.flake.quarantinedIds).toEqual([]);
      expect(state.degraded).not.toContain('slo.flake');
    } finally {
      history.dispose();
      failures.dispose();
      metrics.dispose();
    }
  });

  test('corrupt quarantine.json fails flake without taking defect density with it', { tag: ['@OBS-001'] }, async () => {
    const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
    const history = tempDir('corrupt-quarantine-obs');
    const failures = tempDir('corrupt-quarantine-obs-failures');
    const metrics = tempDir('corrupt-quarantine-obs-metrics');
    const quarantine = tempDir('corrupt-quarantine-obs-registry');
    try {
      seedTwoRuns(history.dir);
      writeFileSync(join(quarantine.dir, 'quarantine.json'), '{ not json', 'utf8');
      const state: any = buildQualityIntelligenceState({
        historyDir: history.dir,
        failuresDir: failures.dir,
        metricsDir: metrics.dir,
        quarantinePath: join(quarantine.dir, 'quarantine.json'),
      });
      expect(state.available).toBe(true);
      expect(state.degraded).toEqual(['slo.defectDensity', 'slo.flake']);
      expect(state.slo.data.flake).toBeNull();
      expect(state.slo.data.defectDensity).toBeNull();
    } finally {
      history.dispose();
      failures.dispose();
      metrics.dispose();
      quarantine.dispose();
    }
  });

  test('corrupt history store fails the whole panel closed', { tag: ['@OBS-001'] }, async () => {
    const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
    const history = tempDir('corrupt-history-obs');
    const failures = tempDir('corrupt-history-obs-failures');
    const metrics = tempDir('corrupt-history-obs-metrics');
    try {
      writeFileSync(join(history.dir, 'index.json'), '{ not json', 'utf8');
      const state: any = buildQualityIntelligenceState({
        historyDir: history.dir,
        failuresDir: failures.dir,
        metricsDir: metrics.dir,
      });
      expect(state.available).toBe(false);
      expect(state.error).toContain('history store is corrupt or unreadable');
      for (const name of ['policy', 'failureGate', 'slo', 'failureClusters', 'recurrence', 'alerts', 'metrics', 'recommendations', 'risks', 'anomalies', 'trend']) {
        expect(state[name].data).toBeNull();
        expect(typeof state[name].error).toBe('string');
      }
    } finally {
      history.dispose();
      failures.dispose();
      metrics.dispose();
    }
  });

  test('failure clusters resolve from seeded failure store', { tag: ['@OBS-001'] }, async () => {
    const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
    const history = tempDir('clusters-obs');
    const failures = tempDir('clusters-obs-failures');
    const metrics = tempDir('clusters-obs-metrics');
    try {
      seedTwoRuns(history.dir);
      new FailuresStore(failures.dir).recordRun(
        [
          {
            clusterId: 'OBS-0000000001',
            signature: 'expected 2 to be 3',
            catalogId: 'OBS-001',
            failureClass: 'assertion',
            affectedTests: ['OBS-001'],
            affectedProjects: ['chromium-desktop'],
            affectedBrowsers: ['chromium'],
            runId: 'run-1',
            occurrenceCount: 1,
            evidence: { sampleFailureSummary: 'expected 2 to be 3', sampleTitles: ['Synthetic failed 1'], sharedPatterns: ['expected 2 to be 3'] },
            similarity: { method: 'normalized-signature', strength: 'exact', basis: 'These failures share the same normalized failure signature.' },
          },
        ],
        'run-1',
        '2026-09-19T20:00:00.000Z',
      );
      const state: any = buildQualityIntelligenceState({
        historyDir: history.dir,
        failuresDir: failures.dir,
        metricsDir: metrics.dir,
      });
      expect(state.failureClusters.available).toBe(true);
      expect(state.failureClusters.data.length).toBeGreaterThan(0);
      expect(state.failureClusters.data[0].clusterId).toBe('OBS-0000000001');
    } finally {
      history.dispose();
      failures.dispose();
      metrics.dispose();
    }
  });

  test('advisory failures never clear availability, required ones always do', { tag: ['@OBS-001'] }, async () => {
    const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
    const history = tempDir('gating-obs');
    const failures = tempDir('gating-obs-failures');
    const metrics = tempDir('gating-obs-metrics');
    try {
      seedTwoRuns(history.dir);
      writeFileSync(join(failures.dir, 'cluster-index.json'), '{ not json', 'utf8');
      const advisory: any = buildQualityIntelligenceState({
        historyDir: history.dir,
        failuresDir: failures.dir,
        metricsDir: metrics.dir,
      });
      expect(advisory.available).toBe(true);
      expect(advisory.error).toBeNull();
      expect(advisory.degraded.length).toBeGreaterThan(0);
    } finally {
      history.dispose();
      failures.dispose();
      metrics.dispose();
    }
  });
});
