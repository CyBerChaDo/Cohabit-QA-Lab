/**
 * Trend and baseline-comparison reporting over the append-only evidence history.
 *
 * The history store records runs; this module turns *many* recorded runs into the two questions an
 * operator actually asks: "is quality getting better or worse?" (trend) and "did this run break
 * something that used to work?" (baseline comparison). It is pure and read-only — it derives
 * everything from `HistoryEntry` values and performs no I/O of its own, so it can be pinned by tests
 * against synthetic history and reused by both the CLI and the dashboard.
 *
 * Three properties are deliberate:
 *
 *  - RUNS MEAN RUNS. A zero-test invocation is evidence of an attempt, not a run. It is excluded
 *    from every trend point and every rate, exactly as the history report excludes it, so a
 *    `--list` can never read as a green run or dilute a failure rate.
 *  - COMPARISON IS EXPLICIT. A baseline is a named run id, never an implicit "last time". The
 *    caller pins the baseline, so "better than what?" always has a recorded answer. An unknown
 *    baseline id is refused loudly rather than silently compared against nothing.
 *  - CATALOG OUTCOMES COLLAPSE TO ONE VERDICT. A catalog id can execute more than once in a run
 *    (across projects or viewport profiles); the worst outcome wins, because a check that failed
 *    anywhere did not pass. Regressions, fixes, still-failing, newly-introduced and dropped checks
 *    are separated, so a green-to-red change is never averaged away.
 */

import { historyRunKind, latestExecutionRun, type HistoryEntry } from './history.ts';
import {
  findRunCompletenessDefect,
  findRunCoverageDefect,
  type RunManifest,
} from './manifest.ts';

/** One execution run, reduced to the fields a trend chart or table needs. */
export interface TrendPoint {
  runId: string;
  startedAt: string;
  status: string;
  environment: string;
  baseUrlHost: string;
  production: boolean;
  total: number;
  passed: number;
  failed: number;
  timedOut: number;
  skipped: number;
  interrupted: number;
  flaky: number;
  /** Passed / total as a percentage, one decimal. Zero when the run executed nothing (never an execution run). */
  passRate: number;
  policyViolations: number;
  /** The completeness defect text, or null when the run reported every intended test. */
  incomplete: string | null;
  /** The plan-vs-execution coverage defect text, or null when reconciled. */
  coverageGap: string | null;
  /** A run is green only when nothing failed, timed out, was interrupted, or was left incomplete/under-covered. */
  green: boolean;
}

export interface TrendSummary {
  runs: number;
  firstRunId: string | null;
  lastRunId: string | null;
  latestPassRate: number | null;
  averagePassRate: number | null;
  totalFlaky: number;
  greenRuns: number;
  /** Length of the unbroken green streak at the newest end of the window. */
  consecutiveGreen: number;
}

/** A per-catalog change between two runs. `null` means the catalog id did not execute in that run. */
export interface CatalogDelta {
  catalogId: string;
  baseline: string | null;
  current: string | null;
}

export interface TrendComparison {
  baselineRunId: string;
  currentRunId: string;
  /** Previously not failing, failing now. */
  regressions: CatalogDelta[];
  /** Previously failing, passing now. */
  fixed: CatalogDelta[];
  /** Failing in both runs. */
  stillFailing: CatalogDelta[];
  /** Absent from the baseline and failing now — a check that did not exist or did not run before. */
  introduced: CatalogDelta[];
  /** Present in the baseline and no longer executed — a coverage loss, never silently treated as a pass. */
  dropped: CatalogDelta[];
  /** Checks that executed in both runs without failing. */
  unchanged: number;
}

export interface TrendReportOptions {
  /** Display-only: the `--since` window the caller applied before building the points. */
  since?: string | null;
}

const FAILING_OUTCOMES: ReadonlySet<string> = new Set(['failed', 'timedOut', 'interrupted']);

/** True when an outcome is a failure for comparison purposes (interrupted is failing, skipped is not). */
export function isFailingOutcome(outcome: string): boolean {
  return FAILING_OUTCOMES.has(outcome);
}

function outcomeSeverity(outcome: string): number {
  switch (outcome) {
    case 'failed':
      return 5;
    case 'timedOut':
      return 4;
    case 'interrupted':
      return 3;
    case 'skipped':
      return 2;
    case 'passed':
      return 1;
    default:
      return 0;
  }
}

/**
 * Collapse a run's records to one outcome per catalog id. The worst outcome wins, so a catalog id
 * that failed in one project does not read as passing because another project passed it.
 */
