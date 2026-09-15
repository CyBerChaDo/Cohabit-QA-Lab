/**
 * HEALTH-002 — a target renders a usable read-only page free of console and network errors.
 *
 * The production-safe counterpart to the INFRA diagnostics pair on the same shared fixture: the
 * page is not a static stub (a main landmark exists and at least one interactive control exists),
 * traffic was actually observed (so the capture is real, not silently empty), and nothing alarming
 * was heard. The fixture is the one the INFRA adversarial tests proved has ears.
 */

import { test, expect } from '../../fixtures/test.ts';

test(
  'target renders a usable read-only page free of console and network errors',
  { tag: ['@HEALTH-002', '@smoke', '@read-only', '@health', '@diagnostics'] },
  async ({ page, diagnostics }) => {
    const response = await page.goto('/');
    expect(response, 'navigation produced no response; the target may be unreachable').not.toBeNull();
    expect(response?.status()).toBe(200);

    await expect(page.getByRole('main')).toBeVisible();
    expect(await page.getByRole('button').count()).toBeGreaterThan(0);

    expect(
      diagnostics.observedRequests.length,
      'no requests were observed at all — the capture layer is not working',
    ).toBeGreaterThan(0);
    expect(diagnostics.alerts(), `unexpected console errors: ${diagnostics.alerts().join(' | ')}`).toEqual([]);
    expect(diagnostics.failedRequests, `unexpected failed requests: ${diagnostics.failedRequests.join(' | ')}`).toEqual([]);
  },
);