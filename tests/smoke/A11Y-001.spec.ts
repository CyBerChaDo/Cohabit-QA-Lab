/**
 * A11Y-001 — accessibility semantics are measurable, and the detectors are sharp in both directions.
 *
 * The dangerous failure mode for an accessibility suite is the same as for any suite: a check that
 * passes without checking anything. So this test exercises the detectors BOTH ways:
 *
 *   - positive control  — the healthy placeholder page must produce ZERO findings. A detector that
 *     always returns nothing would fail here;
 *   - negative control — the deliberate defective page (test-data/pages/defective.html) must
 *     surface every planted defect: an unlabeled input, an unnamed button, and a heading-order jump.
 *
 * Documented under ADR-0002: a full WCAG scanner (axe-core) is deliberately deferred to Phase 3;
 * this is the dependency-free baseline that exists now.
 */

import { test, expect } from '../../fixtures/test.ts';
import { A11Y_CHECKED_KINDS, collectA11yFindings } from '../../helpers/a11y-detect.ts';

test(
  'accessibility semantics are measurable and the detectors are sharp in both directions',
  { tag: ['@A11Y-001', '@accessibility', '@read-only', '@foundation', '@phase15'] },
  async ({ page }) => {
    await page.goto('/');
    const healthyFindings = await collectA11yFindings(page);
    expect(healthyFindings, `healthy placeholder should be clean, got: ${JSON.stringify(healthyFindings)}`).toEqual([]);

    await page.goto('/defective.html');
    const defectiveFindings = await collectA11yFindings(page);
    const kinds = defectiveFindings.map((finding) => finding.kind);
    for (const kind of A11Y_CHECKED_KINDS) {
      expect(kinds, `collector missed planted defect ${kind}; findings: ${JSON.stringify(defectiveFindings)}`).toContain(
        kind,
      );
    }
  },
);