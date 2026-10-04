/**
 * Deterministic QA recommendations — BUILD 6.3 foundation.
 *
 * Reuses existing QA evidence (trend-policy, SLO, flake, failure clustering, metrics, history)
 * to generate actionable, evidence-backed recommendations. No new analytics engine, no new store.
 *
 * Properties:
 * - Deterministic: same QI state → byte-identical recommendations. No randomness, no wall clock,
 *   no locale-dependent ordering, no LLM by default. An identity is derived from the recommendation's
 *   own facts and its position in the final capped order, never from the clock or a random draw.
 * - Evidence-backed: every recommendation cites observed facts (runIds, catalogIds, rates) and
 *   separates them from generated interpretation.
 * - Safety-controlled: AI-assisted generation is disabled by default (`AI_ASSIST_ENABLED=false`),
 *   cost-capped (`AI_COST_CENTS_LIMIT=0`), read-only, no production mutation, no paid/cloud
 *   required. When no AI provider is configured, degrades gracefully to deterministic recommendations.
 * - Local-first/read-only: pure function, no I/O, no network.
 */

import type { TrendPolicyReport } from './trend-policy.ts';

export const RECOMMENDATIONS_SCHEMA_VERSION = 1 as const;
export const RECOMMENDATIONS_ENABLED = true as const;
export const AI_ASSIST_ENABLED = false as const;
export const AI_COST_CENTS_LIMIT = 0 as const;
export const MAX_RECOMMENDATIONS = 5 as const;

export type RecommendationSeverity = 'info' | 'warn' | 'critical';
export type RecommendationKind =
  | 'rollback-review'
  | 'fix-regression'
  | 'investigate-introduced'
  | 'address-dropped'
  | 'quarantine-flake'
  | 'investigate-cluster'
  | 'slo-breach'
  | 'incomplete-run';

export interface Recommendation {
  id: string;
  kind: RecommendationKind;
  severity: RecommendationSeverity;
  title: string;
  description: string;
  /** Raw observed facts — never generated, always from evidence */
  observedFacts: Record<string, unknown>;
  /** Generated interpretation — separated from facts */
  interpretation: string;
  evidence: {
    runIds?: string[];
    catalogIds?: string[];
    clusterIds?: string[];
  };
  costCents: number;
  aiAssisted: boolean;
}

/**
 * A recommendation before its identity is assigned.
 *
 * `id` is deliberately absent here: it is derived from the recommendation's kind and its index in
 * the final severity-ranked, capped order, which is a pure function of the input. Binding it any
 * earlier is where a wall clock or a random draw would creep back in.
 */
type DraftRecommendation = Omit<Recommendation, 'id'>;

/**
 * The Quality Intelligence signals this module consumes.
 *
 * Every field is nullable and carries no status flag: since Phase 18.3 (F7) the dashboard wraps each
 * signal in a `Signal<T>` envelope and unwraps it here, at the boundary, so an unresolved signal
 * arrives as `null` — the shape these rules already understood. This module therefore stays a pure
 * function of its input and never learns about the envelope (ADR-0035).
 */
export interface RecommendationsInput {
  policy: TrendPolicyReport | null;
  failureGate: { failed: boolean; runId: string | null; failedCount: number; timedOutCount: number; incomplete: string | null; coverageGap: string | null } | null;
  slo: {
    targetPassRatePercent: number;
    currentPassRate: number | null;
    met: boolean | null;
    errorBudgetConsumedPercent: number | null;
    defectDensity: { observedDefectDensityProxyPer100Tests: number | null } | null;
    flake: { flakeRatePercent: number | null; quarantinedIds: string[] } | null;
  } | null;
  failureClusters: Array<{ clusterId: string; catalogId: string | null; occurrenceCount: number }> | null;
  /**
   * Fired alerts as reported by the pure alert engine (reporting/metrics-alerts.ts). Declared for
   * completeness of the QI state this module is handed; no rule below reads it, and the engine —
   * not this module — remains the single place a rule is evaluated.
   */
  alerts: { schemaVersion: number; checked: number; fired: Array<{ ruleId: string; severity: string }> } | null;
  metrics: { points: Array<{ runId: string; passed: number; failed: number; evaluated: number }> } | null;
  trend: { points: Array<{ runId: string; passed: number; failed: number; passRate: number }> } | null;
}

function rec(
  kind: RecommendationKind,
  severity: RecommendationSeverity,
  title: string,
  description: string,
  observedFacts: Record<string, unknown>,
  interpretation: string,
  evidence: Recommendation['evidence'],
): DraftRecommendation {
  return {
    kind,
    severity,
    title,
    description,
    observedFacts,
    interpretation,
    evidence,
    costCents: 0,
    aiAssisted: false,
  };
}

/**
 * Deterministic recommendations from QI state.
 * Returns [] when disabled or when QI is unavailable/empty — never throws.
 * Cost is 0 and aiAssisted is false when AI_ASSIST_ENABLED is false (default).
 */
