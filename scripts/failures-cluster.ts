#!/usr/bin/env node
/**
 * failures:cluster — deterministic failure clustering from run manifests.
 *
 * Reads the current artifacts/run-manifest.json and all valid
 * artifacts/history/*.manifest.json, clusters failed test executions
 * by exact normalized failure signature (catalogId, failureClass,
 * normalizedSignature), and writes immutable per-run observations to
 * reporting/failures/records/<run-id>.json with a derived
 * reporting/failures/cluster-index.json.
 *
 * Fail-closed: malformed manifests, corrupt stores, or duplicate run ids
 * cause exit 1. The store is never mutated — only new records are appended.
 * No external services, no LLM, no scheduling, no new dependencies.
 *
 * Usage: npm run failures:cluster
 * Exit: 0 on success, 1 on failure.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FailuresStore, clusterAllManifests, FailuresStoreError } from '../reporting/failures.ts';

const FAILURES_DIR = join(process.cwd(), 'reporting', 'failures');
const MANIFEST_PATH = join(process.cwd(), 'artifacts', 'run-manifest.json');
const HISTORY_DIR = join(process.cwd(), 'artifacts', 'history');

function die(msg: string): never {
  process.stderr.write(`${msg}\n`);
  process.exit(1);
}

const store = new FailuresStore(FAILURES_DIR);

const failures = store.validateStore();
if (failures.length > 0) {
  die(`failures:cluster failed — corrupt failures store:\n${failures.join('\n')}`);
}

const manifestRaw = readFileSync(MANIFEST_PATH, 'utf8');
let manifest: { run?: { runId?: string } };
try {
  manifest = JSON.parse(manifestRaw) as { run?: { runId?: string } };
} catch {
  die('failures:cluster failed — cannot parse artifacts/run-manifest.json');
}

const runId = manifest.run?.runId ?? '';
if (!runId) {
  die('failures:cluster failed — runId not found in manifest');
}

const allRecords = clusterAllManifests(manifest, runId, HISTORY_DIR);

const currentRecord = allRecords.find((r) => r.runId === runId);
if (!currentRecord) {
  die('failures:cluster failed — could not build cluster record for the current run');
}

try {
  store.recordRun(currentRecord.clusters, currentRecord.runId, currentRecord.generatedAt);
} catch (error) {
  if (error instanceof FailuresStoreError) {
    die(`failures:cluster failed — ${error.message}`);
  }
  throw error;
}

const index = store.loadIndex();
const clusterCount = index.clusterCount;
process.stdout.write(
  `failures:cluster ok — clustered ${currentRecord.clusters.length} failure cluster(s) for run ${runId} (${clusterCount} total clusters across ${index.runCount} runs)\n`,
);
process.exit(0);
