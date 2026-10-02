/**
 * A11Y-019 — form controls in the explicit error state expose their error association.
 *
 * Only `aria-invalid="true"` declares the error state: native constraint
 * invalidity alone is not an accessibility error because the application may
 * not have presented it yet. A control in the error state must reference a
 * resolvable non-empty description, otherwise assistive technology cannot
 * announce the error. The healthy placeholder must stay silent; the defective
 * furniture plants unwired invalid controls while a wired control and a
 * required-but-valid control must stay silent.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  collectA11yAdvancedFindings,
  type A11yAdvancedKind,
} from '../../helpers/a11y-advanced.ts';

const ERROR_ASSOCIATION_KINDS: readonly A11yAdvancedKind[] = [
  'input-without-error-association',
];

test(
  'invalid controls expose their error association and valid controls stay silent',
  { tag: ['@A11Y-019', '@accessibility', '@read-only'] },
  async ({ page }) => {
    await page.goto('/');
    const healthy = (await collectA11yAdvancedFindings(page)).filter((finding) =>
      ERROR_ASSOCIATION_KINDS.includes(finding.kind),
    );
    expect(healthy, `healthy placeholder should be clean, got: ${JSON.stringify(healthy)}`).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const defective = (await collectA11yAdvancedFindings(page)).filter((finding) =>
      ERROR_ASSOCIATION_KINDS.includes(finding.kind),
    );
    const contexts = defective.map((finding) => finding.context);
    for (const expected of ['#error-missing-desc', '#error-dangling-desc', '#error-empty-desc']) {
      expect(
        contexts,
        `collector missed planted defect ${expected}; findings: ${JSON.stringify(defective)}`,
      ).toContain(expected);
    }
    for (const silent of ['#error-wired', '#plain-required']) {
      expect(
        contexts.includes(silent),
        `${silent} must stay silent; findings: ${JSON.stringify(defective)}`,
      ).toBe(false);
    }
  },
);
