import type { HistoryEntry } from './history.ts';
import { SLO_TARGET_PASS_RATE_PERCENT } from './slo.ts';
import {
  buildTrendPoints,
  compareRuns,
  type TrendComparison,
} from './trend.ts';

export const AI_POLICY_SCHEMA_VERSION = 1 as const;
export const AI_MAX_PASS_RATE_DROP_PERCENT_POINTS = 1;
export const AI_MAX_REGRESSIONS = 0;
export const AI_MAX_INTRODUCED_FAILURES = 0;
export const AI_MAX_DROPPED_CHECKS = 0;

export interface TrendPolicyReport {
  schemaVersion: typeof AI_POLICY_SCHEMA_VERSION;
  baselineRunId: string;
  currentRunId: string;
  baselinePassRate: number;
  currentPassRate: number;
  passRateDropPercentPoints: number;
  comparison: {
    regressions: number;
    introduced: number;
    fixed: number;
    stillFailing: number;
    dropped: number;
    unchanged: number;
  };
  thresholds: {
    targetPassRatePercent: number;
    maxPassRateDropPercentPoints: number;
    maxRegressions: number;
    maxIntroducedFailures: number;
    maxDroppedChecks: number;
  };
  thresholdBreaches: string[];
  rollbackReviewRequired: boolean;
}

function round(value: number): number {
  return Number(value.toFixed(2));
}

function passRate(entries: readonly HistoryEntry[], runId: string): number {
  const point = buildTrendPoints(entries).find((item) => item.runId === runId);
  if (point === undefined) {
    throw new Error(`run id "${runId}" is not an execution run with test outcomes`);
  }
  return point.passRate;
}

function reasons(
  baselinePassRate: number,
  currentPassRate: number,
  comparison: TrendComparison,
): string[] {
  const output: string[] = [];
  const drop = round(baselinePassRate - currentPassRate);

  if (currentPassRate < SLO_TARGET_PASS_RATE_PERCENT) {
    output.push(`current pass rate ${currentPassRate}% is below the ${SLO_TARGET_PASS_RATE_PERCENT}% SLO`);
  }
  if (drop > AI_MAX_PASS_RATE_DROP_PERCENT_POINTS) {
    output.push(`pass-rate drop ${drop}pp exceeds ${AI_MAX_PASS_RATE_DROP_PERCENT_POINTS}pp`);
  }
  if (comparison.regressions.length > AI_MAX_REGRESSIONS) {
    output.push(`${comparison.regressions.length} regression(s) detected`);
  }
  if (comparison.introduced.length > AI_MAX_INTRODUCED_FAILURES) {
    output.push(`${comparison.introduced.length} introduced failure(s) detected`);
  }
  if (comparison.dropped.length > AI_MAX_DROPPED_CHECKS) {
    output.push(`${comparison.dropped.length} dropped check(s) detected`);
  }

  return output;
}

export function buildTrendPolicy(
  entries: readonly HistoryEntry[],
  baseline: HistoryEntry,
  current: HistoryEntry,
): TrendPolicyReport {
  const baselinePassRate = passRate(entries, baseline.runId);
  const currentPassRate = passRate(entries, current.runId);
  const comparison = compareRuns(baseline, current);
  const thresholdBreaches = reasons(baselinePassRate, currentPassRate, comparison);

  return {
    schemaVersion: AI_POLICY_SCHEMA_VERSION,
    baselineRunId: baseline.runId,
    currentRunId: current.runId,
    baselinePassRate,
    currentPassRate,
    passRateDropPercentPoints: round(baselinePassRate - currentPassRate),
    comparison: {
      regressions: comparison.regressions.length,
      introduced: comparison.introduced.length,
      fixed: comparison.fixed.length,
      stillFailing: comparison.stillFailing.length,
      dropped: comparison.dropped.length,
      unchanged: comparison.unchanged,
    },
    thresholds: {
      targetPassRatePercent: SLO_TARGET_PASS_RATE_PERCENT,
      maxPassRateDropPercentPoints: AI_MAX_PASS_RATE_DROP_PERCENT_POINTS,
      maxRegressions: AI_MAX_REGRESSIONS,
      maxIntroducedFailures: AI_MAX_INTRODUCED_FAILURES,
      maxDroppedChecks: AI_MAX_DROPPED_CHECKS,
    },
    thresholdBreaches,
    rollbackReviewRequired: thresholdBreaches.length > 0,
  };
}
