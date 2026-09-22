/**
 * Per-test risk scoring and trend/metrics anomaly detection — BUILD 6.4
 *
 * Pure, deterministic, evidence-backed. Reuses existing QA evidence:
 * - flake rate (reporting/flake.ts: analyzeFlakes)
 * - regression count (reporting/trend.ts: catalogOutcomeMap / compareRuns)
 * - defect density proxy (reporting/slo.ts: buildSloAnalytics)
 * - trend pass-rate slope and evaluated-count variance (reporting/trend.ts, reporting/metrics.ts)
 *
 * No I/O, no network, no AI provider, no paid/cloud, no new store.
 * Observed facts are strictly separate from generated interpretation.
 */

import type { HistoryEntry } from './history.ts';
import { catalogOutcomeMap, isFailingOutcome } from './trend.ts';
import { analyzeFlakes, type FlakeAnalytics } from './flake.ts';
import { buildSloAnalytics } from './slo.ts';

export const RISK_SCHEMA_VERSION = 1 as const;
export const MAX_RISK = 100 as const;

export type RiskSeverity = 'low' | 'medium' | 'high';
export type RiskFactor = 'flake' | 'regression' | 'defect-density' | 'trend-anomaly';

export interface PerTestRisk {
  catalogId: string;
  riskScore: number;
  severity: RiskSeverity;
  factors: Record<RiskFactor, number>;
  observedFacts: {
    flakeRatePercent: number;
    regressionCount: number;
    defectDensityProxyPer100: number | null;
    trendSlopePercentPoints: number | null;
    evaluatedCount: number;
  };
  interpretation: string;
  evidence: {
    runIds: string[];
    flakeEvidenceRunIds: string[];
    regressionRunIds: string[];
  };
  costCents: number;
  aiAssisted: boolean;
}

export interface Anomaly {
  kind: 'pass-rate' | 'evaluated';
  runId: string;
  observedValue: number;
  expectedRange: [number, number];
  severity: RiskSeverity;
  observedFacts: {
    runId: string;
    kind: string;
    observedValue: number;
    mean: number;
    stdev: number;
  };
  interpretation: string;
  costCents: number;
  aiAssisted: boolean;
}

function severityForScore(score: number): RiskSeverity {
  if (score >= 70) return 'high';
  if (score >= 40) return 'medium';
  return 'low';
}

function roundScore(value: number): number {
  return Math.max(0, Math.min(MAX_RISK, Math.round(value)));
}

/**
 * Build deterministic per-test risk scores from history.
 * Returns [] when history has <1 execution run — never throws.
 */
export function buildRiskScores(history: readonly HistoryEntry[]): PerTestRisk[] {
  if (history.length === 0) return [];

  // Collect per-catalog flake rates
  const flake: FlakeAnalytics = analyzeFlakes(history, { schemaVersion: 1, entries: [] });
  const flakeById = new Map<string, number>();
  for (const t of flake.tests) flakeById.set(t.catalogId, t.flakeRatePercent);

  // Regression counts per catalog: count how many times a catalog was failing after being passed before
  // Simplified: for each catalog, count baseline->current regressions across consecutive execution runs
  const executionRuns = history.filter((e) => e.manifest.totals.total > 0);
  const regressionCounts = new Map<string, number>();
  const catalogIds = new Set<string>();
  for (const e of history) {
    for (const rec of e.manifest.tests) {
      if (rec.catalogId) catalogIds.add(rec.catalogId);
    }
  }
  // For each consecutive pair, check compare logic
  for (let i = 1; i < executionRuns.length; i++) {
    const base = executionRuns[i - 1]!;
    const cur = executionRuns[i]!;
    const baseMap = catalogOutcomeMap(base.manifest);
    const curMap = catalogOutcomeMap(cur.manifest);
    for (const id of catalogIds) {
      const b = baseMap.get(id) ?? null;
      const c = curMap.get(id) ?? null;
      const bFail = b !== null && isFailingOutcome(b);
      const cFail = c !== null && isFailingOutcome(c);
      // regression: previously not failing, now failing
      if (cFail && !bFail && b !== null) {
        regressionCounts.set(id, (regressionCounts.get(id) ?? 0) + 1);
      }
    }
  }

  // Defect density proxy per 100 (global, applied to each test as shared risk)
  const slo = buildSloAnalytics(history, flake, 0, 0);
  const defectDensity = slo.defectDensity.observedDefectDensityProxyPer100Tests ?? 0;

  // Trend slope: simple difference between last two pass rates
  const passRates: number[] = [];
  for (const e of executionRuns) {
    const total = e.manifest.totals.total;
    const passed = e.manifest.totals.passed;
    const rate = total === 0 ? 0 : (passed / total) * 100;
    passRates.push(rate);
  }
  let trendSlope: number | null = null;
  if (passRates.length >= 2) {
    const last = passRates[passRates.length - 1]!;
    const prev = passRates[passRates.length - 2]!;
    trendSlope = Math.round((last - prev) * 10) / 10;
  }
  const trendAnomalySignal = trendSlope !== null && trendSlope < -1 ? Math.min(20, Math.abs(trendSlope) * 2) : 0;

  const out: PerTestRisk[] = [];
  for (const id of [...catalogIds].sort()) {
    const flakeRate = flakeById.get(id) ?? 0;
    const regressions = regressionCounts.get(id) ?? 0;
    const flakeFactor = Math.min(40, flakeRate * 0.4); // up to 40
    const regressionFactor = Math.min(30, regressions * 15); // up to 30, 2 regressions = 30
    const defectFactor = Math.min(20, defectDensity * 2); // up to 20, 10 per 100 = 20
    const anomalyFactor = trendAnomalySignal * 0.5; // up to 10

    const score = roundScore(flakeFactor + regressionFactor + defectFactor + anomalyFactor);
    const severity = severityForScore(score);

    const observedFacts = {
      flakeRatePercent: flakeRate,
      regressionCount: regressions,
      defectDensityProxyPer100: defectDensity,
      trendSlopePercentPoints: trendSlope,
      evaluatedCount: history.length,
    };

    const interpretation =
      score >= 70
        ? `High risk — flake ${flakeRate}% + ${regressions} regression(s) + defect density ${defectDensity}`
        : score >= 40
          ? `Medium risk — review flake/regression signals`
          : `Low risk — no strong signals`;

    const flakeRec = flake.tests.find((t) => t.catalogId === id);
    out.push({
      catalogId: id,
      riskScore: score,
      severity,
      factors: {
        flake: Math.round(flakeFactor),
        regression: Math.round(regressionFactor),
        'defect-density': Math.round(defectFactor),
        'trend-anomaly': Math.round(anomalyFactor),
      },
      observedFacts,
      interpretation,
      evidence: {
        runIds: executionRuns.map((e) => e.runId),
        flakeEvidenceRunIds: flakeRec?.evidenceRunIds ?? [],
        regressionRunIds: regressions > 0 ? executionRuns.slice(-2).map((e) => e.runId) : [],
      },
      costCents: 0,
      aiAssisted: false,
    });
  }

  // Sort deterministic: riskScore desc, then catalogId asc, capped elsewhere but here return all
  return out.sort((a, b) => b.riskScore - a.riskScore || a.catalogId.localeCompare(b.catalogId));
}

