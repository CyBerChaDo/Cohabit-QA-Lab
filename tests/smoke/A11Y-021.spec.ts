/**
 * A11Y-021 — selection-state consistency for tabs and checkboxes/switches.
 *
 * A selected tab must control a resolving, visible tabpanel and each tablist
 * must select exactly one tab; aria-checked must use role-permitted tokens
 * (mixed is valid for checkbox, invalid for switch) and agree with native
 * checked state. The healthy placeholder must stay silent; the defective
 * furniture plants inconsistent states while correct controls stay silent.
 */

import { test, expect } from '../../fixtures/test.ts';
import { checkSelectionStateConsistency } from '../../helpers/a11y-advanced.ts';

test(
  'selection states are consistent and correct controls stay silent',
  { tag: ['@A11Y-021', '@accessibility', '@read-only'] },
  async ({ page }) => {
    await page.goto('/');
    const healthy = await checkSelectionStateConsistency(page);
    expect(healthy, `healthy placeholder should be clean, got: ${JSON.stringify(healthy)}`).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const defective = await checkSelectionStateConsistency(page);
    expect([...defective].sort(), `unexpected findings: ${JSON.stringify(defective)}`).toEqual(
      ['#alerts-switch', '#notify-box', '#settings-tablist', '#tab-dangling', '#tab-hidden-panel'].sort(),
    );
    for (const silent of ['#tab-profile', '#terms-box', '#sound-switch']) {
      expect(
        defective.includes(silent),
        `${silent} must stay silent; findings: ${JSON.stringify(defective)}`,
      ).toBe(false);
    }
  },
);
