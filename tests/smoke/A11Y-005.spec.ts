/**
 * A11Y-005 — the document language is always declared.
 *
 * A document without a lang attribute forces screen readers to guess the pronunciation language,
 * degrading every bit of text on the page. The Phase 1.5 baseline (A11Y-001) does not detect
 * documents; this is the Phase 12 detector. The healthy placeholder (lang="en") must pass
 * unconditionally; the a11y-advanced-defective furniture deliberately omits the attribute so the
 * detector can never silently certify it forever.
 */

import { test, expect } from '../../fixtures/test.ts';
import { collectA11yAdvancedFindings } from '../../helpers/a11y-advanced.ts';

test(
  'document-language detection is sharp in both directions',
  { tag: ['@A11Y-005', '@accessibility', '@read-only', '@phase12'] },
  async ({ page }) => {
    await page.goto('/');
    let healthy = await collectA11yAdvancedFindings(page);
    healthy = healthy.filter((finding) => finding.kind === 'document-language-missing');
    expect(healthy, `placeholder should declare its language, got: ${JSON.stringify(healthy)}`).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const defective = await collectA11yAdvancedFindings(page);
    expect(defective.map((finding) => finding.kind)).toContain('document-language-missing');
  },
);