/**
 * Deterministic anomaly detection on trend/metrics pass-rate and evaluated counts.
 * Uses existing trend points / metrics points.
 * No randomness, no external service.
 */
export function detectAnomalies(
  trendPoints: Array<{ runId: string; passRate: number }>,
  metricsPoints: Array<{ runId: string; evaluated: number }> | null,
): Anomaly[] {
  const out: Anomaly[] = [];

  // Pass-rate anomaly: z-score >2 on last point vs history
  if (trendPoints.length >= 3) {
    const values = trendPoints.map((p) => p.passRate);
    const last = values[values.length - 1]!;
    const rest = values.slice(0, -1);
    const mean = rest.reduce((a, b) => a + b, 0) / rest.length;
    const variance = rest.reduce((a, b) => a + (b - mean) ** 2, 0) / rest.length;
    const stdev = Math.sqrt(variance);
    if (stdev > 0) {
      const z = (last - mean) / stdev;
      if (Math.abs(z) > 2) {
        const expected: [number, number] = [Math.round((mean - 2 * stdev) * 10) / 10, Math.round((mean + 2 * stdev) * 10) / 10];
        out.push({
          kind: 'pass-rate',
          runId: trendPoints[trendPoints.length - 1]!.runId,
          observedValue: last,
          expectedRange: expected,
          severity: Math.abs(z) > 3 ? 'high' : 'medium',
          observedFacts: { runId: trendPoints[trendPoints.length - 1]!.runId, kind: 'pass-rate', observedValue: last, mean: Math.round(mean * 10) / 10, stdev: Math.round(stdev * 10) / 10 },
          interpretation: `Pass-rate anomaly: ${last}% vs expected ${expected[0]}–${expected[1]}% (z=${Math.round(z * 10) / 10})`,
          costCents: 0,
          aiAssisted: false,
        });
      }
    }
  }

  // Evaluated-count anomaly: last evaluated vs mean of rest
  if (metricsPoints && metricsPoints.length >= 3) {
    const vals = metricsPoints.map((p) => p.evaluated);
    const last = vals[vals.length - 1]!;
    const rest = vals.slice(0, -1);
    const mean = rest.reduce((a, b) => a + b, 0) / rest.length;
    const stdev = Math.sqrt(rest.reduce((a, b) => a + (b - mean) ** 2, 0) / rest.length) || 1;
    const z = (last - mean) / stdev;
    if (Math.abs(z) > 2) {
      const expected: [number, number] = [Math.round(mean - 2 * stdev), Math.round(mean + 2 * stdev)];
      out.push({
        kind: 'evaluated',
        runId: metricsPoints[metricsPoints.length - 1]!.runId,
        observedValue: last,
        expectedRange: expected,
        severity: Math.abs(z) > 3 ? 'high' : 'medium',
        observedFacts: { runId: metricsPoints[metricsPoints.length - 1]!.runId, kind: 'evaluated', observedValue: last, mean: Math.round(mean), stdev: Math.round(stdev) },
        interpretation: `Evaluated-count anomaly: ${last} vs expected ${expected[0]}–${expected[1]} (z=${Math.round(z * 10) / 10})`,
        costCents: 0,
        aiAssisted: false,
      });
    }
  }

  // Deterministic sort
  return out.sort((a, b) => a.runId.localeCompare(b.runId) || a.kind.localeCompare(b.kind));
}
