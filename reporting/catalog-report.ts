/**
 * Catalog reporting — the pure, tested half of catalog coverage reporting.
 *
 * The CLI (`scripts/catalog-report.ts`, `npm run catalog:report`) owns text formatting and
 * stdout; this module owns the coverage math so the contract cannot drift silently. INFRA-012
 * pins the contract: totals, full-catalog status counts, and per-domain/category/risk/priority/
 * severity groupings derived from the same predicates the rest of the lab uses.
 *
 * Phase 18.4 (S3) — single authority. The dashboard (`dashboard/server.ts`) and the CLI
 * previously computed this math independently and disagreed on one point: the dashboard
 * counted `byStatus` over the FULL catalog while the CLI counted it over live entries only.
 * The pinned authority is the full catalog — a retired entry is still a catalog entry, and a
 * status table that silently drops a status is a lie by omission. Both consumers delegate here.
 *
 * Properties:
 * - Pure and deterministic: no I/O, no clock, no randomness. Iteration follows catalog order,
 *   domain-registry order, and fixed vocabulary tuples; the only sort is numeric (category
 *   totals descending, stable over first-seen catalog order), never locale-dependent.
 * - Accepts entries explicitly (defaulting to `TEST_CATALOG`) so tests can pin retired-entry
 *   semantics with synthetic entries without touching the real catalog.
 */

import { TEST_CATALOG } from '../test-cases/index.ts';
import {
  countsTowardTotalCoverage,
  isAutomated,
  type TestCaseDefinition,
  type TestStatus,
} from '../test-cases/types.ts';
import { DOMAINS } from '../test-cases/domains.ts';

/** Status vocabulary in display order. `retired` is last, never omitted. */
const STATUSES: readonly TestStatus[] = ['automated', 'manual', 'planned', 'blocked', 'retired'];

const RISK_CLASSES = ['read-only', 'mutating', 'destructive'] as const;
const PRIORITIES = ['P1', 'P2', 'P3', 'P4'] as const;
const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'] as const;

export interface CatalogDomainCounts {
  code: string;
  title: string;
  automated: number;
  total: number;
}

export interface CatalogRiskCounts {
  risk: string;
  count: number;
}

export interface CatalogCategoryCounts {
  category: string;
  automated: number;
  total: number;
}

export interface CatalogPriorityCounts {
  priority: string;
  count: number;
}

export interface CatalogSeverityCounts {
  severity: string;
  count: number;
}

export interface CatalogReport {
  catalogTotal: number;
  nonRetiredTotal: number;
  automatedTotal: number;
  nonAutomatedTotal: number;
  retiredTotal: number;
  /**
   * Counts over the FULL catalog, including retired entries. This is the pinned S3 authority:
   * the values sum to `catalogTotal`, and `retired` is always present (possibly zero).
   */
  byStatus: Record<string, number>;
  byDomain: CatalogDomainCounts[];
  byRisk: CatalogRiskCounts[];
  /** Totals descending; ties keep first-seen catalog order (stable numeric sort, no collation). */
  byCategory: CatalogCategoryCounts[];
  byPriority: CatalogPriorityCounts[];
  bySeverity: CatalogSeverityCounts[];
  /** Live, non-automated entries in catalog order. */
  unfinished: TestCaseDefinition[];
}

/**
 * Build the catalog coverage report from catalog entries.
 *
 * `live` (non-retired) drives every grouping except `byStatus`; `byStatus` alone spans the
 * full input. Automated means `isAutomated`; everything else live is unfinished business.
 */
export function buildCatalogReport(
  entries: readonly TestCaseDefinition[] = TEST_CATALOG,
): CatalogReport {
  const live = entries.filter(countsTowardTotalCoverage);
  const automated = live.filter(isAutomated);

  const byStatus: Record<string, number> = {};
  for (const status of STATUSES) {
    byStatus[status] = entries.filter((entry) => entry.status === status).length;
  }

  const byDomain: CatalogDomainCounts[] = DOMAINS.map((domain) => {
    const inDomain = live.filter((entry) => entry.feature === domain.code);
    return {
      code: domain.code,
      title: domain.title,
      automated: inDomain.filter(isAutomated).length,
      total: inDomain.length,
    };
  });

  const categoryTotals = new Map<string, number>();
  for (const entry of live) {
    categoryTotals.set(entry.category, (categoryTotals.get(entry.category) ?? 0) + 1);
  }
  const byCategory: CatalogCategoryCounts[] = [...categoryTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([category, total]): CatalogCategoryCounts => ({
      category,
      automated: live.filter((entry) => entry.category === category && isAutomated(entry)).length,
      total,
    }));

  return {
    catalogTotal: entries.length,
    nonRetiredTotal: live.length,
    automatedTotal: automated.length,
    nonAutomatedTotal: live.length - automated.length,
    retiredTotal: entries.filter((entry) => entry.status === 'retired').length,
    byStatus,
    byDomain,
    byRisk: RISK_CLASSES.map(
      (risk): CatalogRiskCounts => ({
        risk,
        count: live.filter((entry) => entry.riskClass === risk).length,
      }),
    ),
    byCategory,
    byPriority: PRIORITIES.map(
      (priority): CatalogPriorityCounts => ({
        priority,
        count: live.filter((entry) => entry.priority === priority).length,
      }),
    ),
    bySeverity: SEVERITIES.map(
      (severity): CatalogSeverityCounts => ({
        severity,
        count: live.filter((entry) => entry.severity === severity).length,
      }),
    ),
    unfinished: live.filter((entry) => !isAutomated(entry)),
  };
}
