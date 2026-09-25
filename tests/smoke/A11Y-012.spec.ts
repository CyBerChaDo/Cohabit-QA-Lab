/**
 * A11Y-012 — content hidden from assistive technology never stays keyboard-focusable.
 *
 * An [aria-hidden="true"] container removes its subtree from the accessibility tree, so any
 * descendant that still receives keyboard focus (a button, link or form control) is reachable by
 * keyboard users who are completely unable to perceive it — a real focus-reachability contradiction.
 * The healthy placeholder must stay silent; the a11y-advanced-defective furniture plants an
 * aria-hidden widget that hides a focusable button, and a second aria-hidden widget with no
 * focusable descendant as the positive control that must NOT be reported.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  collectA11yAdvancedFindings,
  findAriaHiddenWithFocusable,
} from '../../helpers/a11y-advanced.ts';

test(
  'aria-hidden containers never hold keyboard-focusable content',
  { tag: ['@A11Y-012', '@accessibility', '@read-only', '@phase12'] },
  async ({ page }) => {
    await page.goto('/');
    expect(
      await findAriaHiddenWithFocusable(page),
      'healthy placeholder should have no aria-hidden widget with focusable content',
    ).toEqual([]);
    const healthy = await collectA11yAdvancedFindings(page);
    expect(
      healthy.filter((finding) => finding.kind === 'aria-hidden-contains-focusable'),
      `placeholder must be clean, got: ${JSON.stringify(healthy)}`,
    ).toEqual([]);
    await expect(page.getByRole('button', { name: 'Toggle details' })).toBeVisible();

    await page.goto('/a11y-advanced-defective.html');
    const detected = await findAriaHiddenWithFocusable(page);
    expect(detected, `detected aria-hidden widgets: ${JSON.stringify(detected)}`).toContain(
      '#hidden-with-focusable',
    );
    expect(detected).not.toContain('#hidden-clean');
    const defective = await collectA11yAdvancedFindings(page);
    const findings = defective.filter((finding) => finding.kind === 'aria-hidden-contains-focusable');
    expect(findings.map((finding) => finding.context)).toContain('#hidden-with-focusable');
    expect(findings.map((finding) => finding.context)).not.toContain('#hidden-clean');
  },
);