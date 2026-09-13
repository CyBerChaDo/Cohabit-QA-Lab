/**
 * INFRA-004 — locators cannot pass by matching everything.
 *
 * The most dangerous failure mode in a UI suite is a test that passes without checking anything: an
 * over-broad locator such as `locator('div')` matches whatever happens to be on the page, so an
 * assertion attached to it is satisfied by accident. That produces green results with no coverage.
 *
 * This test pins the property down in both directions — a specific control that should be absent
 * resolves to nothing, while the page is demonstrably not empty — so an over-broad locator used later
 * in this suite would be caught here rather than quietly inflating confidence.
 */

import { test, expect } from '../../fixtures/test.ts';

test(
  'absent controls resolve to nothing while the page is demonstrably populated',
  { tag: ['@INFRA-004', '@smoke', '@read-only'] },
  async ({ page }) => {
    await page.goto('/');

    // A specific, user-facing control that this page does not have. If a locator this precise matched
    // something, the locator would be unsound.
    await expect(page.getByRole('button', { name: 'Delete account permanently' })).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Account settings' })).toHaveCount(0);

    // The page is not empty, so the checks above cannot pass merely because nothing rendered.
    expect(await page.locator('button').count(), 'expected the placeholder page to contain buttons').toBeGreaterThan(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);

    // Positive control: a control that IS present resolves exactly once. A locator that matched
    // everything would fail here.
    await expect(page.getByRole('button', { name: 'Toggle details' })).toHaveCount(1);
  },
);
