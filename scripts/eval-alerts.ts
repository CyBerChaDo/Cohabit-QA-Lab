#!/usr/bin/env node
/**
 * metrics:alerts — evaluate alert rules against the metrics store.
 *
 * Reads the metrics store and the registered alert rules (reporting/metrics/rules.json),
 * evaluates each rule against the latest run record, and writes alert artifacts to
 * reporting/metrics/alerts/. Delivery stays local-only by default (ADR-0024): alerts
 * are recorded as JSON artifacts and printed, never posted to an external provider.
 *
 * Fail-closed: if the store is corrupt (validateStore returns failures) the command
 * exits 1. Set METRICS_ALERT_FAIL_ON_CRITICAL=1 to also exit 1 when a critical rule
 * fires (opt-in gating; off by default so the baseline is never gated).
 *
 * Usage: npm run metrics:alerts
 * Exit: 0 on success (or alerts fired but recorded), 1 on store corruption or (opt-in) a critical alert.
 */

import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MetricsStore } from '../reporting/metrics.ts';

const METRICS_DIR = join(process.cwd(), 'reporting', 'metrics');
const RULES_PATH = join(METRICS_DIR, 'rules.json');
const ALERTS_DIR = join(METRICS_DIR, 'alerts');

function die(msg: string): never {
  process.stderr.write(`${msg}\n`);
  process.exit(1);
}

const store = new MetricsStore(METRICS_DIR);
const failures = store.validateStore();
if (failures.length > 0) {
  die(`metrics:alerts failed — corrupt metrics store:\n${failures.join('\n')}`);
}

const records = store.loadRecords();
if (records.length === 0) {
  process.stdout.write('metrics:alerts ok — no records in the store yet; nothing to evaluate\n');
  process.exit(0);
}

const latest = records[records.length - 1];
if (!latest) {
  die('metrics:alerts failed — no latest record available in the store');
}
const rulesRaw = existsSync(RULES_PATH) ? JSON.parse(readFileSync(RULES_PATH, 'utf8')) : { schemaVersion: 1, rules: [] };
const rules = rulesRaw.rules ?? [];

const alertRecords = [];
for (const rule of rules) {
  const value = resolveField(latest, rule.field);
  const triggered = compare(value, rule.op, rule.threshold);
  if (triggered) {
    const alertRecord = {
      schemaVersion: 1,
      ruleId: rule.id,
      rule: rule.description ?? rule.id,
      severity: rule.severity,
      field: rule.field,
      value,
      threshold: rule.threshold,
      op: rule.op,
      runId: latest.runId,
      committedAt: new Date().toISOString(),
    };
    alertRecords.push(alertRecord);
  }
}

if (alertRecords.length > 0) {
  mkdirSync(ALERTS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  writeFileSync(join(ALERTS_DIR, `alerts-${stamp}.json`), `${JSON.stringify(alertRecords, null, 2)}\n`, 'utf8');
  for (const a of alertRecords) {
    process.stdout.write(`metrics:alerts — ${a.severity} alert fired: ${a.ruleId} (${a.field} ${a.op} ${a.threshold}, actual ${a.value})\n`);
  }
} else {
  process.stdout.write('metrics:alerts ok — no alerts fired\n');
}

if (process.env.METRICS_ALERT_FAIL_ON_CRITICAL === '1') {
  const criticalFired = alertRecords.some((a) => a.severity === 'critical');
  if (criticalFired) {
    process.stdout.write('metrics:alerts — critical alert fired with METRICS_ALERT_FAIL_ON_CRITICAL=1; exiting 1\n');
    process.exit(1);
  }
}

process.exit(0);

function resolveField(record: object, path: string): unknown {
  const parts = path.split('.');
  let cur: unknown = record;
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

function compare(value: unknown, op: string, threshold: number): boolean {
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
