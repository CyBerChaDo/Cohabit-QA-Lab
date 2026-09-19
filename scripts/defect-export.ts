/**
 * Defect export — `npm run defect:export`.
 *
 * Reads the append-only evidence history and writes a deduplicated defect list as JSON and Markdown
 * under `artifacts/defects/`, ready to attach to any issue tracker. Tracker-neutral by design: no
 * provider API, no credentials, no network. The export carries catalog ids and the manifest's
 * truncated one-line reasons only (class A1-internal); never evidence payloads.
 *
 *   npm run defect:export                       — every recorded failure
 *   npm run defect:export -- --since=2026-09-16 — only entries started at/after the date
 *   npm run defect:export -- --out=<dir>        — write somewhere other than artifacts/defects
 *
 * Exit codes: 0 = export written; 2 = the store is corrupt or an argument is invalid.
 */

import { mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { DEFECT_EXPORTS_DIR } from '../configuration/artifacts.ts';
import { filterHistorySince } from '../reporting/history.ts';
import { historyStoreForMaintenance } from '../reporting/history-boundary.ts';
import { buildDefectExport, renderDefectExportJson, renderDefectExportMarkdown } from '../reporting/defect-export.ts';

const SINCE_PREFIX = '--since=';
const OUT_PREFIX = '--out=';
const DEFAULT_OUT_DIR = DEFECT_EXPORTS_DIR;

/** Write content to path atomically, mirroring the history store's own write discipline. */
function writeFileAtomically(path: string, content: string): void {
  const tmp = join(dirname(path), `.${basename(path)}.tmp.${Date.now()}.${Math.random().toString(36).slice(2)}`);
  try {
    writeFileSync(tmp, content, 'utf8');
    renameSync(tmp, path);
  } catch (error) {
    try {
      unlinkSync(tmp);
    } catch {
      // Best-effort cleanup of the abandoned temp file.
    }
    throw error;
  }
}

function main(): number {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => !arg.startsWith(SINCE_PREFIX) && !arg.startsWith(OUT_PREFIX));
  if (unknown.length > 0) {
    process.stderr.write(
      `defect export: unrecognised argument(s): ${unknown.join(', ')}\n` +
        `usage: npm run defect:export [-- ${SINCE_PREFIX}<date>] [-- ${OUT_PREFIX}<dir>]\n`,
    );
    return 2;
  }

  const sinceArg = args.find((arg) => arg.startsWith(SINCE_PREFIX))?.slice(SINCE_PREFIX.length) ?? null;
  if (sinceArg !== null && Number.isNaN(Date.parse(sinceArg))) {
    process.stderr.write(`defect export: ${SINCE_PREFIX}${sinceArg} is not a valid date (expected e.g. 2026-09-16)\n`);
    return 2;
  }

  const outArg = args.find((arg) => arg.startsWith(OUT_PREFIX))?.slice(OUT_PREFIX.length) ?? null;
  const outDir = outArg === null || outArg.trim() === '' ? DEFAULT_OUT_DIR : outArg;

  try {
    const all = historyStoreForMaintenance().loadHistory();
    const entries = sinceArg === null ? all : filterHistorySince(all, sinceArg);
    const export_ = buildDefectExport(entries, { since: sinceArg });
    mkdirSync(outDir, { recursive: true });
    const jsonPath = join(outDir, 'defects.json');
    const markdownPath = join(outDir, 'defects.md');
    writeFileAtomically(jsonPath, renderDefectExportJson(export_));
    writeFileAtomically(markdownPath, renderDefectExportMarkdown(export_));
    process.stdout.write(
      `defect export: ${export_.totals.defects} defect(s) across ${export_.totals.occurrences} run occurrence(s) → ${jsonPath}, ${markdownPath}\n`,
    );
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`defect export failed: ${message}\n`);
    return 2;
  }
}

process.exitCode = main();
