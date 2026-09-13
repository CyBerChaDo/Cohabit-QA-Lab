/**
 * INFRA-002 — the diagnostic capture layer works, positively and negatively.
 *
 * Failure evidence is built on console and network observation. If that observer silently captured
 * nothing, every future failure would be under-explained and nobody would notice, because absence of
 * evidence looks the same as a clean page.
 *
 * So this test asserts both directions: real traffic IS observed, and no errors are reported. It runs
 * without Cohabit, against the repository's own placeholder page.
 */

import { test, expect } from '../../fixtures/test.ts';

test(
  'console and network diagnostics observe a page load and report no errors',
  { tag: ['@INFRA-002', '@smoke', '@read-only'] },
  async ({ page, baseURL }) => {
    const consoleErrors: string[] = [];
    const failedRequests: string[] = [];
    const observedRequests: string[] = [];

    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    // Uncaught exceptions are not always surfaced as console messages.
    page.on('pageerror', (error) => consoleErrors.push(error.message));
    page.on('requestfailed', (request) => {
      failedRequests.push(`${request.method()} ${request.url()} — ${request.failure()?.errorText ?? 'unknown'}`);
    });
    page.on('request', (request) => observedRequests.push(request.url()));

    const response = await page.goto('/');

    expect(response, 'navigation produced no response; the server may not be reachable').not.toBeNull();
    expect(response?.status()).toBe(200);

    // Positive evidence: the observer actually saw traffic. Without this, the assertions below could
    // pass simply because nothing was ever captured.
    expect(observedRequests.length, 'no requests were observed at all — the capture layer is not working').toBeGreaterThan(0);
    expect(observedRequests.some((url) => baseURL !== undefined && url.startsWith(baseURL))).toBe(true);

    // Negative evidence: a healthy page produces nothing alarming.
    expect(consoleErrors, `unexpected console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    expect(failedRequests, `unexpected failed requests: ${failedRequests.join(' | ')}`).toEqual([]);

    await expect(page).toHaveTitle(/QA Lab placeholder/);
  },
);
