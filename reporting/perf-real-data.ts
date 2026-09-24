/**
 * Real-data performance timing — the pure, tested half of the C2 harness.
 *
 * `npm run perf:real-data` owns wall-clock timing, the read-only data access and the evidence
 * write under `artifacts/perf/`; this module owns the C2 contract so it cannot drift silently.
 * PERF-003 pins it: the dataset fingerprint, the baseline-refusal semantic, the real-data metric
 * descriptors, and the advisory constants.
 *
 * Everything here is pure: no wall clock, no environment access, no filesystem. The evidence is
 * still produced by the pinned C1 engine (`buildPerfEvidence`, schema v1, tool `perf-measure`);
 * this module only decides WHAT is measured (the five real-data metric descriptors, each at a
 * single real-data size `[1]`) and whether a previous evidence record is a fair baseline.
 *
 * Real-data timings are advisory by design: they are ratio-based regression signals over the QA
 * Lab's own reporting operations on the CURRENT real local data population, never absolute
 * performance guarantees, and never a claim about any external application (ADR-0036).
 */

import { createHash } from 'node:crypto';
import { PerfError, type PerfMetricInput } from './performance.ts';

/** Wall-clock reads per real-data metric, after one warm-up. Moderately higher than C1's 5 because
 *  real-data timings carry more machine variance than deterministic synthetic inputs. */
export const REAL_DATA_READS = 8;

/**
 * Advisory regression ratio limit for real-data comparisons. A current median more than this many
 * times the matching reference median is flagged. Deliberately lax (2x) so it can absorb cache/JIT
 * and tablet load noise while still catching order-of-magnitude regressions; verdicts are advisory
 * output unless the operator opts into --fail-on-regression.
 */
export const REAL_DATA_RATIO_LIMIT = 2;

/** The five read-only reporting operations C2 measures, each over the current real local data. */
export const REAL_DATA_METRIC_IDS = [
  'history-report',
  'trend-points',
  'failure-clustering',
  'metrics-alerts',
  'verify',
] as const;
export type RealDataMetricId = (typeof REAL_DATA_METRIC_IDS)[number];

/**
 * The size of the real local data population a C2 evidence record measured. Comparisons are only
 * meaningful between records that measured the SAME population, so these counts (not timings) are
 * what make two evidence records fair to compare.
 */
export interface RealDataSetInfo {
  /** Recorded entries returned by loadHistory() at measure time. */
  historyEntries: number;
  /** Tests in artifacts/run-manifest.json at measure time (the input the clustering metric reads). */
  runManifestTests: number;
  /** Records in the metrics store at measure time. */
  metricsRecords: number;
  /** Registered alert rules at measure time. */
  alertRules: number;
}

/**
 * Deterministic dataset identity for a real-data measure: a short hash of the population counts.
 * Equal fingerprints mean the same real-data population was measured; anything else means timings
 * are not directly comparable.
 */
export function fingerprintDataset(info: RealDataSetInfo): string {
  const canonical = JSON.stringify({
    historyEntries: info.historyEntries,
    runManifestTests: info.runManifestTests,
    metricsRecords: info.metricsRecords,
    alertRules: info.alertRules,
  });
  return `real:${createHash('sha256').update(canonical).digest('hex').slice(0, 16)}`;
}

/** Two dataset identities match only when they are identical populations. */
export function datasetsMatch(a: string, b: string): boolean {
  return a === b;
}

/** Whether an evidence baseline is a fair comparison for the current measure. */
export type RealDataBaselineMode = 'compare' | 'dataset-differs';

/**
 * Refusals are fail-closed: a baseline comparison is allowed ONLY when the baseline evidence
 * carries a dataset fingerprint equal to the current one. A baseline with no dataset identity
 * (or a different one) is refused rather than compared against, so a timing difference caused by
 * a changed data population can never be read as a code regression.
 */
export function decideBaselineMode(currentDataset: string, baselineDataset: string | null): RealDataBaselineMode {
  if (baselineDataset === null) return 'dataset-differs';
  return datasetsMatch(currentDataset, baselineDataset) ? 'compare' : 'dataset-differs';
}

/**
 * The advisory, human-readable description of one real-data metric. The text records what is
 * measured and, where it matters, the variance caveat so the published evidence reads honestly.
 */
export function realDataMetricDescription(metricId: RealDataMetricId): string {
  switch (metricId) {
    case 'history-report':
      return 'buildHistoryReport over the current real history entry population (loadHistory + report; store/index JSON parsing dominates the measured cost)';
    case 'trend-points':
      return 'buildTrendPoints over the currently loaded real history entries (pure, in-memory)';
    case 'failure-clustering':
      return 'clusterAllManifests over the real run-manifest and every current history manifest (pure read-only engine; never the store-writing CLI)';
    case 'metrics-alerts':
      return 'validateStore + loadRecords + evaluateAlertRules over the real metrics store and rules.json';
    case 'verify':
      return 'end-to-end timing of `node scripts/verify-catalog.ts` (advisory only; measures git + static scan + verification overhead, NOT an analytics engine; highest machine variance)';
  }
}

/**
 * Build the C1 engine's metric inputs for the five real-data descriptors, each measured at the
 * single size `[1]` (the real population as it exists at measure time). Fail-closed on a missing
 * sample list, exactly like the C1 engine refuses to fabricate numbers.
 */
export function buildRealDataMetricInputs(
  samplesByMetricId: Record<RealDataMetricId, readonly number[]>,
): PerfMetricInput[] {
  return REAL_DATA_METRIC_IDS.map((metricId) => {
    const samplesMs = samplesByMetricId[metricId];
    if (!Array.isArray(samplesMs)) {
      throw new PerfError(`real-data metric ${metricId} has no measured samples`);
    }
    return {
      metricId,
      description: realDataMetricDescription(metricId),
      ratioLimit: REAL_DATA_RATIO_LIMIT,
      sizes: [1],
      samplesMs: [samplesMs],
    };
  });
}