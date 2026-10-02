/**
 * A11Y-016 — interactive touch targets do not overlap.
 *
 * Overlapping interactive targets cause accidental taps: a user may intend to
 * activate one control but trigger another beneath it. The healthy placeholder
 * must produce zero overlapping pairs; the defective furniture plants two
 * buttons that overlap, so the detector proves it is sharp in both directions.
 */

import { test, expect } from '../../fixtures/test.ts';
import { findOverlappingTargets } from '../../helpers/a11y-advanced.ts';

test(
  'overlapping interactive targets are detected and zero-area elements are safely ignored',
  { tag: ['@A11Y-016', '@accessibility', '@read-only', '@touch'] },
  async ({ page }) => {
    await page.goto('/');
    const healthyOverlaps = await findOverlappingTargets(page);
    expect(
      healthyOverlaps,
      `healthy placeholder should have no overlapping targets, got: ${JSON.stringify(healthyOverlaps)}`,
    ).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const defectiveOverlaps = await findOverlappingTargets(page);
    const overlapIds = defectiveOverlaps.map((pair) => `${pair.selectorA}+${pair.selectorB}`);
    expect(
      overlapIds,
      `defective page should report the planted overlap, got: ${JSON.stringify(overlapIds)}`,
    ).toContain('#overlap-a+#overlap-b');
  },
);
