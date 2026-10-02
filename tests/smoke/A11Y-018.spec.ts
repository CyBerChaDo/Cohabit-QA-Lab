/**
 * A11Y-018 — enabled interactive controls that are physically covered cannot
 * receive pointer input.
 *
 * A visible interactive control that is physically overlapped by another element
 * cannot reliably receive pointer input. The healthy placeholder must produce
 * zero covered-control findings; the defective furniture plants a covered enabled
 * button, while disabled, aria-disabled, and inert controls are covered but must
 * not be reported as defects.
 */

import { test, expect } from '../../fixtures/test.ts';
import { findCoveredControls } from '../../helpers/a11y-advanced.ts';

test(
  'physically covered enabled controls are detected; disabled, aria-disabled, and inert controls are excluded',
  { tag: ['@A11Y-018', '@accessibility', '@read-only', '@touch'] },
  async ({ page }) => {
    await page.goto('/');
    const healthyCovered = await findCoveredControls(page);
    expect(
      healthyCovered,
      `healthy placeholder should have no covered controls, got: ${JSON.stringify(healthyCovered)}`,
    ).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const defectiveCovered = await findCoveredControls(page);
    const coveredSelectors = defectiveCovered.map((entry) => entry.selector);
    expect(
      coveredSelectors,
      `defective page should report the planted covered enabled control, got: ${JSON.stringify(coveredSelectors)}`,
    ).toContain('#covered-button');

    const excludedSelectors = ['#disabled-covered', '#aria-disabled-covered', '#inert-covered'];
    for (const excluded of excludedSelectors) {
      expect(
        coveredSelectors.includes(excluded),
        `${excluded} must not be flagged as covered (it is disabled, aria-disabled, or inert)`,
      ).toBe(false);
    }
  },
);
