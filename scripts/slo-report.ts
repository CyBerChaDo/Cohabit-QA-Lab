#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HISTORY_STORE_DIR, historyStoreForMaintenance } from '../reporting/history-boundary.ts';
import { analyzeFlakes, loadQuarantineRegistry } from '../reporting/flake.ts';
import { FailuresStore } from '../reporting/failures.ts';
import { assembleSloInput, buildSloAnalytics } from '../reporting/slo.ts';
import type { RunManifest } from '../reporting/manifest.ts';

const root = process.cwd();
const current = JSON.parse(
  readFileSync(join(root, 'artifacts', 'run-manifest.json'), 'utf8'),
) as RunManifest;

const historyStore = historyStoreForMaintenance(HISTORY_STORE_DIR);
// Phase 18.4 (S5): input assembly lives in reporting/slo.ts — identical history + current
// semantics as the previous inline logic, byte-identical stdout.
const { runs } = assembleSloInput(historyStore.loadHistory(), current);

// Phase 18.4 (S8): the registry is read through reporting/flake.ts. An absent file yields the
// empty registry per the F7 semantic (previously this crashed); present-but-corrupt still throws.
const quarantine = loadQuarantineRegistry(
  join(root, 'reporting', 'flake', 'quarantine.json'),
);

const flake = analyzeFlakes(runs, quarantine, current.generatedAt);

const failuresStore = new FailuresStore(
  join(root, 'reporting', 'failures'),
);
const storeErrors = failuresStore.validateStore();
if (storeErrors.length > 0) {
  throw new Error(`invalid failure store:\n${storeErrors.join('\n')}`);
}

const failureClusterObservations = failuresStore
  .loadAllClusters()
  .reduce((sum, cluster) => sum + cluster.occurrenceCount, 0);

const report = buildSloAnalytics(
  runs,
  flake,
  failureClusterObservations,
  failuresStore.loadIndex().runCount,
);

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
