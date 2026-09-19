/**
 * Evidence history integrity repair — `npm run history:repair`.
 *
 * Normal history reads and writes stay fail-closed; this tool is the only path that removes
 * history entries, and it is deliberately operator-invoked. It uses the read/maintenance
 * accessor (reporting/history-boundary.ts), which cannot record new evidence.
 *
 *   npm run history:repair            — dry run: classify the store, change nothing.
 *   npm run history:repair -- --apply — remove index entries whose referenced manifest is
 *                                       genuinely missing (dangling), nothing else.
 *
 * Rules enforced here (and pinned by INFRA-011):
 *   - a malformed/corrupt index, or a present-but-malformed referenced manifest, is corruption:
 *     the tool REFUSES (exit 2) rather than guessing;
 *   - valid manifests — including fabricated-but-valid history entries — and orphan manifests
 *     are never touched;
 *   - retained entries keep their index order; the rewritten index uses the store's own atomic
 *     write, and the store is re-loaded before a fix is reported.
 *
 * Exit codes: 0 = intact, or repair applied; 1 = dangling entries found but not applied
 * (dry run only); 2 = refused because the store is corrupted in a way repair cannot fix.
 */

import type { HistoryRepairReport } from '../reporting/history.ts';
import { historyStoreForMaintenance } from '../reporting/history-boundary.ts';

const APPLY = process.argv.includes('--apply');

function render(report: HistoryRepairReport, apply: boolean, storeDir: string): string {
  const lines: string[] = [
    '',
    `=== EVIDENCE HISTORY REPAIR (${apply ? 'APPLY' : 'DRY RUN'}) ===`,
    '',
    `store dir           : ${storeDir}`,
    `valid entries       : ${report.valid.length}`,
    `dangling references : ${report.dangling.length}`,
    `malformed manifests : ${report.malformed.length}`,
    `orphan manifests    : ${report.orphanManifests.length} (never touched)`,
  ];
  if (report.dangling.length > 0) {
    lines.push('', `${apply ? 'removed' : 'would remove'} dangling reference(s):`);
    for (const runId of report.dangling) lines.push(`  - ${runId}`);
  }
  if (report.malformed.length > 0) {
    lines.push('', 'malformed (present but corrupt/mismatched) manifest(s):');
    for (const runId of report.malformed) lines.push(`  - ${runId}`);
  }
  if (report.orphanManifests.length > 0) {
    lines.push('', 'orphan manifest file(s) ignored:');
    for (const runId of report.orphanManifests) lines.push(`  - ${runId}`);
  }
  if (report.refusedReason !== null) {
    lines.push('', `REFUSED: ${report.refusedReason}`);
  } else if (report.dangling.length === 0) {
    lines.push('', 'store is intact — nothing to repair.');
  } else if (!apply) {
    lines.push('', 'DRY RUN — no changes made. Re-run with --apply to remove the dangling entries above.');
  } else {
    lines.push(
      '',
      `removed ${report.removed.length} dangling reference(s); retained ${report.valid.length} valid entry(s) in original order.`,
      'post-repair integrity load confirmed.',
    );
  }
  lines.push('');
  return lines.join('\n');
}

function main(): number {
  const store = historyStoreForMaintenance();
  let report: HistoryRepairReport;
  try {
    report = store.repairHistory(APPLY);
  } catch (error) {
    process.stderr.write(`history repair could not run: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
  process.stdout.write(render(report, APPLY, store.dir));
  if (report.refusedReason !== null) {
    process.stderr.write(`history repair refused: ${report.refusedReason}\n`);
    return 2;
  }
  if (report.dangling.length > 0 && !APPLY) return 1;
  if (report.dangling.length > 0 && APPLY && report.removed.length === 0) return 1;
  return 0;
}

process.exitCode = main();