/**
 * A11Y-017 — pointer-events: none does not block interactive controls.
 *
 * An interactive element with pointer-events: none cannot receive pointer input,
 * yet it may still appear tappable to a sighted user. The healthy placeholder
 * must produce no pointer-events:none hazards; the defective furniture plants
 * one such button, so the detector proves it is sharp in both directions.
 *
 * touch-action is deliberately not inspected in this build: computed
 * touch-action:none can be legitimate for intentional gesture behaviour and
 * requires a fixture demonstrating a concrete machine-checkable interaction hazard.
 */

import { test, expect } from '../../fixtures/test.ts';
import { inspectPointerEventsHazards } from '../../helpers/a11y-advanced.ts';

test(
  'pointer-events:none on interactive controls is detected in both directions',
  { tag: ['@A11Y-017', '@accessibility', '@read-only', '@touch'] },
  async ({ page }) => {
    await page.goto('/');
    const healthyHazards = await inspectPointerEventsHazards(page);
    expect(
      healthyHazards,
      `healthy placeholder should have no pointer-events:none hazards, got: ${JSON.stringify(healthyHazards)}`,
    ).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const defectiveHazards = await inspectPointerEventsHazards(page);
    const hazardSelectors = defectiveHazards.map((hazard) => hazard.selector);
    expect(
      hazardSelectors,
      `defective page should report the planted pointer-events:none hazard, got: ${JSON.stringify(hazardSelectors)}`,
    ).toContain('#pointer-events-none-btn');
  },
);
