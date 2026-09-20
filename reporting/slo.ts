import type { HistoryEntry } from './history.ts';
import type { FlakeAnalytics } from './flake.ts';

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
