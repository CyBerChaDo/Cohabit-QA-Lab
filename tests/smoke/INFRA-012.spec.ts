/**
 * INFRA-012 — the machine-readable catalog export is complete, versioned, and
 * consistent with the catalog.
 *
 * The catalog lives in TypeScript; future tooling must consume a serializable
 * mirror without importing the source module. This spec pins that contract:
 * the export contains every catalog entry, ids and key fields match, counts are
 * correct, and the schema version is declared. Pure logic — no browser fixtures
 * needed, like DATA-001.
 */

import { test, expect } from '../../fixtures/test.ts';
import { buildCatalogExport } from '../../test-cases/export.ts';
import { buildCatalogReport } from '../../reporting/catalog-report.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import { isAutomated } from '../../test-cases/types.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test(
  'catalog export matches the catalog, is versioned, and carries counts',
  { tag: ['@INFRA-012', '@smoke', '@read-only', '@reporting', '@phase15'] },
  async () => {
    const export_ = buildCatalogExport();

    // Version declared and stable.
    expect(export_.schemaVersion).toBe(1);
    expect(export_.source).toBe('TEST_CATALOG');
    expect(export_.generatedAt).toBeTruthy();

    // Every catalog entry appears with its id and key fields.
    expect(export_.catalog).toHaveLength(TEST_CATALOG.length);
    for (const entry of TEST_CATALOG) {
      const found = export_.catalog.find((c) => c.id === entry.id);
      expect(found).toBeDefined();
      expect(found?.title).toBe(entry.title);
      expect(found?.feature).toBe(entry.feature);
      expect(found?.status).toBe(entry.status);
      expect(found?.priority).toBe(entry.priority);
      expect(found?.severity).toBe(entry.severity);
      expect(found?.specPath).toBe(entry.specPath);
    }

    // Counts are correct and honest: automated vs non-automated distinction is preserved.
    expect(export_.counts.total).toBe(TEST_CATALOG.length);
    expect(export_.counts.automated).toBe(TEST_CATALOG.filter(isAutomated).length);
    expect(export_.counts.nonAutomated).toBe(TEST_CATALOG.filter((e) => !isAutomated(e)).length);
    expect(export_.counts.retired).toBe(TEST_CATALOG.filter((e) => e.status === 'retired').length);

    // Domains cover the declared vocabulary.
    const domainCodes = new Set(export_.domains.map((d) => d.code));
    expect(domainCodes.has('INFRA')).toBe(true);
    expect(domainCodes.has('AUTH')).toBe(true);
    expect(domainCodes.has('HEALTH')).toBe(true);
    // Cohabit domains declared in this phase appear with entries.
    expect(domainCodes.has('SEC')).toBe(true);
    expect(domainCodes.has('API')).toBe(true);
  },
);

test(
  'Phase 18.4 (S3) — catalog report builder totals and groupings are internally consistent',
  { tag: ['@INFRA-012', '@smoke', '@read-only', '@reporting'] },
  () => {
    const report = buildCatalogReport();

    // Totals reconcile: every entry is counted exactly once.
    expect(report.catalogTotal).toBe(TEST_CATALOG.length);
    expect(report.automatedTotal + report.nonAutomatedTotal).toBe(report.nonRetiredTotal);
    expect(report.nonRetiredTotal + report.retiredTotal).toBe(report.catalogTotal);
    expect(Object.values(report.byStatus).reduce((a, b) => a + b, 0)).toBe(report.catalogTotal);

    // byStatus spans the FULL catalog: every status key is present.
    for (const status of ['automated', 'manual', 'planned', 'blocked', 'retired'] as const) {
      expect(report.byStatus[status]).toBe(TEST_CATALOG.filter((e) => e.status === status).length);
    }

    // Groupings agree with the shared predicates and the unfinished list reconciles.
    expect(report.automatedTotal).toBe(TEST_CATALOG.filter(isAutomated).length);
    expect(report.unfinished).toHaveLength(report.nonAutomatedTotal);
    for (const entry of report.unfinished) {
      expect(isAutomated(entry)).toBe(false);
    }

    // Deterministic: same input yields an identical report.
    expect(buildCatalogReport()).toEqual(report);
  },
);

test(
  'Phase 18.4 (S3) — byStatus counts the full catalog, including retired entries',
  { tag: ['@INFRA-012', '@smoke', '@read-only', '@reporting'] },
  () => {
    const baseline = buildCatalogReport();
    const synthetic = {
      ...TEST_CATALOG[0]!,
      id: 'SYN-RETIRED-1',
      status: 'retired' as const,
      retiredReason: 'synthetic S3 fixture',
    };
    const withRetired = buildCatalogReport([...TEST_CATALOG, synthetic]);

    // The retired entry appears in the full-catalog status table and the catalog total...
    expect(withRetired.byStatus['retired']).toBe(baseline.byStatus['retired']! + 1);
    expect(withRetired.catalogTotal).toBe(TEST_CATALOG.length + 1);
    expect(Object.values(withRetired.byStatus).reduce((a, b) => a + b, 0)).toBe(
      withRetired.catalogTotal,
    );
    // ...while every live-only grouping excludes it, exactly as before.
    expect(withRetired.nonRetiredTotal).toBe(baseline.nonRetiredTotal);
    expect(withRetired.automatedTotal).toBe(baseline.automatedTotal);
    expect(withRetired.unfinished).toEqual(baseline.unfinished);
  },
);

test(
  'Phase 18.4 (S3) — dashboard and CLI delegate to the same catalog builder',
  { tag: ['@INFRA-012', '@smoke', '@read-only', '@reporting'] },
  () => {
    // Both consumers must compute through reporting/catalog-report.ts, never locally.
    const serverSource = readFileSync(join(process.cwd(), 'dashboard', 'server.ts'), 'utf8');
    expect(serverSource).toContain('buildCatalogReport()');
    expect(serverSource).not.toContain('countsTowardTotalCoverage');

    const cliSource = readFileSync(join(process.cwd(), 'scripts', 'catalog-report.ts'), 'utf8');
    expect(cliSource).toContain('buildCatalogReport()');
    expect(cliSource).not.toContain('countsTowardTotalCoverage');
    expect(cliSource).not.toContain('countBy');
  },
);
