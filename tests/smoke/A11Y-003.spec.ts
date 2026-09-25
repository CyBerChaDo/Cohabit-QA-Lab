/**
 * A11Y-003 — keyboard traversal is order-deterministic and the healthy page is free of focus traps.
 *
 * The DOM tabbable order is the deterministic expectation; a keyboard walk with real Tab presses is
 * asserted against that order. The healthy placeholder must be fully reachable and interactive by
 * keyboard alone (toggle, form submission), and the deliberate a11y-advanced-defective furniture
 * arms a focus trap — proving the collector's focus-trap-detected finding is real by showing the
 * after-trap link is genuinely unreachable while the trap is armed while keyboard-walking stays
 * clean on the healthy page. Keyboard input is dispatched, never wall-clock dependent.
 */

import { test, expect } from '../../fixtures/test.ts';
import { collectA11yAdvancedFindings, getTabbableDescriptors, tabThroughOrder } from '../../helpers/a11y-advanced.ts';

test(
  'keyboard traversal follows the DOM order and keyboard reachability is clean on the healthy page',
  { tag: ['@A11Y-003', '@accessibility', '@read-only', '@phase12'] },
  async ({ page }) => {
    await page.goto('/');
    const expected = (await getTabbableDescriptors(page)).map((descriptor) => descriptor.key);
    expect(expected.length, 'placeholder should expose a non-empty keyboard order').toBeGreaterThan(0);
    const walked = await tabThroughOrder(page, expected.length);
    expect(walked).toEqual(expected);

    // The walk above ends on the LAST tabbable control. Chromium does not wrap Tab from the end
    // of the document back to the first control the way other engines do, so a single Tab after
    // blurring that last control would stay on <body>. Reload into a fresh document so the
    // keyboard-interaction phase starts where Tab has a real next control (the first one).
    await page.goto('/');
    await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (el !== null && el !== document.body) el.blur();
    });
    await page.keyboard.press('Tab');
    await expect(page.locator('#toggle')).toBeFocused();
    await expect(page.locator('#toggle')).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');
    await expect(page.locator('#toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#detail')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('#toggle')).toHaveAttribute('aria-expanded', 'false');

    await page.locator('#echo').focus();
    await page.keyboard.type('keyboard echo');
    await page.keyboard.press('Enter');
    await expect(page.locator('#echo-output')).toHaveText('You typed: keyboard echo');

    await page.goto('/a11y-advanced-defective.html');
    const defective = await collectA11yAdvancedFindings(page);
    expect(defective.map((finding) => finding.kind)).toContain('focus-trap-detected');

    await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (el !== null && el !== document.body) el.blur();
    });
    const reached: string[] = [];
    for (let index = 0; index < 8; index += 1) {
      await page.keyboard.press('Tab');
      reached.push(
        await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (el === null || el === document.body) return 'body';
          return el.id !== '' ? `#${el.id}` : el.tagName.toLowerCase();
        }),
      );
    }
    expect(reached, `focused keys while trapped: ${reached.join(', ')}`).not.toContain('#after-trap');
    expect(reached).toContain('#trap-input');
  },
);