export function catalogOutcomeMap(manifest: RunManifest): Map<string, string> {
  const outcomes = new Map<string, string>();
  for (const record of manifest.tests) {
    if (record.catalogId === null) continue;
    const current = outcomes.get(record.catalogId);
    if (current === undefined || outcomeSeverity(record.outcome) > outcomeSeverity(current)) {
      outcomes.set(record.catalogId, record.outcome);
    }
  }
  return outcomes;
}

function passRateOf(passed: number, total: number): number {
  return total === 0 ? 0 : Math.round((passed / total) * 1000) / 10;
}

/** Execution runs only, oldest first, with a stable tie-break on run id. */
function orderedExecutionRuns(entries: readonly HistoryEntry[]): HistoryEntry[] {
  return entries
    .filter((entry) => historyRunKind(entry) === 'execution')
    .sort((a, b) => {
      const byTime = Date.parse(a.startedAt) - Date.parse(b.startedAt);
      return byTime !== 0 ? byTime : a.runId.localeCompare(b.runId);
    });
}

function toTrendPoint(entry: HistoryEntry): TrendPoint {
  const manifest = entry.manifest;
  const totals = manifest.totals;
  const incomplete = findRunCompletenessDefect(manifest);
  const coverageGap = findRunCoverageDefect(manifest);
  const failed = totals.failed;
  const timedOut = totals.timedOut;
  const interrupted = totals.interrupted;
  return {
    runId: entry.runId,
    startedAt: entry.startedAt,
    status: manifest.run.status,
    environment: manifest.target.environment,
    baseUrlHost: manifest.target.baseUrlHost,
    production: manifest.target.production,
    total: totals.total,
    passed: totals.passed,
    failed,
    timedOut,
    skipped: totals.skipped,
    interrupted,
    flaky: totals.flaky,
    passRate: passRateOf(totals.passed, totals.total),
    policyViolations: manifest.policyViolations.length,
    incomplete,
    coverageGap,
    green: failed === 0 && timedOut === 0 && interrupted === 0 && incomplete === null && coverageGap === null,
  };
}

/** Build trend points from recorded history. Zero-test invocations are ignored; order is chronological. */
export function buildTrendPoints(entries: readonly HistoryEntry[]): TrendPoint[] {
  return orderedExecutionRuns(entries).map(toTrendPoint);
}

/** Summarize a set of trend points. Averages and streaks are over the points supplied (the window). */
export function summarizeTrend(points: readonly TrendPoint[]): TrendSummary {
  if (points.length === 0) {
    return {
      runs: 0,
      firstRunId: null,
      lastRunId: null,
      latestPassRate: null,
      averagePassRate: null,
      totalFlaky: 0,
      greenRuns: 0,
      consecutiveGreen: 0,
    };
  }
  const totalPassRate = points.reduce((sum, point) => sum + point.passRate, 0);
  const greenRuns = points.filter((point) => point.green).length;
  let consecutiveGreen = 0;
  for (let index = points.length - 1; index >= 0; index--) {
    if (!points[index]!.green) break;
    consecutiveGreen++;
  }
  return {
    runs: points.length,
    firstRunId: points[0]!.runId,
    lastRunId: points[points.length - 1]!.runId,
    latestPassRate: points[points.length - 1]!.passRate,
    averagePassRate: Math.round((totalPassRate / points.length) * 10) / 10,
    totalFlaky: points.reduce((sum, point) => sum + point.flaky, 0),
    greenRuns,
    consecutiveGreen,
  };
}

/** Pure comparison of two runs by catalog outcome. Both runs are compared as they were recorded. */
export function compareRuns(baseline: HistoryEntry, current: HistoryEntry): TrendComparison {
  const base = catalogOutcomeMap(baseline.manifest);
  const cur = catalogOutcomeMap(current.manifest);
  const union = [...new Set([...base.keys(), ...cur.keys()])].sort();

  const comparison: TrendComparison = {
    baselineRunId: baseline.runId,
    currentRunId: current.runId,
    regressions: [],
    fixed: [],
    stillFailing: [],
    introduced: [],
    dropped: [],
    unchanged: 0,
  };

  for (const catalogId of union) {
    const baselineOutcome = base.get(catalogId) ?? null;
    const currentOutcome = cur.get(catalogId) ?? null;
    const delta: CatalogDelta = { catalogId, baseline: baselineOutcome, current: currentOutcome };
    const baselineFailing = baselineOutcome !== null && isFailingOutcome(baselineOutcome);
    const currentFailing = currentOutcome !== null && isFailingOutcome(currentOutcome);

    if (currentFailing && baselineFailing) comparison.stillFailing.push(delta);
    else if (currentFailing && baselineOutcome === null) comparison.introduced.push(delta);
    else if (currentFailing) comparison.regressions.push(delta);
    else if (baselineFailing && currentOutcome === null) comparison.dropped.push(delta);
    else if (baselineFailing) comparison.fixed.push(delta);
    else if (currentOutcome === null) comparison.dropped.push(delta);
    else comparison.unchanged++;
  }
  return comparison;
}

