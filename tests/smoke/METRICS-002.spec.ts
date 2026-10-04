/**
 * METRICS-002 — the alert engine evaluates registered rules against the latest
 * run record and decides the gate deterministically.
 *
 * The alert half of the metrics engine (rule normalization, deep field resolution,
 * six-operator numeric comparison, and the exit decision) lives in the pure module
 * reporting/metrics-alerts.ts; the CLI owns wall-clock stamps and artifact writes.
 * This spec pins the pure contract so consumers cannot drift silently: semantics are
 * copied verbatim from the command and must stay identical. Everything evaluates in
 * memory on a fabricated record — no store, no filesystem, no environment, no wall
 * clock — with negative controls proving every detector stays quiet on clean input.
 *
 * The dashboard is the module's second consumer (ADR-0034): it evaluates the same latest
 * metrics record from the same rules config, so both produce identical fired alerts. The
 * dashboard-delegation test below is what keeps a third, private copy of the evaluation
 * logic from reappearing there.
 */

import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import { buildMetricsRecord, type MetricsRecord } from '../../reporting/metrics.ts';
import { recordRunToHistory } from '../../reporting/history-boundary.ts';
import {
  METRICS_ALERT_SCHEMA_VERSION,
  normalizeRules,
  resolveField,
  compare,
  evaluateAlertRules,
  decideExitCode,
  loadAlertRules,
  type MetricsAlertRule,
  type MetricsAlertRecord,
} from '../../reporting/metrics-alerts.ts';

function runRecord(runId: string, suite: { total: number; passed: number; failed: number; timedOut: number }): MetricsRecord {
  return buildMetricsRecord(
    {
      run: {
        runId,
        startedAt: '2026-09-24T10:00:00.000Z',
        durationMs: 1000,
        expectedTests: suite.total,
        status: suite.failed > 0 ? 'failed' : 'passed',
      },
      gitCommit: '0123456789abcdef0123456789abcdef01234567',
      target: { environment: 'local', baseUrlHost: '127.0.0.1:4173' },
      totals: {
        total: suite.total,
        passed: suite.passed,
        failed: suite.failed,
        timedOut: suite.timedOut,
        skipped: 0,
        interrupted: 0,
        flaky: 0,
        expectedTests: suite.total,
      },
      setup: { total: 1, passed: 1, failed: 0 },
      policyViolations: [],
    },
    { generatedAt: '2026-09-24T10:01:00.000Z', results: [] },
  );
}

function firedAlert(severity: string): MetricsAlertRecord {
  return {
    schemaVersion: METRICS_ALERT_SCHEMA_VERSION,
    ruleId: 'METRICS-ALERT-TEST',
    rule: 'Test rule',
    severity,
    field: 'suite.failed',
    value: 3,
    threshold: 0,
    op: '>',
    runId: 'run-alert-001',
  };
}

