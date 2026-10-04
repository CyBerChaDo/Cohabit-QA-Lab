#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HISTORY_STORE_DIR, historyStoreForMaintenance } from "../reporting/history-boundary.ts";
import { analyzeFlakes, assembleFlakeInput, loadQuarantineRegistry, type FlakeAnalytics } from "../reporting/flake.ts";
import type { RunManifest } from "../reporting/manifest.ts";

const root = process.cwd();
const manifestPath = join(root, "artifacts", "run-manifest.json");
const quarantinePath = join(root, "reporting", "flake", "quarantine.json");
const current = JSON.parse(readFileSync(manifestPath, "utf8")) as RunManifest;
const historyStore = historyStoreForMaintenance(HISTORY_STORE_DIR);
// Phase 18.4 (S8): the registry is read through reporting/flake.ts. An absent file yields the
// empty registry per the F7 semantic (previously this crashed); present-but-corrupt still throws.
const registry = loadQuarantineRegistry(quarantinePath);
// Phase 18.4 (S5): input assembly lives in reporting/flake.ts — identical history + current
// semantics as the previous inline logic, byte-identical stdout.
const { runs } = assembleFlakeInput(historyStore.loadHistory(), current);
const analytics: FlakeAnalytics = analyzeFlakes(runs, registry, current.generatedAt);
process.stdout.write(JSON.stringify(analytics, null, 2) + "\n");
