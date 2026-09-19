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
import { TEST_CATALOG } from '../../test-cases/index.ts';
import { isAutomated } from '../../test-cases/types.ts';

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
