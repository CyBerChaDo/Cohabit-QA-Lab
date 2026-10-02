/**
 * A11Y-023 — current-item markers (aria-current) are valid and unique per set.
 *
 * Every aria-current value must be exactly one valid token, and each nav, ol,
 * or navigation set holds at most one truthy current item. The healthy
 * placeholder must stay silent; the defective furniture plants a breadcrumb
 * marking two links current plus an invalid token, while a correct nav and a
 * false-valued link must stay silent.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  collectA11yAdvancedFindings,
  type A11yAdvancedKind,
} from '../../helpers/a11y-advanced.ts';

const CURRENT_ITEM_KINDS: readonly A11yAdvancedKind[] = ['current-item-inconsistent'];

test(
  'current-item markers are valid and unique per set in both directions',
  { tag: ['@A11Y-023', '@accessibility', '@read-only'] },
  async ({ page }) => {
    await page.goto('/');
    const healthy = (await collectA11yAdvancedFindings(page)).filter((finding) =>
      CURRENT_ITEM_KINDS.includes(finding.kind),
    );
    expect(healthy, `healthy placeholder should be clean, got: ${JSON.stringify(healthy)}`).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const defective = (await collectA11yAdvancedFindings(page)).filter((finding) =>
      CURRENT_ITEM_KINDS.includes(finding.kind),
    );
    const contexts = defective.map((finding) => finding.context).sort();
    expect(contexts, `unexpected findings: ${JSON.stringify(defective)}`).toEqual(
      ['#crumb-broken', '#link-bad-token'],
    );
    for (const silent of ['#crumb-good', '#link-false-current']) {
      expect(
        contexts.includes(silent),
        `${silent} must stay silent; findings: ${JSON.stringify(defective)}`,
      ).toBe(false);
    }
  },
);
