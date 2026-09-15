/**
 * INFRA-008 — the shared diagnostics fixture catches a deliberate console error.
 *
 * INFRA-002 proves a healthy page produces no console errors; this is the counterpart that proves
 * the capture layer is not silently deaf — an intentional interaction defect (a button wired to
 * console.error) must be observed through the reusable diagnostics fixture.
 *
 * Both directions together are what make the capture trustworthy: clean stays quiet, and loud is
 * heard.
 */

import { test, expect } from '../../fixtures/test.ts';

test(
  'diagnostics fixture detects a console error caused by a page interaction',
  { tag: ['@INFRA-008', '@error-handling', '@read-only', '@diagnostics', '@phase15'] },
  async ({ page, diagnostics }) => {
    // Healthy phase first: nothing alarming, using the same fixture the rest of the suite now uses.
    await page.goto('/');
    await page.waitForLoadState('load');
    expect(diagnostics.alerts(), 'healthy placeholder produced console or page errors').toEqual([]);
    expect(diagnostics.failedRequests).toEqual([]);

    // Defective phase: the planted defect must be heard.
    await page.goto('/defective.html');
    await page.waitForLoadState('load');
    await page.getByRole('button', { name: 'Cause a console error' }).click();

    await expect.poll(() => diagnostics.alerts().join(' | ')).toContain('deliberate console error for INFRA-008');
  },
);