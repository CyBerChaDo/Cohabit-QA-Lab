/**
 * Metrics alert evaluation — the pure, tested half of the alert engine.
 *
 * The CLI tool (scripts/eval-alerts.ts) owns filesystem output; this module owns
 * alert evaluation so the contract cannot drift silently. METRICS-002 pins the
 * contract: rule normalization, deep field resolution, numeric comparison across
 * all six operators, and the exit decision that turns fired alerts into a gate.
 *
 * Semantics are copied verbatim from the original scripts/eval-alerts.ts so the
 * CLI behavior is preserved exactly; evaluateAlertRules simply extracts the
 * in-memory logic (no committedAt, no wall clock, no filesystem, no process.env).
 * Delivery stays local-only by default (ADR-0024): alerts are recorded as JSON
 * artifacts by the CLI, never posted to an external provider.
 *
 * ADR-0034 records this split and the pinning test.
 */

import { existsSync, readFileSync } from 'node:fs';
import type { MetricsRecord } from './metrics.ts';

export const METRICS_ALERT_SCHEMA_VERSION = 1 as const;

export interface MetricsAlertRule {
  id: string;
  description?: string;
  severity: string;
  field: string;
  op: string;
  threshold: number;
  /**
   * What the rule asks the operator to do when it fires, carried from the rules config.
   *
   * `record` is the only supported action: delivery stays local-only by default (ADR-0024), so a
   * fired alert is written to the CLI's JSON artifact and printed — never posted anywhere. Declaring
   * it here keeps the config field visible and typed instead of surviving only as an unvalidated
   * runtime extra; it deliberately does not reach `MetricsAlertRecord`, so the persisted artifact
   * shape and the schema version are unaffected.
   */
  action?: 'record';
}

export interface MetricsAlertRecord {
  schemaVersion: typeof METRICS_ALERT_SCHEMA_VERSION;
  ruleId: string;
  rule: string;
  severity: string;
  field: string;
  value: unknown;
  threshold: number;
  op: string;
  runId: string;
}

export interface DecideExitCodeInput {
  storeFailures: string[];
  firedAlerts: MetricsAlertRecord[];
  failOnCritical: boolean;
}

/**
 * Phase 18.4 (S8) — the single authority for loading alert rules.
 *
 * Reads and parses a rules.json file, then normalizes it exactly as `normalizeRules` does.
 * An absent file yields null — unconfigured alerting is unseeded, never corrupt — so callers
 * keep their own absent-vs-present distinction. A present but unreadable or malformed file
 * throws the underlying read/parse error unwrapped, so each caller's corruption message and
 * exit behavior stay exactly as before. No caching, no schema change.
 */
export function loadAlertRules(path: string): { schemaVersion: number; rules: MetricsAlertRule[] } | null {
  if (!existsSync(path)) return null;
  return normalizeRules(JSON.parse(readFileSync(path, 'utf8')) as unknown);
}

/** Normalize raw rules config (a missing/empty config yields schemaVersion 1 and no rules). */
export function normalizeRules(raw: unknown): { schemaVersion: number; rules: MetricsAlertRule[] } {
  if (raw === undefined || raw === null || typeof raw !== 'object') {
    return { schemaVersion: METRICS_ALERT_SCHEMA_VERSION, rules: [] };
  }
  const candidate = raw as { schemaVersion?: unknown; rules?: unknown };
  if (!Array.isArray(candidate.rules)) {
    return { schemaVersion: METRICS_ALERT_SCHEMA_VERSION, rules: [] };
  }
  return {
    schemaVersion: typeof candidate.schemaVersion === 'number' ? candidate.schemaVersion : METRICS_ALERT_SCHEMA_VERSION,
    rules: candidate.rules as MetricsAlertRule[],
  };
}

/** Resolve a dot-separated field path against a record; undefined when a branch is missing. */
export function resolveField(record: object, path: string): unknown {
  const parts = path.split('.');
  let cur: unknown = record;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

/** Numeric comparison for one operator; non-numeric values never fire. */
export function compare(value: unknown, op: string, threshold: number): boolean {
  const n = typeof value === 'number' ? value : Number(value);
  if (Number.isNaN(n)) return false;
  switch (op) {
    case '>': return n > threshold;
    case '>=': return n >= threshold;
    case '<': return n < threshold;
    case '<=': return n <= threshold;
    case '==': return n === threshold;
    case '!=': return n !== threshold;
    default: return false;
  }
}

/** Evaluate every rule against the latest record; returns the fired alerts, in rule order. */
export function evaluateAlertRules(latestRecord: MetricsRecord, rules: MetricsAlertRule[]): MetricsAlertRecord[] {
  const fired: MetricsAlertRecord[] = [];
  for (const rule of rules) {
    const value = resolveField(latestRecord, rule.field);
    const triggered = compare(value, rule.op, rule.threshold);
    if (triggered) {
      fired.push({
        schemaVersion: METRICS_ALERT_SCHEMA_VERSION,
        ruleId: rule.id,
        rule: rule.description ?? rule.id,
        severity: rule.severity,
        field: rule.field,
        value,
        threshold: rule.threshold,
        op: rule.op,
        runId: latestRecord.runId,
      });
    }
  }
  return fired;
}

/** Decide the CLI exit code: store corruption fails closed, critical alerts gate only on demand. */
export function decideExitCode(input: DecideExitCodeInput): number {
  if (input.storeFailures.length > 0) return 1;
  if (input.failOnCritical && input.firedAlerts.some((a) => a.severity === 'critical')) return 1;
  return 0;
}