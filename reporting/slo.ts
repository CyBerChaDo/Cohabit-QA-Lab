import { historyRunKind, type HistoryEntry } from './history.ts';
import type { FlakeAnalytics } from './flake.ts';
import type { RunManifest } from './manifest.ts';

export const SLO_ANALYTICS_SCHEMA_VERSION = 1 as const;
export const SLO_TARGET_PASS_RATE_PERCENT = 99;
export const SLO_ERROR_BUDGET_PERCENT = 1;

export interface SloAnalytics {
  schemaVersion: typeof SLO_ANALYTICS_SCHEMA_VERSION;
  analyzedRunCount: number;
  slo: {
    targetPassRatePercent: number;
    evaluatedTests: number;
    passedTests: number;
    hardFailureObservations: number;
    successRatePercent: number | null;
    failureRatePercent: number | null;
    met: boolean;
    errorBudgetPercent: number;
    errorBudgetConsumedPercent: number | null;
    errorBudgetRemainingPercent: number | null;
  };
  defectDensity: {
    evaluatedTests: number;
    hardFailureObservations: number;
    observedDefectDensityProxyPer100Tests: number | null;
    failureEvidenceRunCount: number;
    failureClusterObservations: number;
    failureClusterDensityPer100Tests: number | null;
  };
  flake: {
    observedCatalogRuns: number;
    flakyCatalogRuns: number;
    flakeRatePercent: number | null;
    quarantinedIds: string[];
  };
}

function round(value: number): number {
  return Number(value.toFixed(2));
}

function countOutcomes(history: readonly HistoryEntry[]) {
  let evaluated = 0;
  let passed = 0;
  let hardFailures = 0;
  for (const entry of history) {
    const totals = entry.manifest.totals;
    passed += totals.passed;
    hardFailures += totals.failed + totals.timedOut + totals.interrupted;
    evaluated += totals.passed + totals.failed + totals.timedOut + totals.interrupted;
  }
  return { evaluated, passed, hardFailures };
}

/**
 * Phase 18.4 (S5) — SLO input assembly.
 *
 * Centralizes exactly what `scripts/slo-report.ts` assembled inline: the execution-only
 * history plus the current run manifest as a `HistoryEntry`, appended when it is a new
 * execution (never duplicated, never a zero-test invocation). Ordering is history order with
 * the current entry last. No filesystem access: callers load history and the manifest.
 * Semantics are shared with `assembleFlakeInput`, and equivalence is pinned by tests.
 */
export interface SloInput {
  runs: HistoryEntry[];
  currentEntry: HistoryEntry;
}

export function assembleSloInput(
  history: readonly HistoryEntry[],
  current: RunManifest,
): SloInput {
  const executions = history.filter((entry) => historyRunKind(entry) === 'execution');
  const currentEntry: HistoryEntry = {
    runId: current.run.runId,
    startedAt: current.run.startedAt,
    manifest: current,
  };
  const runs =
    executions.some((entry) => entry.runId === currentEntry.runId) ||
    historyRunKind(currentEntry) !== 'execution'
      ? executions
      : [...executions, currentEntry];
  return { runs, currentEntry };
}

/**
 * Phase 18.4 (S1) — single-point SLO status for the dashboard Quality Intelligence `slo` signal.
 *
 * The QI `slo` signal is required and must stay available from the latest trend point alone, even
 * when the advisory failure-cluster evidence is unseeded or unreadable — so it cannot be a
 * projection of `buildSloAnalytics` (which needs that evidence). This function is the single
 * engine owning that point-status math: `met` against the SLO target and error-budget
 * consumed/remaining from the failure rate over `SLO_ERROR_BUDGET_PERCENT`, using the same
 * 2-decimal `round()` as the window analytics. A null pass rate yields all-null fields.
 */
export function buildSloPointStatus(passRatePercent: number | null): {
  currentPassRate: number | null;
  met: boolean | null;
  errorBudgetConsumedPercent: number | null;
  errorBudgetRemainingPercent: number | null;
} {
  if (passRatePercent === null) {
    return {
      currentPassRate: null,
      met: null,
      errorBudgetConsumedPercent: null,
      errorBudgetRemainingPercent: null,
    };
  }
  const errorBudgetConsumedPercent = round(
    Math.min(100, ((100 - passRatePercent) / SLO_ERROR_BUDGET_PERCENT) * 100),
  );
  return {
    currentPassRate: passRatePercent,
    met: passRatePercent >= SLO_TARGET_PASS_RATE_PERCENT,
    errorBudgetConsumedPercent,
    errorBudgetRemainingPercent: round(100 - errorBudgetConsumedPercent),
  };
}

export function buildSloAnalytics(
  history: readonly HistoryEntry[],
  flake: FlakeAnalytics,
  failureClusterObservations: number,
  failureEvidenceRunCount = 0,
): SloAnalytics {
  const counts = countOutcomes(history);
  const successRatePercent =
    counts.evaluated === 0 ? null : round((counts.passed / counts.evaluated) * 100);
  const failureRatePercent =
    successRatePercent === null ? null : round(100 - successRatePercent);
  const met =
    successRatePercent !== null && successRatePercent >= SLO_TARGET_PASS_RATE_PERCENT;

  const errorBudgetConsumedPercent =
    failureRatePercent === null
      ? null
      : round(Math.min(100, failureRatePercent / SLO_ERROR_BUDGET_PERCENT * 100));

  const errorBudgetRemainingPercent =
    errorBudgetConsumedPercent === null ? null : round(100 - errorBudgetConsumedPercent);

  const observedCatalogRuns = flake.tests.reduce((sum, item) => sum + item.observedRuns, 0);
  const flakyCatalogRuns = flake.tests.reduce((sum, item) => sum + item.flakyRuns, 0);
  const flakeRatePercent =
    observedCatalogRuns === 0
      ? null
      : round((flakyCatalogRuns / observedCatalogRuns) * 100);

  return {
    schemaVersion: SLO_ANALYTICS_SCHEMA_VERSION,
    analyzedRunCount: history.length,
    slo: {
      targetPassRatePercent: SLO_TARGET_PASS_RATE_PERCENT,
      evaluatedTests: counts.evaluated,
      passedTests: counts.passed,
      hardFailureObservations: counts.hardFailures,
      successRatePercent,
      failureRatePercent,
      met,
      errorBudgetPercent: SLO_ERROR_BUDGET_PERCENT,
      errorBudgetConsumedPercent,
      errorBudgetRemainingPercent,
    },
    defectDensity: {
      evaluatedTests: counts.evaluated,
      hardFailureObservations: counts.hardFailures,
      observedDefectDensityProxyPer100Tests:
        counts.evaluated === 0 ? null : round((counts.hardFailures / counts.evaluated) * 100),
      failureEvidenceRunCount,
      failureClusterObservations,
      failureClusterDensityPer100Tests:
        counts.evaluated === 0 ? null : round((failureClusterObservations / counts.evaluated) * 100),
    },
    flake: {
      observedCatalogRuns,
      flakyCatalogRuns,
      flakeRatePercent,
      quarantinedIds: [...flake.quarantinedIds].sort(),
    },
  };
}
