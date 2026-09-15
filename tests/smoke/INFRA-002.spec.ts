/**
 * INFRA-002 — the diagnostic capture layer works, positively and negatively.
 *
 * Failure evidence is built on console and network observation. If that observer silently captured
 * nothing, every future failure would be under-explained and nobody would notice, because absence of
 * evidence looks the same as a clean page.
 *
 * So this test asserts both directions: real traffic IS observed, and no errors are reported. The
 * capture layer itself is now the shared `diagnostics` fixture (fixtures/diagnostics.ts), consumed
 * through the guarded test object, so this test exercises the fixture rather than a private copy of
 * the logic — and INFRA-008 proves that same fixture hears a deliberate defect.
 */

import { test, expect } from '../../fixtures/test.ts';

test(
  'console and network diagnostics observe a page load and report no errors',
  { tag: ['@INFRA-002', '@smoke', '@read-only', '@diagnostics'] },
  async ({ page, baseURL, diagnostics }) => {
    const response = await page.goto('/');

    expect(response, 'navigation produced no response; the server may not be reachable').not.toBeNull();
    expect(response?.status()).toBe(200);

    // Positive evidence: the observer actually saw traffic. Without this, the assertions below could
    // pass simply because nothing was ever captured.
    expect(diagnostics.observedRequests.length, 'no requests were observed at all — the capture layer is not working').toBeGreaterThan(0);
    expect(diagnostics.observedRequests.some((url) => baseURL !== undefined && url.startsWith(baseURL))).toBe(true);

    // Negative evidence: a healthy page produces nothing alarming.
    expect(diagnostics.alerts(), `unexpected console errors: ${diagnostics.alerts().join(' | ')}`).toEqual([]);
    expect(diagnostics.failedRequests, `unexpected failed requests: ${diagnostics.failedRequests.join(' | ')}`).toEqual([]);

    await expect(page).toHaveTitle(/QA Lab placeholder/);
  },
);