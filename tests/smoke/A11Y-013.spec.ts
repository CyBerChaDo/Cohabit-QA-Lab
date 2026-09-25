/**
 * A11Y-013 — the aria-expanded contract is consistent with its aria-controls target.
 *
 * aria-expanded promises the state of the element named by aria-controls: `true` means the target
 * is visible/expanded, `false` that it is hidden/collapsed. The check fails closed — a missing,
 * empty or unresolvable aria-controls is itself a finding, because then the expanded promise can
 * never be verified — and a resolved target whose visibility disagrees with aria-expanded is one
 * too. The healthy placeholder (collapsed toggle over a hidden panel) must stay silent; the
 * a11y-advanced-defective furniture plants a missing control target, a control with no
 * aria-controls at all, and an expanded control whose target is hidden, plus one consistent
 * pair as the positive control.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  collectA11yAdvancedFindings,
  checkExpandedStateConsistency,
} from '../../helpers/a11y-advanced.ts';

test(
  'aria-expanded always agrees with the aria-controls target',
  { tag: ['@A11Y-013', '@accessibility', '@read-only', '@phase12'] },
  async ({ page }) => {
    await page.goto('/');
    expect(
      await checkExpandedStateConsistency(page),
      'healthy placeholder expanded states should be consistent',
    ).toEqual([]);
    const healthy = await collectA11yAdvancedFindings(page);
    expect(
      healthy.filter((finding) => finding.kind === 'expanded-state-inconsistent'),
      `placeholder must be clean, got: ${JSON.stringify(healthy)}`,
    ).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const inconsistent = await checkExpandedStateConsistency(page);
    expect(inconsistent).toEqual(
      expect.arrayContaining(['#expand-missing-target', '#expand-no-controls', '#expand-hidden-target']),
    );
    expect(inconsistent).not.toContain('#expand-consistent');

    const defective = await collectA11yAdvancedFindings(page);
    const findings = defective.filter((finding) => finding.kind === 'expanded-state-inconsistent');
    expect(findings.map((finding) => finding.context)).toEqual(
      expect.arrayContaining(['#expand-missing-target', '#expand-no-controls', '#expand-hidden-target']),
    );
    expect(findings.map((finding) => finding.context)).not.toContain('#expand-consistent');
  },
);