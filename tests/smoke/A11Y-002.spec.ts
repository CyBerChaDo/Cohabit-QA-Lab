/**
 * A11Y-002 — advanced accessible-name and label detection stays sharp in both directions.
 *
 * The Phase 12 advanced collector (helpers/a11y-advanced.ts) adds two kinds beyond the Phase 1.5
 * baseline (A11Y-001): interactive widgets and links without an accessible name, and labels whose
 * Control-For reference has no matching control on the page. The same honesty rule as the
 * baseline applies — a detector that always returns nothing would otherwise certify broken pages
 * forever — so both detectors are exercised positively (the healthy placeholder stays silent) and
 * negatively (the deliberate a11y-advanced-defective furniture surfaces every planted defect).
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  collectA11yAdvancedFindings,
  type A11yAdvancedKind,
} from '../../helpers/a11y-advanced.ts';

const NAME_LABEL_KINDS: readonly A11yAdvancedKind[] = [
  'widget-without-accessible-name',
  'label-without-control',
];

test(
  'accessible-name and label detectors are sharp in both directions',
  { tag: ['@A11Y-002', '@accessibility', '@read-only', '@phase12'] },
  async ({ page }) => {
    await page.goto('/');
    let healthy = await collectA11yAdvancedFindings(page);
    healthy = healthy.filter((finding) => NAME_LABEL_KINDS.includes(finding.kind));
    expect(healthy, `healthy placeholder should be clean, got: ${JSON.stringify(healthy)}`).toEqual([]);

    await expect(page.getByRole('button', { name: 'Toggle details' })).toBeVisible();
    await expect(page.getByLabel('Echo this text')).toBeVisible();

    await page.goto('/a11y-advanced-defective.html');
    const defective = await collectA11yAdvancedFindings(page);
    const kinds = defective.map((finding) => finding.kind);
    for (const kind of NAME_LABEL_KINDS) {
      expect(kinds, `collector missed planted defect ${kind}; findings: ${JSON.stringify(defective)}`).toContain(
        kind,
      );
    }
  },
);