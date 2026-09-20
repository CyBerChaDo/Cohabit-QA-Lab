import { latestExecutionRun, type HistoryEntry } from '../reporting/history.ts';
import { historyStoreForMaintenance } from '../reporting/history-boundary.ts';
import { resolveExecutionRun } from '../reporting/trend.ts';
import { buildTrendPolicy } from '../reporting/trend-policy.ts';

const BASELINE_PREFIX = '--baseline=';

function main(): number {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => !arg.startsWith(BASELINE_PREFIX));

  if (unknown.length > 0) {
    process.stderr.write(
      `ai policy: unrecognised argument(s): ${unknown.join(', ')}\n` +
        `usage: npm run ai:policy -- ${BASELINE_PREFIX}<runId>\n`,
    );
    return 2;
  }

  const baselineArg =
    args.find((arg) => arg.startsWith(BASELINE_PREFIX))?.slice(BASELINE_PREFIX.length) ?? null;

  if (baselineArg === null || baselineArg.trim() === '') {
    process.stderr.write(`ai policy: ${BASELINE_PREFIX} requires a run id\n`);
    return 2;
  }

  try {
    const entries: HistoryEntry[] = historyStoreForMaintenance().loadHistory();
    const current = latestExecutionRun(entries);

    if (current === null) {
      throw new Error('no execution run has been recorded yet, so there is nothing to evaluate');
    }

    const baseline = resolveExecutionRun(entries, baselineArg);

    if (baseline.runId === current.runId) {
      throw new Error('baseline run must differ from the current execution run');
    }

    if (Date.parse(baseline.startedAt) >= Date.parse(current.startedAt)) {
      throw new Error('baseline run must be older than the current execution run');
    }

    const report = buildTrendPolicy(entries, baseline, current);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`ai policy failed: ${message}\n`);
    return 2;
  }
}

process.exitCode = main();