export function buildRecommendations(input: RecommendationsInput): Recommendation[] {
  if (!RECOMMENDATIONS_ENABLED) return [];
  // Graceful degrade if AI assist requested but no provider — still deterministic
  const aiAssisted = AI_ASSIST_ENABLED && AI_COST_CENTS_LIMIT > 0 ? false : false; // deterministic fallback
  const out: DraftRecommendation[] = [];

  // Observed facts first — never invent
  const policy = input.policy;
  const gate = input.failureGate;
  const slo = input.slo;
  const clusters = input.failureClusters;

  // 1. Rollback review (critical) — directly from policy.observedFacts
  if (policy?.rollbackReviewRequired) {
    out.push(
      rec(
        'rollback-review',
        'critical',
        'Rollback review required',
        `Threshold breaches: ${policy.thresholdBreaches.join('; ') || 'breach detected'}`,
        { baselineRunId: policy.baselineRunId, currentRunId: policy.currentRunId, thresholdBreaches: policy.thresholdBreaches, comparison: policy.comparison },
        `Current pass rate ${policy.currentPassRate}% vs baseline ${policy.baselinePassRate}% — review rollout before promoting.`,
        { runIds: [policy.baselineRunId, policy.currentRunId] },
      ),
    );
  }

  // 2. Fix regressions
  if (policy && policy.comparison.regressions > 0) {
    out.push(
      rec(
        'fix-regression',
        'critical',
        `Fix ${policy.comparison.regressions} regression(s)`,
        `${policy.comparison.regressions} check(s) passed in baseline but failing now`,
        { regressions: policy.comparison.regressions, baselineRunId: policy.baselineRunId, currentRunId: policy.currentRunId },
        `Prioritize fixing regressions — they indicate new breakage.`,
        { runIds: [policy.baselineRunId, policy.currentRunId] },
      ),
    );
  }

  // 3. Investigate introduced failures
  if (policy && policy.comparison.introduced > 0) {
    out.push(
      rec(
        'investigate-introduced',
        'warn',
        `Investigate ${policy.comparison.introduced} introduced failure(s)`,
        `${policy.comparison.introduced} new failing check(s) not in baseline`,
        { introduced: policy.comparison.introduced },
        `New failures may be new tests or new breakage — triage.`,
        { runIds: policy.currentRunId ? [policy.currentRunId] : [] },
      ),
    );
  }

  // 4. Address dropped checks
  if (policy && policy.comparison.dropped > 0) {
    out.push(
      rec(
        'address-dropped',
        'warn',
        `Address ${policy.comparison.dropped} dropped check(s)`,
        `${policy.comparison.dropped} check(s) in baseline no longer executed`,
        { dropped: policy.comparison.dropped },
        `Dropped checks are coverage loss — verify plan or restore.`,
        {},
      ),
    );
  }

  // 5. SLO breach
  if (slo && slo.met === false) {
    out.push(
      rec(
        'slo-breach',
        'critical',
        'SLO breach — pass rate below 99%',
        `Current pass rate ${slo.currentPassRate ?? 'unknown'}% below SLO ${slo.targetPassRatePercent}%`,
        { currentPassRate: slo.currentPassRate, target: slo.targetPassRatePercent, errorBudgetConsumed: slo.errorBudgetConsumedPercent },
        `Error budget consumed ${slo.errorBudgetConsumedPercent ?? '?'}% — halt promotion.`,
        {},
      ),
    );
  }

  // 6. Incomplete run
  if (gate?.failed && (gate.incomplete || gate.coverageGap)) {
    out.push(
      rec(
        'incomplete-run',
        'warn',
        'Incomplete or under-covered run',
        [gate.incomplete, gate.coverageGap].filter(Boolean).join('; '),
        { runId: gate.runId, incomplete: gate.incomplete, coverageGap: gate.coverageGap },
        `Run did not report every intended test — re-run.`,
        gate.runId ? { runIds: [gate.runId] } : {},
      ),
    );
  }

  // 7. Quarantine flaky tests
  const flakeRate = slo?.flake?.flakeRatePercent;
  const quarantined = slo?.flake?.quarantinedIds ?? [];
  if (flakeRate !== null && flakeRate !== undefined && flakeRate > 0) {
    out.push(
      rec(
        'quarantine-flake',
        flakeRate >= 20 ? 'warn' : 'info',
        `Flake rate ${flakeRate}% — review quarantine`,
        `${quarantined.length} quarantined, flake rate ${flakeRate}%`,
        { flakeRate, quarantinedCount: quarantined.length },
        quarantined.length > 0 ? `Quarantined ${quarantined.length} — verify.` : `Consider quarantine for flaky checks.`,
        {},
      ),
    );
  }

  // 8. Investigate top failure cluster
  if (clusters && clusters.length > 0) {
    const top = clusters[0]!;
    out.push(
      rec(
        'investigate-cluster',
        top.occurrenceCount >= 3 ? 'warn' : 'info',
        `Investigate top failure cluster ${top.clusterId}`,
        `${top.occurrenceCount} occurrence(s) ${top.catalogId ?? ''} ${top.clusterId}`,
        { clusterId: top.clusterId, occurrenceCount: top.occurrenceCount, catalogId: top.catalogId },
        `Top cluster indicates repeated signature — investigate shared cause.`,
        { clusterIds: [top.clusterId], catalogIds: top.catalogId ? [top.catalogId] : [] },
      ),
    );
  }

  // Safety: cap, deterministic sort, cost 0.
  //
  // Ordering is severity descending, then kind ascending by plain code unit. `localeCompare` is
  // never used here: its result depends on the machine's locale and collation table, so identical
  // evidence could order differently on an operator's laptop than on a CI runner (ADR-0040). Each of
  // the eight rules contributes at most one recommendation and their kinds are distinct, so this is
  // a total order and the stable sort cannot inherit the input order as a tiebreak.
  const sorted = out.sort((a, b) => {
    const sev = { critical: 3, warn: 2, info: 1 } as const;
    const bySeverity = sev[b.severity] - sev[a.severity];
    if (bySeverity !== 0) return bySeverity;
    if (a.kind === b.kind) return 0;
    return a.kind < b.kind ? -1 : 1;
  });
  const capped = sorted.slice(0, MAX_RECOMMENDATIONS);
  // Identity from the capped order, so it is a pure function of the input — no clock, no random draw.
  return capped.map((r, idx) => ({ ...r, id: `${r.kind}-${idx}`, costCents: 0, aiAssisted }));
}
