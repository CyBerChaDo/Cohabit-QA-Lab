/**
 * Trend report — `npm run trend:report`.
 *
 * Reads the append-only evidence history and prints how quality is moving over time, and optionally
 * compares the newest execution run against a *pinned* baseline run.
 *
 *   npm run trend:report                                  — trend over all recorded history
 *   npm run trend:report -- --since=2026-09-16            — trend over a rolling window
 *   npm run trend:report -- --baseline=<runId>            — add a catalog-level delta against a baseline
 *
 * INFORMATIONAL: it prints and exits 0. A historical failure is evidence, not a current failure, so
 * inspecting a trend must not fail because a run was red last week. The opt-in release gate lives in
 * `history:report --fail-on-failures`.
 *
 * Exit codes: 0 = report printed; 2 = the store is corrupt or an argument is invalid (including an
 * unknown or zero-test baseline run id, which is refused rather than silently ignored).
 */

import { filterHistorySince } from '../reporting/history.ts';
import { historyStoreForMaintenance } from '../reporting/history-boundary.ts';
import { buildTrendPoints, compareLatestToBaseline, formatTrendReport } from '../reporting/trend.ts';

const SINCE_PREFIX = '--since=';
const BASELINE_PREFIX = '--baseline=';

function main(): number {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => !arg.startsWith(SINCE_PREFIX) && !arg.startsWith(BASELINE_PREFIX));
  if (unknown.length > 0) {
    process.stderr.write(
      `trend report: unrecognised argument(s): ${unknown.join(', ')}\n` +
        `usage: npm run trend:report [-- ${SINCE_PREFIX}<date>] [-- ${BASELINE_PREFIX}<runId>]\n`,
    );
    return 2;
  }

  const sinceArg = args.find((arg) => arg.startsWith(SINCE_PREFIX))?.slice(SINCE_PREFIX.length) ?? null;
  if (sinceArg !== null && Number.isNaN(Date.parse(sinceArg))) {
    process.stderr.write(`trend report: ${SINCE_PREFIX}${sinceArg} is not a valid date (expected e.g. 2026-09-16)\n`);
    return 2;
  }

  const baselineArg = args.find((arg) => arg.startsWith(BASELINE_PREFIX))?.slice(BASELINE_PREFIX.length) ?? null;
  if (baselineArg !== null && baselineArg.trim() === '') {
    process.stderr.write(`trend report: ${BASELINE_PREFIX} requires a run id\n`);
    return 2;
  }

  try {
    const all = historyStoreForMaintenance().loadHistory();
    const entries = sinceArg === null ? all : filterHistorySince(all, sinceArg);
    const points = buildTrendPoints(entries);
    const comparison = baselineArg === null ? null : compareLatestToBaseline(entries, baselineArg);
    process.stdout.write(formatTrendReport(points, comparison, { since: sinceArg }));
    if (sinceArg !== null) {
      process.stdout.write(
        `${SINCE_PREFIX}${sinceArg}: ${all.length - entries.length} older entry(ies) excluded from this trend.\n`,
      );
    }
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`trend report failed: ${message}\n`);
    return 2;
  }
}

process.exitCode = main();
