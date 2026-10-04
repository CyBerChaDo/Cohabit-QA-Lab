import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import type { HistoryEntry } from '../../reporting/history.ts';
import { recordRunToHistory } from '../../reporting/history-boundary.ts';
import { FailuresStore } from '../../reporting/failures.ts';
import {
  buildRiskScores,
  detectAnomalies,
  RISK_SCHEMA_VERSION,
  MAX_RISK,
} from '../../reporting/risk.ts';
import { buildTrendPoints } from '../../reporting/trend.ts';

function entry(
  runId: string,
  startedAt: string,
  passed: number,
  failedCatalogIds: string[] = [],
): HistoryEntry {
  const records = [
    ...Array.from({ length: passed }, (_, i) => ({
      catalogId: `RISK-${String(i + 1).padStart(3, '0')}`,
      kind: 'test' as const,
      title: `Synthetic passed ${i + 1}`,
      file: 'synthetic.ts',
      project: 'chromium-desktop',
      browser: 'chromium',
      tags: [],
      outcome: 'passed',
      expectedStatus: 'passed',
      durationMs: 1,
      retry: 0,
      workerIndex: 0,
      failureSummary: null,
    })),
    ...failedCatalogIds.map((cid) => ({
      catalogId: cid,
      kind: 'test' as const,
      title: `Synthetic failed ${cid}`,
      file: 'synthetic.ts',
      project: 'chromium-desktop',
      browser: 'chromium',
      tags: [],
      outcome: 'failed',
      expectedStatus: 'passed',
      durationMs: 1,
      retry: 0,
      workerIndex: 0,
      failureSummary: 'synthetic failure',
    })),
  ];
  return {
    runId,
    startedAt,
    manifest: {
      schemaVersion: 2,
      generatedAt: startedAt,
      run: { runId, startedAt, durationMs: 1, expectedTests: passed + failedCatalogIds.length, status: 'completed' },
      target: { environment: 'local', safetyClass: 'local', baseUrlHost: '127.0.0.1', production: false },
      gitCommit: null,
      catalogSnapshot: { catalogTotal: 1, automatedTotal: 1, nonRetiredTotal: 1, nonAutomated: 0 },
      projects: ['chromium-desktop'],
      artifactPolicy: { name: 'restricted', trace: 'off', screenshot: 'off', video: 'off', storageState: 'forbidden', consoleLogs: 'off', networkBodies: 'off' },
      coverage: { catalogTotal: 1, nonRetiredTotal: 1, automatedTotal: 1, nonAutomated: 0, plannedEligible: 1, excludedByPolicy: 0, plannedCatalogIds: ['RISK-001'] },
      risk: {} as any,
      excludedByPolicy: [],
      nonAutomatedList: [],
      policyViolations: [],
      totals: { total: passed + failedCatalogIds.length, passed, failed: failedCatalogIds.length, timedOut: 0, skipped: 0, interrupted: 0, flaky: 0 },
      setup: { projects: ['chromium-desktop'], authReuseVariants: [], totals: { total: 0, passed: 0, failed: 0 } },
      tests: records,
    } as any,
  };
}