/** An isolated directory that is always removed, so no test can leak state into another. */
function tempDir(name: string): { dir: string; dispose: () => void } {
  const dir = join(tmpdir(), `cohabit-alerts-${name}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  return { dir, dispose: () => rmSync(dir, { recursive: true, force: true }) };
}

/**
 * Seed an isolated history store with two clean execution runs.
 *
 * `recordRunToHistory` refuses a manifest whose record `file` is not absolute, so the spec path is
 * resolved from the process cwd. The directory is always injected, so nothing written here can
 * reach the repository's persistent history (reporting/history-boundary.ts).
 */
function seedTwoRuns(dir: string): void {
  const specFile = join(process.cwd(), 'tests', 'smoke', 'METRICS-002.spec.ts');
  const runs = [
    { runId: 'run-1', startedAt: '2026-09-19T20:00:00.000Z' },
    { runId: 'run-2', startedAt: '2026-09-19T21:00:00.000Z' },
  ];
  for (const run of runs) {
    const tests = Array.from({ length: 10 }, (_, i) => ({
      catalogId: `METRICS-${String(i + 1).padStart(3, '0')}`,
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
    }));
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
        coverage: { catalogTotal: 1, nonRetiredTotal: 1, automatedTotal: 1, nonAutomated: 0, plannedEligible: 1, excludedByPolicy: 0, plannedCatalogIds: ['METRICS-002'] },
        risk: {},
        excludedByPolicy: [],
        nonAutomatedList: [],
        policyViolations: [],
        totals: { total: tests.length, passed: tests.length, failed: 0, timedOut: 0, skipped: 0, interrupted: 0, flaky: 0 },
        setup: { projects: ['chromium-desktop'], authReuseVariants: [], totals: { total: 0, passed: 0, failed: 0 } },
        tests,
      } as never,
      dir,
    );
  }
}

test.describe('METRICS-002 metrics alert engine contract', () => {
  test('schema pin: the alert schema is version 1 and a missing or empty rules config normalizes to no rules', { tag: ['@METRICS-002'] }, () => {
    expect(METRICS_ALERT_SCHEMA_VERSION).toBe(1);
    for (const raw of [undefined, null, {}, { rules: undefined }, { rules: [] }]) {
      const normalized = normalizeRules(raw);
      expect(normalized.schemaVersion).toBe(1);
      expect(normalized.rules).toEqual([]);
    }
    const roundTrip = normalizeRules({
      schemaVersion: METRICS_ALERT_SCHEMA_VERSION,
      rules: [{ id: 'ALERT-A', field: 'suite.failed', op: '>', threshold: 0, severity: 'warning' }],
    });
    expect(roundTrip.schemaVersion).toBe(1);
    expect(roundTrip.rules).toHaveLength(1);
  });

  test('resolveField: dot paths resolve deep values and a missing branch yields undefined', { tag: ['@METRICS-002'] }, () => {
    const record = { suite: { failed: 2, passed: 1 }, run: { status: 'passed' } };
    expect(resolveField(record, 'suite.failed')).toBe(2);
    expect(resolveField(record, 'suite.passed')).toBe(1);
    expect(resolveField(record, 'run.status')).toBe('passed');
    expect(resolveField(record, 'suite.missing')).toBeUndefined();
    expect(resolveField(record, 'missing.branch.deeper')).toBeUndefined();
    expect(resolveField(record, '')).toBeUndefined();
  });

  test('compare: each operator fires only in its own direction and non-numeric values never fire', { tag: ['@METRICS-002'] }, () => {
    expect(compare(5, '>', 4)).toBe(true);
    expect(compare(5, '>', 5)).toBe(false);
    expect(compare(5, '>=', 5)).toBe(true);
    expect(compare(4, '>=', 5)).toBe(false);
    expect(compare(4, '<', 5)).toBe(true);
    expect(compare(4, '<', 4)).toBe(false);
    expect(compare(4, '<=', 4)).toBe(true);
    expect(compare(5, '<=', 4)).toBe(false);
    expect(compare(4, '==', 4)).toBe(true);
    expect(compare(4, '==', 5)).toBe(false);
    expect(compare(4, '!=', 5)).toBe(true);
    expect(compare(4, '!=', 4)).toBe(false);
    expect(compare('nope', '>', 0)).toBe(false);
    expect(compare(Number.NaN, '<', 1)).toBe(false);
    expect(compare(undefined, '>', 0)).toBe(false);
    expect(compare(4, '~unknown~', 4)).toBe(false);
  });

  test('evaluateAlertRules: fires only the satisfying rule, in rule order, with deterministic fields and never committedAt', { tag: ['@METRICS-002'] }, () => {
    const record = runRecord('run-alert-001', { total: 5, passed: 2, failed: 3, timedOut: 0 });
    const rules: MetricsAlertRule[] = [
      { id: 'ALERT-A', description: 'Failures are flagged', field: 'suite.failed', op: '>', threshold: 0, severity: 'warning' },
      { id: 'ALERT-B', description: 'Failure count is high', field: 'suite.failed', op: '>', threshold: 10, severity: 'critical' },
    ];
    const fired = evaluateAlertRules(record, rules);
    expect(fired).toHaveLength(1);
    const alert = fired[0];
    expect(alert).toBeDefined();
    expect(alert?.schemaVersion).toBe(METRICS_ALERT_SCHEMA_VERSION);
    expect(alert?.ruleId).toBe('ALERT-A');
    expect(alert?.rule).toBe('Failures are flagged');
    expect(alert?.severity).toBe('warning');
    expect(alert?.field).toBe('suite.failed');
    expect(alert?.value).toBe(3);
    expect(alert?.threshold).toBe(0);
    expect(alert?.op).toBe('>');
    expect(alert?.runId).toBe('run-alert-001');
    expect('committedAt' in (alert as MetricsAlertRecord)).toBe(false);
  });

  test('decideExitCode: green by default, exits 1 on store failure, and gates critical alerts only on demand', { tag: ['@METRICS-002'] }, () => {
    const critical = firedAlert('critical');
    const warning = firedAlert('warning');
    expect(decideExitCode({ storeFailures: [], firedAlerts: [], failOnCritical: false })).toBe(0);
    expect(decideExitCode({ storeFailures: [], firedAlerts: [warning], failOnCritical: false })).toBe(0);
    expect(decideExitCode({ storeFailures: [], firedAlerts: [critical], failOnCritical: false })).toBe(0);
    expect(decideExitCode({ storeFailures: ['index references missing record x.json'], firedAlerts: [], failOnCritical: false })).toBe(1);
    expect(decideExitCode({ storeFailures: [], firedAlerts: [critical], failOnCritical: true })).toBe(1);
    expect(decideExitCode({ storeFailures: [], firedAlerts: [], failOnCritical: true })).toBe(0);
  });

  test('negative controls: a fully green record fires none of the production rule shapes', { tag: ['@METRICS-002'] }, () => {
    const clean = runRecord('run-clean-001', { total: 5, passed: 5, failed: 0, timedOut: 0 });
    const rules: MetricsAlertRule[] = [
      { id: 'METRICS-ALERT-001', field: 'suite.failed', op: '>', threshold: 0, severity: 'critical' },
      { id: 'METRICS-ALERT-002', field: 'suite.timedOut', op: '>', threshold: 0, severity: 'critical' },
      { id: 'METRICS-ALERT-003', field: 'suite.passed', op: '<', threshold: 1, severity: 'critical' },
    ];
    expect(evaluateAlertRules(clean, rules)).toEqual([]);
  });

  test('rule action is declared and survives normalization instead of vanishing as an untyped extra', { tag: ['@METRICS-002'] }, () => {
    const normalized = normalizeRules({
      schemaVersion: METRICS_ALERT_SCHEMA_VERSION,
      rules: [{ id: 'ALERT-A', field: 'suite.failed', op: '>', threshold: 0, severity: 'critical', action: 'record' }],
    });
    expect(normalized.rules[0]?.action).toBe('record');

    // `record` is the only supported action (ADR-0024 keeps delivery local-only), so the declared
    // union is exhaustive rather than a free-form string that any config could smuggle through.
    const rule: MetricsAlertRule = { id: 'ALERT-B', field: 'suite.failed', op: '>', threshold: 0, severity: 'critical', action: 'record' };
    expect(rule.action).toBe('record');

    // The action is rule metadata only: it must not leak into the persisted record shape, which is
    // what the CLI writes to reporting/metrics/alerts/*.json.
    const fired = evaluateAlertRules(runRecord('run-action-001', { total: 5, passed: 2, failed: 3, timedOut: 0 }), [
      { id: 'ALERT-A', field: 'suite.failed', op: '>', threshold: 0, severity: 'critical', action: 'record' },
    ]);
    expect(fired).toHaveLength(1);
    expect('action' in (fired[0] as MetricsAlertRecord)).toBe(false);
  });

  test('the shipped rules config fires exactly the expected rules, in config order, against real records', { tag: ['@METRICS-002'] }, () => {
    const raw = JSON.parse(readFileSync(join(process.cwd(), 'reporting', 'metrics', 'rules.json'), 'utf8')) as unknown;
    const { schemaVersion, rules } = normalizeRules(raw);
    expect(schemaVersion).toBe(METRICS_ALERT_SCHEMA_VERSION);
    expect(rules.map((r) => r.id)).toEqual(['METRICS-ALERT-001', 'METRICS-ALERT-002', 'METRICS-ALERT-003']);
    expect(rules.map((r) => r.field)).toEqual(['suite.failed', 'suite.timedOut', 'suite.passed']);
    expect(rules.every((r) => r.severity === 'critical')).toBe(true);
    expect(rules.every((r) => r.action === 'record')).toBe(true);

    // Failures and timeouts both fire; the zero-pass rule stays quiet because tests did pass.
    const failing = evaluateAlertRules(runRecord('run-prod-a', { total: 5, passed: 2, failed: 3, timedOut: 1 }), rules);
    expect(failing.map((a) => a.ruleId)).toEqual(['METRICS-ALERT-001', 'METRICS-ALERT-002']);
    expect(failing.map((a) => a.rule)).toEqual(['Any run with test failures is flagged.', 'Any run with timed-out tests is flagged.']);

    // Zero passes fires only the third rule — the case no other test proves against the real config.
    const nothingPassed = evaluateAlertRules(runRecord('run-prod-b', { total: 5, passed: 0, failed: 0, timedOut: 0 }), rules);
    expect(nothingPassed.map((a) => a.ruleId)).toEqual(['METRICS-ALERT-003']);

    // Negative control on the real config.
    expect(evaluateAlertRules(runRecord('run-prod-c', { total: 5, passed: 5, failed: 0, timedOut: 0 }), rules)).toEqual([]);
  });

  test('the dashboard delegates to the engine and no longer carries its own alert evaluation', { tag: ['@METRICS-002'] }, async () => {
    const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
    const state = buildQualityIntelligenceState() as any;
    expect('alerts' in state).toBe(true);

    // Phase 18.3 (F7): `alerts` is a Signal envelope. An unseeded store or a missing rules config
    // resolves to `unseeded` — a healthy "nothing to evaluate" state with no error — rather than the
    // bare `null` that could not be told apart from a broken one.
    if (state.alerts.unseeded) {
      expect(state.alerts.available).toBe(false);
      expect(state.alerts.error).toBeNull();
      expect(state.alerts.data).toBeNull();
    } else {
      const shipped = normalizeRules(JSON.parse(readFileSync(join(process.cwd(), 'reporting', 'metrics', 'rules.json'), 'utf8')) as unknown);
      expect(state.alerts.available).toBe(true);
      expect(state.alerts.data.schemaVersion).toBe(METRICS_ALERT_SCHEMA_VERSION);
      // `checked` is the rules-config count, so the dashboard reports what it actually evaluated.
      expect(state.alerts.data.checked).toBe(shipped.rules.length);
      expect(Array.isArray(state.alerts.data.fired)).toBe(true);
      expect(state.alerts.data.fired.length).toBeLessThanOrEqual(state.alerts.data.checked);
      for (const alert of state.alerts.data.fired as MetricsAlertRecord[]) {
        expect(alert.schemaVersion).toBe(METRICS_ALERT_SCHEMA_VERSION);
        expect(typeof alert.ruleId).toBe('string');
        expect(typeof alert.rule).toBe('string');
        expect(typeof alert.severity).toBe('string');
        expect(typeof alert.field).toBe('string');
        expect(typeof alert.op).toBe('string');
        expect(typeof alert.threshold).toBe('number');
        expect(typeof alert.runId).toBe('string');
        // The engine's record shape, verbatim: no wall clock, and none of the old per-rule
        // `triggered`/`description` fields the dashboard used to invent. Their absence is the
        // regression guard against the duplicated evaluator creeping back in.
        expect('committedAt' in alert).toBe(false);
        expect('triggered' in alert).toBe(false);
        expect('description' in alert).toBe(false);
        // Every fired alert must trace back to a rule in the shipped config.
        expect(shipped.rules.some((r) => r.id === alert.ruleId && r.field === alert.field && r.op === alert.op && r.threshold === alert.threshold)).toBe(true);
      }
    }

    // The renderer must not compare rules either — it only reads the engine's `fired` records.
    // The filtered per-rule list is the removed duplicate, so its absence is the renderer guard.
    const appSource = readFileSync(join(process.cwd(), 'dashboard', 'web', 'app.js'), 'utf8');
    expect(appSource).toContain('quality.alerts.fired');
    expect(appSource).toContain('qi.alerts.fired');
    expect(appSource).not.toContain('qi.alerts.filter');
  });

  test('Phase 18.3 (F7) — a corrupt metrics store fails loudly instead of silently nulling alerts', { tag: ['@METRICS-002'] }, async () => {
    const { buildQualityIntelligenceState } = await import('../../dashboard/server.ts');
    const history = tempDir('corrupt-alerts-history');
    const failures = tempDir('corrupt-alerts-failures');
    const metrics = tempDir('corrupt-alerts-metrics');
    try {
      seedTwoRuns(history.dir);
      writeFileSync(join(metrics.dir, 'metrics-store.json'), '{ not json', 'utf8');

      const state = buildQualityIntelligenceState({
        historyDir: history.dir,
        failuresDir: failures.dir,
        metricsDir: metrics.dir,
      }) as any;

      // Before Phase 18.3 a corrupt metrics index produced `alerts: null` with no reason, identical
      // to a healthy store with no rules configured. Now the failure is named.
      expect(state.metrics.available).toBe(false);
      expect(state.metrics.unseeded).toBe(false);
      expect(state.metrics.error).toContain('metrics-store.json');
      expect(state.degraded).toContain('metrics');
      // Alerts have no readable record to evaluate, so they are unseeded — and that state is
      // distinguishable from the metrics failure above.
      expect(state.alerts.unseeded).toBe(true);
      expect(state.alerts.error).toBeNull();
    } finally {
      history.dispose();
      failures.dispose();
      metrics.dispose();
    }
  });

  test('catalog binding: METRICS-002 is present in the catalog and bound to its spec', { tag: ['@METRICS-002'] }, () => {
    const entry = TEST_CATALOG.find((c) => c.id === 'METRICS-002');
    expect(entry).toBeDefined();
    expect(entry?.status).toBe('automated');
    expect(entry?.specPath).toBe('tests/smoke/METRICS-002.spec.ts');
  });

  test('Phase 18.4 (S8) — loadAlertRules centralizes rules file loading', { tag: ['@METRICS-002'] }, () => {
    const store = tempDir('alert-rules-loader');
    try {
      // An absent file is not an error: null means unconfigured, never corrupt.
      expect(loadAlertRules(join(store.dir, 'does-not-exist.json'))).toBeNull();

      // A valid config normalizes exactly like normalizeRules.
      const rule = { id: 'R1', severity: 'critical', field: 'suite.failed', op: '>', threshold: 0 };
      const configPath = join(store.dir, 'rules.json');
      writeFileSync(configPath, JSON.stringify({ schemaVersion: 1, rules: [rule] }), 'utf8');
      expect(loadAlertRules(configPath)).toEqual({ schemaVersion: 1, rules: [rule] });

      // A present-but-malformed file throws the raw parse error (callers surface it as corruption).
      const corruptPath = join(store.dir, 'corrupt.json');
      writeFileSync(corruptPath, '{ not json', 'utf8');
      expect(() => loadAlertRules(corruptPath)).toThrow();

      // The shipped config loads through the same loader.
      const shipped = loadAlertRules(join(process.cwd(), 'reporting', 'metrics', 'rules.json'));
      expect(shipped?.rules.map((r) => r.id)).toEqual(['METRICS-ALERT-001', 'METRICS-ALERT-002', 'METRICS-ALERT-003']);
    } finally {
      store.dispose();
    }
  });

  test('Phase 18.4 (S8) — every rules.json reader delegates to loadAlertRules', { tag: ['@METRICS-002'] }, () => {
    const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
    expect(serverSource).toContain('loadAlertRules(alertRulesPath)');
    expect(serverSource).not.toContain('normalizeRules(JSON.parse(readFileSync(alertRulesPath)');

    const cliSource = readFileSync(join(process.cwd(), 'scripts', 'eval-alerts.ts'), 'utf8');
    expect(cliSource).toContain('loadAlertRules(RULES_PATH)');
    expect(cliSource).not.toContain('JSON.parse(readFileSync(RULES_PATH)');

    const perfSource = readFileSync(join(process.cwd(), 'scripts', 'perf-dashboard.ts'), 'utf8');
    expect(perfSource).toContain('loadAlertRules(RULES_PATH)');
    expect(perfSource).not.toContain('JSON.parse(readFileSync(RULES_PATH)');
  });
});