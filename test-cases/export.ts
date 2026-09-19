/**
 * Machine-readable catalog export.
 *
 * The catalog lives in TypeScript, but future tooling (the dashboard and
 * AI-assisted analysis) must be able to consume it without importing the
 * source module. This module builds a versioned, serializable mirror of
 * `TEST_CATALOG`, so the engine can emit a stable contract that the UI
 * reads without reinterpreting the catalog logic.
 *
 * The verifier cross-checks the export against `TEST_CATALOG` itself, so the
 * mirror cannot drift silently.
 */

import { TEST_CATALOG } from './index.ts';
import { DOMAINS } from './domains.ts';
import { isAutomated } from './types.ts';

export interface CatalogExportDomain {
  code: string;
  title: string;
  intent: string;
  entryCount: number;
  automatedCount: number;
}

export interface CatalogExport {
  schemaVersion: 1;
  generatedAt: string;
  source: 'TEST_CATALOG';
  catalog: Array<{
    id: string;
    title: string;
    feature: string;
    category: string;
    priority: string;
    severity: string;
    roles: readonly string[];
    environments: readonly string[];
    preconditions: readonly string[];
    dataRequirements: readonly string[];
    steps: readonly string[];
    expected: string;
    tags: readonly string[];
    status: string;
    regression: string;
    riskClass: string;
    productionSafe: boolean;
    expectedSideEffects: string;
    specPath: string | null;
    blockedReason: string | null;
    retiredReason: string | null;
    notes: string | null;
  }>;
  domains: CatalogExportDomain[];
  counts: {
    total: number;
    automated: number;
    nonAutomated: number;
    retired: number;
  };
}

export function buildCatalogExport(): CatalogExport {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    generatedAt: now,
    source: 'TEST_CATALOG',
    catalog: TEST_CATALOG.map((entry) => ({
      id: entry.id,
      title: entry.title,
      feature: entry.feature,
      category: entry.category,
      priority: entry.priority,
      severity: entry.severity,
      roles: entry.roles,
      environments: entry.environments,
      preconditions: entry.preconditions,
      dataRequirements: entry.dataRequirements,
      steps: entry.steps,
      expected: entry.expected,
      tags: [...entry.tags],
      status: entry.status,
      regression: entry.regression,
      riskClass: entry.riskClass,
      productionSafe: entry.productionSafe,
      expectedSideEffects: entry.expectedSideEffects,
      specPath: entry.specPath,
      blockedReason: entry.blockedReason,
      retiredReason: entry.retiredReason,
      notes: entry.notes,
    })),
    domains: DOMAINS.map((domain) => {
      const inDomain = TEST_CATALOG.filter((e) => e.feature === domain.code);
      return {
        code: domain.code,
        title: domain.title,
        intent: domain.intent,
        entryCount: inDomain.length,
        automatedCount: inDomain.filter(isAutomated).length,
      };
    }),
    counts: {
      total: TEST_CATALOG.length,
      automated: TEST_CATALOG.filter(isAutomated).length,
      nonAutomated: TEST_CATALOG.filter((e) => !isAutomated(e)).length,
      retired: TEST_CATALOG.filter((e) => e.status === 'retired').length,
    },
  };
}
