/**
 * Dashboard-route latency — the pure, tested half of the C3 harness.
 *
 * `npm run perf:dashboard` owns wall-clock timing, the running-dashboard acquisition, the read-only
 * data health checks and the evidence write under `artifacts/perf/`; this module owns the C3
 * contract so it cannot drift silently. PERF-004 pins it: the single metric identity, the measured
 * route, the advisory constants, the truthful descriptor, and the fail-closed shape expected of the
 * CLI's sample collection.
 *
 * Everything here is pure: no wall clock, no environment access, no filesystem, no browser. The
 * evidence is still produced by the pinned C1 engine (`buildPerfEvidence`, schema v1, tool
 * `perf-measure`); this module only decides WHAT is measured (the operator-visible dashboard route
 * at a single size `[1]`) and reuses the real-data advisory ratio limit so every Phase 11 timing
 * verdict shares one regression boundary.
 *
 * Dashboard-route timings are advisory by design: they are ratio-based regression signals for the
 * QA Lab's own read-only dashboard on the CURRENT real local data, never absolute frontend
 * guarantees, and never a claim about an external application (ADR-0037). The measured window is
 * document + static assets + client bootstrap + `/api/state` round-trip + the synchronous aggregate
 * render; the quality-intelligence panel fetches `/api/quality-intelligence` asynchronously and
 * resolves AFTER that readiness point, so it is deliberately excluded from the measurement.
 */

import { PerfError, type PerfMetricInput } from './performance.ts';
import { REAL_DATA_RATIO_LIMIT } from './perf-real-data.ts';

/** The route whose operator-visible readiness the dashboard metric measures. */
export const DASHBOARD_ROUTE = '/' as const;

/** Measured navigations per run, after one excluded warm-up. Matches C1's read count; the route is a
 *  single, stable page so fewer reads than C2's real-data operations stay statistically comparable. */
export const DASHBOARD_READS = 5;

/** The single dashboard metric measured by C3. */
export const DASHBOARD_METRIC_IDS = ['dashboard-route'] as const;
export type DashboardMetricId = (typeof DASHBOARD_METRIC_IDS)[number];

/**
 * The advisory, human-readable description of the dashboard-route metric. It records what is
 * measured — operator-visible route readiness: document, /app.js, /app.css, client bootstrap, the
 * /api/state round-trip and the synchronous aggregate render — and what is not: the secondary
 * quality-intelligence fetch, which the client starts during bootstrap but which resolves after the
 * measured readiness point, so its cost is deliberately outside the measurement.
 */
export function dashboardRouteMetricDescription(): string {
  return (
    `operator-visible readiness of the repo dashboard at ${DASHBOARD_ROUTE}: document + /app.js + /app.css + ` +
    `client bootstrap + /api/state round-trip + the synchronous aggregate render, timed from navigation ` +
    `start to readiness (#loading removed, #overview populated, no fatal alert); the quality-intelligence ` +
    `panel enriches asynchronously AFTER the readiness point and is deliberately excluded; advisory only — ` +
    `browser/system variance on the local host is expected, so compare only dataset-fingerprint-matching evidence`
  );
}

/**
 * Build the C1 engine's metric inputs for the single dashboard-route descriptor, measured at the
 * size `[1]` (one route, one readiness window). Fail-closed on a missing sample list, exactly like
 * the C1 engine refuses to fabricate numbers.
 */
export function buildDashboardMetricInputs(samplesMs: readonly number[]): PerfMetricInput[] {
  if (!Array.isArray(samplesMs)) {
    throw new PerfError('dashboard-route has no measured samples');
  }
  return [
    {
      metricId: DASHBOARD_METRIC_IDS[0] ?? 'dashboard-route',
      description: dashboardRouteMetricDescription(),
      ratioLimit: REAL_DATA_RATIO_LIMIT,
      sizes: [1],
      samplesMs: [samplesMs],
    },
  ];
}