#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HISTORY_STORE_DIR, historyStoreForMaintenance } from "../reporting/history-boundary.ts";
import { analyzeFlakes, validateQuarantineRegistry, type FlakeAnalytics } from "../reporting/flake.ts";
import { historyRunKind, type HistoryEntry } from "../reporting/history.ts";
import type { RunManifest } from "../reporting/manifest.ts";

const root = process.cwd();
const manifestPath = join(root, "artifacts", "run-manifest.json");
const quarantinePath = join(root, "reporting", "flake", "quarantine.json");
const current = JSON.parse(readFileSync(manifestPath, "utf8")) as RunManifest;
const historyStore = historyStoreForMaintenance(HISTORY_STORE_DIR);
const registry = validateQuarantineRegistry(JSON.parse(readFileSync(quarantinePath, "utf8")));
const history = historyStore.loadHistory().filter((entry) => historyRunKind(entry) === "execution");
const currentEntry: HistoryEntry = { runId: current.run.runId, startedAt: current.run.startedAt, manifest: current };
const runs = history.some((entry) => entry.runId === currentEntry.runId) ? history : [...history, currentEntry].filter((entry) => historyRunKind(entry) === "execution");
const analytics: FlakeAnalytics = analyzeFlakes(runs, registry, current.generatedAt);
process.stdout.write(JSON.stringify(analytics, null, 2) + "\n");
