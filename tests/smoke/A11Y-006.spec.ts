/**
 * A11Y-006 — landmarks always label meaningful regions.
 *
 * A screen-reader user navigates by landmark: an empty article, aside, nav or footer is a
 * navigation stop that says nothing. The healthy placeholder declares only landmarks with real
 * content (main) and must stay silent; the a11y-advanced-defective furniture plants an empty
 * footer so the detector cannot silently certify it forever.
 */

import { test, expect } from '../../fixtures/test.ts';
import { collectA11yAdvancedFindings } from '../../helpers/a11y-advanced.ts';

test(
  'empty-landmark detection is sharp in both directions',
  { tag: ['@A11Y-006', '@accessibility', '@read-only', '@phase12'] },
  async ({ page }) => {
    await page.goto('/');
    let healthy = await collectA11yAdvancedFindings(page);
    healthy = healthy.filter((finding) => finding.kind === 'landmark-empty');
    expect(healthy, `placeholder should have no empty landmarks, got: ${JSON.stringify(healthy)}`).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const defective = await collectA11yAdvancedFindings(page);
    expect(defective.map((finding) => finding.kind)).toContain('landmark-empty');
  },
);