/**
 * A11Y-020 — frames carry accessible names.
 *
 * Every iframe must declare its purpose through a non-empty title, a
 * non-empty aria-label, or aria-labelledby references that all resolve and
 * collectively provide non-empty text. The healthy placeholder must stay
 * silent; the defective furniture plants one untitled iframe while a titled
 * iframe must stay silent.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  collectA11yAdvancedFindings,
  type A11yAdvancedKind,
} from '../../helpers/a11y-advanced.ts';

const FRAME_NAMING_KINDS: readonly A11yAdvancedKind[] = ['frame-without-accessible-name'];

test(
  'frames carry accessible names in both directions',
  { tag: ['@A11Y-020', '@accessibility', '@read-only'] },
  async ({ page }) => {
    await page.goto('/');
    const healthy = (await collectA11yAdvancedFindings(page)).filter((finding) =>
      FRAME_NAMING_KINDS.includes(finding.kind),
    );
    expect(healthy, `healthy placeholder should be clean, got: ${JSON.stringify(healthy)}`).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const defective = (await collectA11yAdvancedFindings(page)).filter((finding) =>
      FRAME_NAMING_KINDS.includes(finding.kind),
    );
    const contexts = defective.map((finding) => finding.context);
    expect(
      contexts,
      `collector missed planted defect #untitled-frame; findings: ${JSON.stringify(defective)}`,
    ).toContain('#untitled-frame');
    expect(
      contexts.includes('#titled-frame'),
      `#titled-frame must stay silent; findings: ${JSON.stringify(defective)}`,
    ).toBe(false);
  },
);
