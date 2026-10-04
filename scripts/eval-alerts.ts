#!/usr/bin/env node
/**
 * metrics:alerts — evaluate alert rules against the metrics store.
 *
 * Reads the metrics store and the registered alert rules (reporting/metrics/rules.json),
 * evaluates each rule against the latest run record via the pure engine
 * (reporting/metrics-alerts.ts, pinned by METRICS-002), and writes alert artifacts to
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

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MetricsStore } from '../reporting/metrics.ts';
import { decideExitCode, evaluateAlertRules, loadAlertRules, normalizeRules } from '../reporting/metrics-alerts.ts';

const METRICS_DIR = join(process.cwd(), 'reporting', 'metrics');
const RULES_PATH = join(METRICS_DIR, 'rules.json');
const ALERTS_DIR = join(METRICS_DIR, 'alerts');

function die(msg: string): never {
  process.stderr.write(`${msg}\n`);
  process.exit(1);
}

const store = new MetricsStore(METRICS_DIR);
const storeFailures = store.validateStore();
if (storeFailures.length > 0) {
  die(`metrics:alerts failed — corrupt metrics store:\n${storeFailures.join('\n')}`);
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
// Phase 18.4 (S8): rules are read through reporting/metrics-alerts.ts. An absent config
// normalizes to zero rules (unchanged); a corrupt one throws the raw parse error (unchanged).
const loadedRules = loadAlertRules(RULES_PATH);
const { rules } = loadedRules ?? normalizeRules(undefined);

const alertRecords = evaluateAlertRules(latest, rules);

if (alertRecords.length > 0) {
  const committed = alertRecords.map((alert) => ({ ...alert, committedAt: new Date().toISOString() }));
  mkdirSync(ALERTS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  writeFileSync(join(ALERTS_DIR, `alerts-${stamp}.json`), `${JSON.stringify(committed, null, 2)}\n`, 'utf8');
  for (const a of alertRecords) {
    process.stdout.write(`metrics:alerts — ${a.severity} alert fired: ${a.ruleId} (${a.field} ${a.op} ${a.threshold}, actual ${a.value})\n`);
  }
} else {
  process.stdout.write('metrics:alerts ok — no alerts fired\n');
}

const failOnCritical = process.env.METRICS_ALERT_FAIL_ON_CRITICAL === '1';
const exitCode = decideExitCode({ storeFailures, firedAlerts: alertRecords, failOnCritical });
if (exitCode !== 0) {
  process.stdout.write('metrics:alerts — critical alert fired with METRICS_ALERT_FAIL_ON_CRITICAL=1; exiting 1\n');
}
process.exit(exitCode);