test.describe('RISK-001 per-test risk and anomaly detection', () => {
  test('schema is pinned', { tag: ['@RISK-001'] }, () => {
    expect(RISK_SCHEMA_VERSION).toBe(1);
    expect(MAX_RISK).toBe(100);
  });

  test('reuses existing evidence — no new store', { tag: ['@RISK-001'] }, () => {
    const history = [
      entry('run1', '2026-09-19T20:00:00.000Z', 10),
      entry('run2', '2026-09-19T21:00:00.000Z', 9, ['RISK-001']),
    ];
    const risks = buildRiskScores(history);
    expect(risks.length).toBeGreaterThan(0);
    for (const r of risks) {
      expect(r.costCents).toBe(0);
      expect(r.aiAssisted).toBe(false);
      expect(r.observedFacts).toBeDefined();
      expect(r.interpretation).toBeDefined();
      expect(r.riskScore).toBeGreaterThanOrEqual(0);
      expect(r.riskScore).toBeLessThanOrEqual(MAX_RISK);
    }
  });

  test('deterministic scores', { tag: ['@RISK-001'] }, () => {
    const history = [
      entry('run1', '2026-09-19T20:00:00.000Z', 10),
      entry('run2', '2026-09-19T21:00:00.000Z', 8, ['RISK-001', 'RISK-002']),
    ];
    const a = buildRiskScores(history).map((r) => `${r.catalogId}:${r.riskScore}:${r.severity}`);
    const b = buildRiskScores(history).map((r) => `${r.catalogId}:${r.riskScore}:${r.severity}`);
    expect(a).toEqual(b);
  });

  test('observedFacts vs interpretation separation', { tag: ['@RISK-001'] }, () => {
    const history = [entry('run1', '2026-09-19T20:00:00.000Z', 10), entry('run2', '2026-09-19T21:00:00.000Z', 9, ['RISK-001'])];
    const risks = buildRiskScores(history);
    const r = risks.find((x) => x.catalogId === 'RISK-001')!;
    expect(r).toBeDefined();
    expect(r.observedFacts.flakeRatePercent).toBeDefined();
    expect(r.observedFacts.regressionCount).toBeDefined();
    expect(r.interpretation).toContain('risk');
    expect(r.observedFacts).not.toEqual(r.interpretation);
    expect(r.factors.flake).toBeDefined();
    expect(r.factors.regression).toBeDefined();
  });

  test('empty history graceful degradation', { tag: ['@RISK-001'] }, () => {
    expect(() => buildRiskScores([])).not.toThrow();
    expect(buildRiskScores([])).toEqual([]);
    expect(() => detectAnomalies([], null)).not.toThrow();
    expect(detectAnomalies([], null)).toEqual([]);
    expect(() => detectAnomalies([{ runId: 'a', passRate: 100 }], null)).not.toThrow();
  });

  test('deterministic anomaly detection', { tag: ['@RISK-001'] }, () => {
    // Trend with variance so stdev >0 and last point is >2 sigma away (z ≈ -61)
    const trend = [
      { runId: 'r1', passRate: 100 },
      { runId: 'r2', passRate: 99 },
      { runId: 'r3', passRate: 101 },
      { runId: 'r4', passRate: 50 },
    ];
    const a = detectAnomalies(trend, null);
    const b = detectAnomalies(trend, null);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
    expect(a[0]!.kind).toBe('pass-rate');
    expect(a[0]!.severity).toBeDefined();

    const metrics = [
      { runId: 'r1', evaluated: 100 },
      { runId: 'r2', evaluated: 100 },
      { runId: 'r3', evaluated: 100 },
      { runId: 'r4', evaluated: 10 },
    ];
    const ma = detectAnomalies(trend, metrics);
    expect(ma.some((x) => x.kind === 'evaluated')).toBe(true);
  });

  test('catalog binding is stable', { tag: ['@RISK-001'] }, () => {
    const item = TEST_CATALOG.find((c) => c.id === 'RISK-001');
    expect(item).toBeDefined();
    expect(item?.status).toBe('automated');
    expect(item?.specPath).toBe('tests/smoke/RISK-001.spec.ts');
  });

  test('dashboard QI exposes risks/anomalies', { tag: ['@RISK-001'] }, async () => {
    const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
    const state: any = buildQualityIntelligenceState();
    expect('risks' in state).toBe(true);
    expect('anomalies' in state).toBe(true);
    // Phase 18.3 (F7): both are Signal envelopes, so the payload is the envelope's `data`.
    expect(state.risks.available ? Array.isArray(state.risks.data) : true).toBe(true);
    expect(state.anomalies.available ? Array.isArray(state.anomalies.data) : true).toBe(true);
    if (state.risks.available) {
      for (const r of state.risks.data) {
        expect(r.catalogId).toBeDefined();
        expect(r.riskScore).toBeGreaterThanOrEqual(0);
        expect(r.observedFacts).toBeDefined();
        expect(r.interpretation).toBeDefined();
        expect(r.costCents).toBe(0);
        expect(r.aiAssisted).toBe(false);
      }
    }
  });

  test('BUILD 6.5 — deterministic domain risk grouping', { tag: ['@RISK-001'] }, () => {
    const history = [
      entry('run1', '2026-09-19T20:00:00.000Z', 10),
      entry('run2', '2026-09-19T21:00:00.000Z', 9, ['RISK-001']),
      entry('run3', '2026-09-19T22:00:00.000Z', 8, ['RISK-002']),
    ];
    const risks = buildRiskScores(history);
    // Group by domain prefix deterministic
    const domainMap: Record<string, { total: number; count: number }> = {};
    for (const r of risks) {
      const code = (r.catalogId || '').split('-')[0] || 'UNK';
      if (!domainMap[code]) domainMap[code] = { total: 0, count: 0 };
      domainMap[code].total += r.riskScore;
      domainMap[code].count += 1;
    }
    const entries = Object.keys(domainMap).map((code) => {
      const e = domainMap[code]!;
      return { code, avg: Math.round(e.total / e.count), count: e.count };
    });
    expect(entries.length).toBeGreaterThan(0);
    // Deterministic: same history → same averages
    const risks2 = buildRiskScores(history);
    const domainMap2: Record<string, { total: number; count: number }> = {};
    for (const r of risks2) {
      const code = (r.catalogId || '').split('-')[0] || 'UNK';
      if (!domainMap2[code]) domainMap2[code] = { total: 0, count: 0 };
      domainMap2[code].total += r.riskScore;
      domainMap2[code].count += 1;
    }
    expect(domainMap).toEqual(domainMap2);
    for (const e of entries) {
      expect(e.avg).toBeGreaterThanOrEqual(0);
      expect(e.avg).toBeLessThanOrEqual(100);
    }
  });

  test('BUILD 6.5 — anomaly badge appears for matching runId', { tag: ['@RISK-001'] }, () => {
    const trend = [
      { runId: 'r1', passRate: 100 },
      { runId: 'r2', passRate: 99 },
      { runId: 'r3', passRate: 101 },
      { runId: 'r4', passRate: 50 },
    ];
    const anomalies = detectAnomalies(trend, null);
    expect(anomalies.length).toBeGreaterThan(0);
    const hasAnomaly = (runId: string) => anomalies.some((a) => a.runId === runId);
    expect(hasAnomaly('r4')).toBe(true);
    expect(hasAnomaly('r1')).toBe(false);
    // Badge helper would show for r4, not r1
    const appSource = readFileSync(join(process.cwd(), 'dashboard', 'web', 'app.js'), 'utf8');
    expect(appSource).toContain('hasAnomaly');
    expect(appSource).toContain('anomalyBadge');
    expect(appSource).toContain('quality.anomaly.badge');
  });

  test('BUILD 6.5 — sparkline point generation', { tag: ['@RISK-001'] }, () => {
    const vals = [100, 90, 80, 70, 60, 50, 40, 30, 20, 10];
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const range = max - min || 1;
    const points = vals.map((v) => {
      const h = 4 + ((v - min) / range) * 28;
      return { h, v };
    });
    expect(points.length).toBe(10);
    expect(points[0]!.h).toBeGreaterThan(points[9]!.h);
    // Empty/insufficient
    expect(vals.slice(-10).length).toBe(10);
    expect([].slice(-10).length).toBe(0);
    const appSource = readFileSync(join(process.cwd(), 'dashboard', 'web', 'app.js'), 'utf8');
    expect(appSource).toContain('quality.metrics.sparklineLabel');
    expect(appSource).toContain('quality.trend.sparklineLabel');
    expect(appSource).toContain('sparkline');
  });

  test('BUILD 6.5 — empty risks/anomalies/metrics handled gracefully', { tag: ['@RISK-001'] }, () => {
    expect(buildRiskScores([])).toEqual([]);
    expect(detectAnomalies([], null)).toEqual([]);
    expect(detectAnomalies([{ runId: 'a', passRate: 100 }], null)).toEqual([]);
    const appSource = readFileSync(join(process.cwd(), 'dashboard', 'web', 'app.js'), 'utf8');
    expect(appSource).toContain('quality.risk.empty');
    expect(appSource).toContain('quality.anomaly.empty');
    expect(appSource).toContain('quality.metrics.empty');
  });

  test('BUILD 6.5 — EN/FR strings exist', { tag: ['@RISK-001'] }, () => {
    const appSource = readFileSync(join(process.cwd(), 'dashboard', 'web', 'app.js'), 'utf8');
    expect(appSource).toContain('Risk by Domain');
    expect(appSource).toContain('Risque par domaine');
    expect(appSource).toContain('anomaly');
    expect(appSource).toContain('anomalie');
    expect(appSource).toContain('Metrics sparkline');
    expect(appSource).toContain('Mini-graphique métriques');
  });

  test('BUILD 6.5 — existing QI API/rendering remains intact', { tag: ['@RISK-001'] }, async () => {
    const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
    const state: any = buildQualityIntelligenceState();
    expect('policy' in state).toBe(true);
    expect('slo' in state).toBe(true);
    expect('metrics' in state).toBe(true);
    expect('recommendations' in state).toBe(true);
    expect('risks' in state).toBe(true);
    expect('anomalies' in state).toBe(true);
    expect('trend' in state).toBe(true);
    const appSource = readFileSync(join(process.cwd(), 'dashboard', 'web', 'app.js'), 'utf8');
    expect(appSource).toContain('qualityIntelligenceNode');
    expect(appSource).toContain('renderTrend');
    expect(appSource).toContain('renderHistory');
  });

  /* --------------------------------------- Phase 18.3 (F7) — fail-closed signal contract --- */

  /**
   * An isolated directory that is always removed, so no test can leak state into another.
   */
  function tempDir(name: string): { dir: string; dispose: () => void } {
    const dir = join(tmpdir(), `cohabit-qi-${name}-${Math.random().toString(36).slice(2)}`);
    mkdirSync(dir, { recursive: true });
    return { dir, dispose: () => rmSync(dir, { recursive: true, force: true }) };
  }

  /**
   * Seed an isolated history store with real-shaped manifests.
   *
   * `recordRunToHistory` refuses a manifest whose record `file` is not absolute, so the spec path is
   * resolved from the process cwd. The directory is always injected, so nothing written here can
   * reach the repository's persistent history (reporting/history-boundary.ts).
   */
  function seedHistory(
    dir: string,
    runs: Array<{ runId: string; startedAt: string; passed: number; failed: number }>,
  ): void {
    const specFile = join(process.cwd(), 'tests', 'smoke', 'RISK-001.spec.ts');
    for (const run of runs) {
      const tests = [
        ...Array.from({ length: run.passed }, (_, i) => ({
          catalogId: `RISK-${String(i + 1).padStart(3, '0')}`,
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
          catalogId: `RISK-${String(run.passed + i + 1).padStart(3, '0')}`,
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
          coverage: { catalogTotal: 1, nonRetiredTotal: 1, automatedTotal: 1, nonAutomated: 0, plannedEligible: 1, excludedByPolicy: 0, plannedCatalogIds: ['RISK-001'] },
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

  /** Two clean execution runs: enough for a baseline/current comparison. */
  function seedTwoRuns(dir: string): void {
    seedHistory(dir, [
      { runId: 'run-1', startedAt: '2026-09-19T20:00:00.000Z', passed: 10, failed: 0 },
      { runId: 'run-2', startedAt: '2026-09-19T21:00:00.000Z', passed: 10, failed: 0 },
    ]);
  }

  test.describe('Phase 18.3 (F7) — fail-closed signal contract', () => {
    test('unseeded evidence is reported as unseeded, never as corruption', { tag: ['@RISK-001'] }, async () => {
      const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
      const history = tempDir('unseeded-history');
      const failures = tempDir('unseeded-failures');
      const metrics = tempDir('unseeded-metrics');
      try {
        const state: any = buildQualityIntelligenceState({
          historyDir: history.dir,
          failuresDir: failures.dir,
          metricsDir: metrics.dir,
        });

        // A fresh checkout is a healthy state with nothing recorded yet — not a fault.
        expect(state.available).toBe(true);
        expect(state.error).toBeNull();
        expect(state.degraded).toEqual([]);
        expect(state.policy.unseeded).toBe(true);
        expect(state.policy.error).toBeNull();
        expect(state.slo.unseeded).toBe(true);
        expect(state.failureClusters.unseeded).toBe(true);
        expect(state.metrics.unseeded).toBe(true);

        // Regression guard: absence of evidence must never be described as corruption.
        expect(JSON.stringify(state)).not.toContain('corrupt');
      } finally {
        history.dispose();
        failures.dispose();
        metrics.dispose();
      }
    });

    test('a corrupt cluster index is a named failure, not an unseeded store', { tag: ['@RISK-001'] }, async () => {
      const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
      const history = tempDir('corrupt-index-history');
      const failures = tempDir('corrupt-index-failures');
      const metrics = tempDir('corrupt-index-metrics');
      try {
        seedTwoRuns(history.dir);
        // The index exists but is unreadable, so the store is present and broken — not absent.
        writeFileSync(join(failures.dir, 'cluster-index.json'), '{ not json', 'utf8');

        const state: any = buildQualityIntelligenceState({
          historyDir: history.dir,
          failuresDir: failures.dir,
          metricsDir: metrics.dir,
        });

        expect(state.available).toBe(true);
        expect(state.error).toBeNull();
        // Defect density reads the index for its run count, so it is the signal that fails.
        expect(state.degraded).toEqual(['slo.defectDensity']);
        expect(state.slo.available).toBe(true);
        expect(state.slo.data.defectDensity).toBeNull();
        expect(state.slo.data.flake).not.toBeNull();
      } finally {
        history.dispose();
        failures.dispose();
        metrics.dispose();
      }
    });

    test('a corrupt cluster record fails every signal that reads it', { tag: ['@RISK-001'] }, async () => {
      const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
      const history = tempDir('corrupt-record-history');
      const failures = tempDir('corrupt-record-failures');
      const metrics = tempDir('corrupt-record-metrics');
      try {
        seedTwoRuns(history.dir);
        new FailuresStore(failures.dir).recordRun(
          [
            {
              clusterId: 'AF-0000000001',
              signature: 'expected 2 to be 3',
              catalogId: 'RISK-001',
              failureClass: 'assertion',
              affectedTests: ['RISK-001'],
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
        // Corrupt the immutable record after a valid index was derived from it.
        writeFileSync(join(failures.dir, 'records', 'run-1.json'), '{ corrupt', 'utf8');

        const state: any = buildQualityIntelligenceState({
          historyDir: history.dir,
          failuresDir: failures.dir,
          metricsDir: metrics.dir,
        });

        expect(state.available).toBe(true);
        expect(state.error).toBeNull();
        expect(state.degraded).toEqual(['failureClusters', 'recurrence', 'slo.defectDensity']);
        for (const name of ['failureClusters', 'recurrence']) {
          expect(state[name].available).toBe(false);
          expect(state[name].unseeded).toBe(false);
          expect(state[name].error).toContain('cluster-index.json');
          expect(state[name].data).toBeNull();
        }
        expect(state.slo.data.defectDensity).toBeNull();
        // Flake reads only the quarantine registry, so it must survive a broken failure store.
        expect(state.slo.data.flake).not.toBeNull();
      } finally {
        history.dispose();
        failures.dispose();
        metrics.dispose();
      }
    });

    test('a corrupt metrics index fails metrics instead of silently nulling alerts', { tag: ['@RISK-001'] }, async () => {
      const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
      const history = tempDir('corrupt-metrics-history');
      const failures = tempDir('corrupt-metrics-failures');
      const metrics = tempDir('corrupt-metrics-store');
      try {
        seedTwoRuns(history.dir);
        writeFileSync(join(metrics.dir, 'metrics-store.json'), '{ not json', 'utf8');

        const state: any = buildQualityIntelligenceState({
          historyDir: history.dir,
          failuresDir: failures.dir,
          metricsDir: metrics.dir,
        });

        expect(state.available).toBe(true);
        expect(state.degraded).toEqual(['metrics']);
        expect(state.metrics.available).toBe(false);
        expect(state.metrics.unseeded).toBe(false);
        expect(state.metrics.error).toContain('metrics-store.json');
        expect(state.metrics.data).toBeNull();
        // With no readable record there is nothing to evaluate, so alerts are unseeded rather than
        // a bare null that cannot be distinguished from "no rules configured".
        expect(state.alerts.unseeded).toBe(true);
        expect(state.alerts.error).toBeNull();
      } finally {
        history.dispose();
        failures.dispose();
        metrics.dispose();
      }
    });

    test('a corrupt quarantine registry fails flake without taking defect density with it', { tag: ['@RISK-001'] }, async () => {
      const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
      const history = tempDir('corrupt-quarantine-history');
      const failures = tempDir('corrupt-quarantine-failures');
      const metrics = tempDir('corrupt-quarantine-metrics');
      const quarantine = tempDir('corrupt-quarantine-registry');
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
        expect(state.slo.available).toBe(true);
        expect(state.slo.data.flake).toBeNull();
        expect(state.slo.data.defectDensity).toBeNull();
      } finally {
        history.dispose();
        failures.dispose();
        metrics.dispose();
        quarantine.dispose();
      }
    });

    test('an absent quarantine file is an empty registry, not missing evidence', { tag: ['@RISK-001'] }, async () => {
      const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
      const history = tempDir('no-quarantine-history');
      const failures = tempDir('no-quarantine-failures');
      const metrics = tempDir('no-quarantine-metrics');
      try {
        seedTwoRuns(history.dir);

        const state: any = buildQualityIntelligenceState({
          historyDir: history.dir,
          failuresDir: failures.dir,
          metricsDir: metrics.dir,
          quarantinePath: join(failures.dir, 'does-not-exist.json'),
        });

        // Nothing is quarantined is a healthy, computable state — so flake analytics still resolve.
        expect(state.slo.data.flake).not.toBeNull();
        expect(state.slo.data.flake.quarantinedIds).toEqual([]);
        expect(state.degraded).not.toContain('slo.flake');
      } finally {
        history.dispose();
        failures.dispose();
        metrics.dispose();
      }
    });

    test('a corrupt history store fails the whole panel closed', { tag: ['@RISK-001'] }, async () => {
      const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
      const history = tempDir('corrupt-history');
      const failures = tempDir('corrupt-history-failures');
      const metrics = tempDir('corrupt-history-metrics');
      try {
        writeFileSync(join(history.dir, 'index.json'), '{ not json', 'utf8');

        const state: any = buildQualityIntelligenceState({
          historyDir: history.dir,
          failuresDir: failures.dir,
          metricsDir: metrics.dir,
        });

        // History is required: without it there is nothing to compare, so the panel is unavailable
        // rather than quietly showing a partial view.
        expect(state.available).toBe(false);
        expect(state.error).toContain('history store is corrupt or unreadable');
        expect(state.policy.available).toBe(false);
        expect(state.slo.available).toBe(false);
        expect(state.trend.available).toBe(false);
        // Every signal still carries the envelope, so no consumer meets a bare null.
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

    test('advisory failures never clear availability, required ones always do', { tag: ['@RISK-001'] }, async () => {
      const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
      const history = tempDir('gating-history');
      const failures = tempDir('gating-failures');
      const metrics = tempDir('gating-metrics');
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

  /* ------------------------- Phase 18.4 (S6) — render-only dashboard client --- */

  test('Phase 18.4 (S6) — client recomputation literals are gone from app.js', { tag: ['@RISK-001'] }, () => {
    const appSource = readFileSync(join(process.cwd(), 'dashboard', 'web', 'app.js'), 'utf8');
    // Removed verdict/threshold recomputation: the latest-run verdict lives in one helper,
    // trend tones come from engine outcome verdicts, and budget/heatmap tones carry no
    // re-thresholded numbers.
    for (const forbidden of [
      'rateTone',
      'verdictTone',
      'verdictReasons',
      'point.passRate > 0',
      'consumed >= 100',
      'consumed >= 50',
      '100 - consumed',
      'd.avg >= 70',
      'd.avg >= 40',
    ]) {
      expect(appSource).not.toContain(forbidden);
    }
  });

  test('Phase 18.4 (S6) — client renders engine verdicts through one shared helper', { tag: ['@RISK-001'] }, () => {
    const appSource = readFileSync(join(process.cwd(), 'dashboard', 'web', 'app.js'), 'utf8');
    // One shared latest-run verdict helper serving every section.
    expect(appSource).toContain('function latestRunVerdict()');
    // Trend tones keyed on the engine point verdict via the shared helper, not a re-thresholded pass rate.
    expect(appSource).toContain('function trendSegmentTone(point)');
    expect(appSource).toContain('trendSegmentTone(point)');
    // Panel verdict projects engine booleans; reasons render engine verdicts verbatim.
    expect(appSource).toContain('gateFailed || policyBad');
    expect(appSource).toContain('qi.slo.met ?');
    expect(appSource).toContain('qi.failureGate.failed ?');
    // Budget bar reads the engine remainder directly.
    expect(appSource).toContain('qi.slo.errorBudgetRemainingPercent');
    // Risk and recommendation cards map the engine severity verbatim.
    expect(appSource).toContain("r.severity === 'high'");
    expect(appSource).toContain("r.severity === 'critical'");
    // Heatmap tone keys on the worst engine severity, and i18n contracts are untouched.
    expect(appSource).toContain("worst === 'high'");
    expect(appSource).toContain('quality.risk.levelHigh');
    expect(appSource).toContain('Risque par domaine');
  });

  test('Phase 18.4 (S6) — trend points carry the exact engine fields the client mapping branches on', {
    tag: ['@RISK-001'],
  }, () => {
    // The client tone mapping reads point.green, point.timedOut, point.failed,
    // point.interrupted and point.passRate. This pins the engine side of that contract:
    // the branch-determinant fields take the asserted values for seeded histories.
    const green = entry('green-1', '2026-09-19T20:00:00.000Z', 1);
    const greenPoints = buildTrendPoints([green]);
    expect(greenPoints).toHaveLength(1);
    expect(greenPoints[0]!.green).toBe(true);
    expect(greenPoints[0]!.passRate).toBe(100);
    expect(greenPoints[0]!.timedOut).toBe(0);
    expect(greenPoints[0]!.failed).toBe(0);
    expect(greenPoints[0]!.interrupted).toBe(0);

    // A failing run with passes is NOT green and carries nonzero failures with zero timeouts:
    // the engine-truthful mapping renders it failed-toned (previously timeout-toned).
    const failing = entry('fail-1', '2026-09-19T21:00:00.000Z', 9, ['RISK-010']);
    const failingPoints = buildTrendPoints([failing]);
    expect(failingPoints).toHaveLength(1);
    expect(failingPoints[0]!.green).toBe(false);
    expect(failingPoints[0]!.passRate).toBe(90);
    expect(failingPoints[0]!.failed).toBe(1);
    expect(failingPoints[0]!.timedOut).toBe(0);
    expect(failingPoints[0]!.interrupted).toBe(0);

    // An all-failed run has a zero pass rate: failed-toned under both mappings.
    const failedIds = Array.from({ length: 10 }, (_, i) => `RISK-${String(i + 1).padStart(3, '0')}`);
    const allFailed = entry('fail-2', '2026-09-19T22:00:00.000Z', 0, failedIds);
    const allFailedPoints = buildTrendPoints([allFailed]);
    expect(allFailedPoints).toHaveLength(1);
    expect(allFailedPoints[0]!.green).toBe(false);
    expect(allFailedPoints[0]!.passRate).toBe(0);
  });
});
