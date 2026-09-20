#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { historyRunKind, type HistoryEntry } from '../reporting/history.ts';
import { HISTORY_STORE_DIR, historyStoreForMaintenance } from '../reporting/history-boundary.ts';
import { analyzeFlakes, validateQuarantineRegistry } from '../reporting/flake.ts';
import { FailuresStore } from '../reporting/failures.ts';
import { buildSloAnalytics } from '../reporting/slo.ts';
import type { RunManifest } from '../reporting/manifest.ts';

const root = process.cwd();
const current = JSON.parse(
  readFileSync(join(root, 'artifacts', 'run-manifest.json'), 'utf8'),
) as RunManifest;

const historyStore = historyStoreForMaintenance(HISTORY_STORE_DIR);
const history = historyStore.loadHistory().filter(
  (entry) => historyRunKind(entry) === 'execution',
);

const currentEntry: HistoryEntry = {
  runId: current.run.runId,
  startedAt: current.run.startedAt,
  manifest: current,
};

const runs = history.some((entry) => entry.runId === currentEntry.runId)
  ? history
  : historyRunKind(currentEntry) === 'execution'
    ? [...history, currentEntry]
    : history;

const quarantine = validateQuarantineRegistry(
  JSON.parse(
    readFileSync(join(root, 'reporting', 'flake', 'quarantine.json'), 'utf8'),
  ),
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
