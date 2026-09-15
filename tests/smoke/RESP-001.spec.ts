/**
 * RESP-001 — the responsive matrix actually reaches the page.
 *
 * The placeholder page reports its own viewport (`Viewport: WxH` in a status region). If a project's
 * injected viewport profile ever stopped being applied, the responsive matrix would be validated
 * against nothing while every test still passed. Comparing the matrix-injected viewport
 * (`page.viewportSize()`) with what the page reports pins that link.
 *
 * The assertion is profile-agnostic on purpose: a test written once must hold under every project.
 */

import { test, expect } from '../../fixtures/test.ts';

test(
  'injected viewport profile reaches the page',
  { tag: ['@RESP-001', '@responsive', '@read-only', '@matrix', '@phase15'] },
  async ({ page }) => {
    await page.goto('/');

    const status = page.getByRole('status').filter({ hasText: 'Viewport:' });
    await expect(status).toBeVisible();

    const reported = (await status.textContent()) ?? '';
    const injected = page.viewportSize();
    expect(injected, 'viewportSize() must be defined for a real project context').not.toBeNull();

    expect(reported).toBe(`Viewport: ${injected?.width}x${injected?.height}`);
  },
);