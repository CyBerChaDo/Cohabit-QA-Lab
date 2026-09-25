/**
 * A11Y-011 — duplicate `id` attributes are detected and never certified over.
 *
 * Duplicate ids break the anchor/#hash, label[for], aria-labelledby and aria-controls resolution,
 * so a page must keep every id unique. The healthy placeholder has no duplicates and must stay
 * silent; the dedicated duplicate-id furniture (test-data/pages/a11y-duplicate-ids.html) plants
 * two duplicated ids, so the detector proves it is sharp in both directions.
 */

import { test, expect } from '../../fixtures/test.ts';
import { collectA11yAdvancedFindings, findDuplicateIds } from '../../helpers/a11y-advanced.ts';

test(
  'duplicate-id detection is sharp in both directions',
  { tag: ['@A11Y-011', '@accessibility', '@read-only', '@phase12'] },
  async ({ page }) => {
    await page.goto('/');
    expect(await findDuplicateIds(page), 'healthy placeholder should have no duplicate ids').toEqual([]);
    const healthy = await collectA11yAdvancedFindings(page);
    expect(
      healthy.filter((finding) => finding.kind === 'duplicate-id'),
      `placeholder must be clean, got: ${JSON.stringify(healthy)}`,
    ).toEqual([]);

    await page.goto('/a11y-duplicate-ids.html');
    const duplicates = await findDuplicateIds(page);
    expect(duplicates).toEqual(['shared-id', 'shared-name']);
    const findings = await collectA11yAdvancedFindings(page);
    const duplicateFindings = findings.filter((finding) => finding.kind === 'duplicate-id');
    expect(duplicateFindings.map((finding) => finding.context)).toEqual(['shared-id', 'shared-name']);
  },
);