/**
 * METRICS-002 — the alert engine evaluates registered rules against the latest
 * run record and decides the gate deterministically.
 *
 * The alert half of the metrics engine (rule normalization, deep field resolution,
 * six-operator numeric comparison, and the exit decision) lives in the pure module
 * reporting/metrics-alerts.ts; the CLI owns wall-clock stamps and artifact writes.
 * This spec pins the pure contract so the CLI cannot drift silently: semantics are
 * copied verbatim from the command and must stay identical. Everything evaluates in
 * memory on a fabricated record — no store, no filesystem, no environment, no wall
 * clock — with negative controls proving every detector stays quiet on clean input.
 */

import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import { buildMetricsRecord, type MetricsRecord } from '../../reporting/metrics.ts';
import {
  METRICS_ALERT_SCHEMA_VERSION,
  normalizeRules,
  resolveField,
  compare,
  evaluateAlertRules,
  decideExitCode,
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

  test('catalog binding: METRICS-002 is present in the catalog and bound to its spec', { tag: ['@METRICS-002'] }, () => {
    const entry = TEST_CATALOG.find((c) => c.id === 'METRICS-002');
    expect(entry).toBeDefined();
    expect(entry?.status).toBe('automated');
    expect(entry?.specPath).toBe('tests/smoke/METRICS-002.spec.ts');
  });
});