/** Resolve a named execution run as a baseline. Unknown ids and zero-test invocations are refused. */
export function resolveExecutionRun(entries: readonly HistoryEntry[], runId: string): HistoryEntry {
  const found = entries.find((entry) => entry.runId === runId);
  if (found === undefined) throw new Error(`unknown baseline run id "${runId}": no such history entry`);
  if (historyRunKind(found) !== 'execution') {
    throw new Error(
      `run id "${runId}" is a zero-test invocation, not an execution run, so it cannot be a baseline`,
    );
  }
  return found;
}

/** Compare the newest execution run against a pinned baseline run id. */
export function compareLatestToBaseline(entries: readonly HistoryEntry[], baselineRunId: string): TrendComparison {
  const current = latestExecutionRun(entries);
  if (current === null) throw new Error('no execution run has been recorded yet, so there is nothing to compare');
  const baseline = resolveExecutionRun(entries, baselineRunId);
  return compareRuns(baseline, current);
}

/** Compare the newest execution run against the one before it, or null when fewer than two runs exist. */
export function compareLatestToPrevious(entries: readonly HistoryEntry[]): TrendComparison | null {
  const runs = orderedExecutionRuns(entries);
  if (runs.length < 2) return null;
  return compareRuns(runs[runs.length - 2]!, runs[runs.length - 1]!);
}

function deltaLine(label: string, deltas: readonly CatalogDelta[]): string {
  if (deltas.length === 0) return `  ${label}: none`;
  const rendered = deltas
    .map((delta) => `${delta.catalogId} (${delta.baseline ?? 'not run'} → ${delta.current ?? 'not run'})`)
    .join(', ');
  return `  ${label}: ${rendered}`;
}

/**
 * Deterministic, terminal-friendly trend report. The failure vocabulary matches the history report:
 * an older red run is evidence, not a current failure, so this report is informational by itself —
 * callers that need a gate use `history:report --fail-on-failures`.
 */
export function formatTrendReport(
  points: readonly TrendPoint[],
  comparison: TrendComparison | null,
  options: TrendReportOptions = {},
): string {
  if (points.length === 0) return 'No execution runs recorded yet.\n';

  const summary = summarizeTrend(points);
  const latest = points[points.length - 1]!;
  const window = options.since ? `--since=${options.since}` : 'all recorded history';
  const lines: string[] = [
    '',
    `=== TREND REPORT (${summary.runs} execution run(s)) ===`,
    '',
    `window            : ${window}`,
    `latest run        : ${latest.runId} @ ${latest.startedAt} — ${latest.passed}/${latest.total} passed (${latest.passRate}%) ${latest.green ? 'GREEN' : 'NOT GREEN'}`,
    `latest pass rate  : ${summary.latestPassRate}%`,
    `average pass rate : ${summary.averagePassRate}%`,
    `green runs        : ${summary.greenRuns} of ${summary.runs} (consecutive at the latest end: ${summary.consecutiveGreen})`,
    `cumulative flaky  : ${summary.totalFlaky}`,
    '',
    'per run (oldest first):',
  ];
  for (const point of points) {
    const notes: string[] = [];
    if (point.incomplete) notes.push(point.incomplete);
    if (point.coverageGap) notes.push(point.coverageGap);
    if (point.policyViolations > 0) notes.push(`policyViolations=${point.policyViolations}`);
    if (point.flaky > 0) notes.push(`flaky=${point.flaky}`);
    const suffix = notes.length > 0 ? `  [${notes.join('; ')}]` : '';
    lines.push(
      `  ${point.runId}  ${point.startedAt}  ${point.green ? 'green' : 'red  '}  ` +
        `passed=${point.passed}/${point.total} (${point.passRate}%) failed=${point.failed} timedOut=${point.timedOut}` +
        suffix,
    );
  }

  if (comparison !== null) {
    lines.push(
      '',
      `baseline comparison: ${comparison.baselineRunId} → ${comparison.currentRunId}`,
      deltaLine('regressions ', comparison.regressions),
      deltaLine('fixed       ', comparison.fixed),
      deltaLine('still failing', comparison.stillFailing),
      deltaLine('introduced  ', comparison.introduced),
      deltaLine('dropped     ', comparison.dropped),
      `  unchanged    : ${comparison.unchanged} catalog check(s)`,
    );
  }
  lines.push('');
  return lines.join('\n');
}
