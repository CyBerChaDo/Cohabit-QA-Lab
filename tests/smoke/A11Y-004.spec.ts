/**
 * A11Y-004 — visible focus indicators survive the health gate.
 *
 * Every focusable placeholder control must show a visible focus indicator when it receives
 * keyboard focus. The Phase 12 focus probe drives Chromium's programmatic keyboard-emulating
 * focus (focus({ focusVisible: true })) and checks the computed rendering for an outline or
 * box-shadow, so the honest default (a focus ring always present) is asserted rather than assumed.
 * The a11y-advanced-defective furniture plants a control that suppresses its focus ring — the
 * probe must report it as the one control without a computed indicator.
 */

import { test, expect } from '../../fixtures/test.ts';
import { probeAllFocusIndicators } from '../../helpers/a11y-advanced.ts';

test(
  'every focusable control shows a visible focus indicator on the healthy page',
  { tag: ['@A11Y-004', '@accessibility', '@read-only', '@phase12'] },
  async ({ page }) => {
    await page.goto('/');
    const healthy = await probeAllFocusIndicators(page);
    expect(healthy.length, 'placeholder should expose focusable controls').toBeGreaterThan(0);
    const missing = healthy.filter((focusable) => !focusable.hasComputedIndicator);
    expect(missing, `controls with no visible focus indicator: ${JSON.stringify(missing)}`).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    await page.evaluate(() => {
      document.getElementById('trap')?.removeAttribute('data-trap-active');
    });
    const defective = await probeAllFocusIndicators(page);
    const suppressed = defective.filter((focusable) => !focusable.hasComputedIndicator);
    expect(suppressed.map((focusable) => focusable.key), `${JSON.stringify(suppressed)}`).toContain(
      '#no-focus-ring',
    );
  },
);