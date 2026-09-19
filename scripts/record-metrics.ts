#!/usr/bin/env node
/**
 * metrics:record — append the latest verified run to the metrics store.
 *
 * Reads the run manifest and browser launch report from artifacts, builds a
 * MetricsRecord (buildMetricsRecord, reporting/metrics.ts), and appends it
 * immutably to the metrics store. Every value is sourced from verifiable
 * artifacts on disk; nothing is fabricated.
 *
 * Usage: npm run metrics:record
 * Exit: 0 on success, 1 on failure.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MetricsStore, buildMetricsRecord, MetricsStoreError } from '../reporting/metrics.ts';

const METRICS_DIR = join(process.cwd(), 'reporting', 'metrics');
const MANIFEST_PATH = join(process.cwd(), 'artifacts', 'run-manifest.json');
const BROWSER_REPORT_PATH = join(process.cwd(), 'artifacts', 'env', 'browser-launch-report.json');

function die(msg: string): never {
  process.stderr.write(`${msg}\n`);
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
const browserReport = JSON.parse(readFileSync(BROWSER_REPORT_PATH, 'utf8'));

const record = buildMetricsRecord(manifest, browserReport);
const store = new MetricsStore(METRICS_DIR);

try {
  store.record(record);
} catch (error) {
  if (error instanceof MetricsStoreError) {
    die(`metrics:record failed — ${error.message}`);
  }
  throw error;
}

process.stdout.write(
  `metrics:record ok — recorded run ${record.runId} (${record.suite.passed}/${record.suite.total} passed) to ${METRICS_DIR}\n`,
);
process.exit(0);
