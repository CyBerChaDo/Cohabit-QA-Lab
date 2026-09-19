/**
 * Evidence history report — `npm run history:report`.
 *
 * Loads the append-only manifest history and prints a rollup, so triage and trend questions can be
 * answered without reading individual run files by hand.
 *
 * INFORMATIONAL by default: it prints the history and exits 0. A historical failure is evidence,
 * not a current failure — an operator inspecting history must not have the command fail because of
 * a run that failed last week. Genuine current failure is an opt-in:
 *
 *   npm run history:report                         — rollup, always exits 0 when the store is readable
 *   npm run history:report -- --fail-on-failures   — exit 1 when the most recent EXECUTION run failed
 *   npm run history:report -- --since=2026-09-16   — summarize only entries started at/after the date
 *
 * The store is fail-closed: corrupted history is reported loudly (exit 2) rather than being read as
 * an empty store, because that would silently discard evidence.
 *
 * Exit codes: 0 = report printed; 1 = --fail-on-failures and the latest execution run failed or was
 * incomplete/interrupted; 2 = the store is corrupt, or an argument is invalid.
 */

import {
  buildHistoryReport,
  classifyHistoryEntries,
  evaluateHistoryFailureGate,
  filterHistorySince,
} from '../reporting/history.ts';
import { historyStoreForMaintenance } from '../reporting/history-boundary.ts';

const FAIL_ON_FAILURES = '--fail-on-failures';
const SINCE_PREFIX = '--since=';

function main(): number {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => arg !== FAIL_ON_FAILURES && !arg.startsWith(SINCE_PREFIX));
  if (unknown.length > 0) {
    process.stderr.write(
      `history report: unrecognised argument(s): ${unknown.join(', ')}\n` +
        `usage: npm run history:report [-- ${FAIL_ON_FAILURES}] [-- ${SINCE_PREFIX}<date>]\n`,
    );
    return 2;
  }

  const sinceArg = args.find((arg) => arg.startsWith(SINCE_PREFIX))?.slice(SINCE_PREFIX.length) ?? null;
  if (sinceArg !== null && Number.isNaN(Date.parse(sinceArg))) {
    process.stderr.write(`history report: --since=${sinceArg} is not a valid date (expected e.g. 2026-09-16)\n`);
    return 2;
  }

  try {
    const all = historyStoreForMaintenance().loadHistory();
    const entries = sinceArg === null ? all : filterHistorySince(all, sinceArg);
    process.stdout.write(buildHistoryReport(entries));

    if (sinceArg !== null) {
      process.stdout.write(
        `--since=${sinceArg}: ${all.length - entries.length} older entry(ies) excluded from this summary.\n`,
      );
    }

    const { invocations } = classifyHistoryEntries(entries);
    if (invocations.length > 0) {
      process.stderr.write(
        `history report: note — ${invocations.length} zero-test invocation(s) recorded. ` +
          'They are kept as evidence but are not runs and cannot be evidence of a passing run.\n',
      );
    }

    if (args.includes(FAIL_ON_FAILURES)) {
      const gate = evaluateHistoryFailureGate(entries);
      if (gate.failed) {
        const detail = gate.incomplete ?? `${gate.failedCount} failed, ${gate.timedOutCount} timed out`;
        process.stderr.write(
          `history report: ${FAIL_ON_FAILURES} — the most recent execution run was not green (${gate.runId}: ${detail}).\n`,
        );
        return 1;
      }
    }
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`history integrity check failed: ${message}\n`);
    return 2;
  }
}

process.exitCode = main();
