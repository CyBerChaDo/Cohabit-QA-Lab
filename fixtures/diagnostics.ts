/**
 * Reusable console / network diagnostics capture.
 *
 * Failure evidence is built on observing what the page actually did. Until now that logic lived
 * inline in INFRA-002; extracting it here means every spec can attach the same capture and the
 * capture layer is exercised rather than assumed. A test that captures nothing looks identical to
 * a clean page, so positive evidence (requests were observed) and negative evidence (no errors
 * occurred) are both checked at the point of use.
 */

import type { Page } from '@playwright/test';

export interface Diagnostics {
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
  observedRequests: string[];
  observedResponses: number[];
  /** Console + page errors combined: the "did anything go wrong" signal for the page. */
  alerts(): string[];
}

/**
 * Attaches listeners that accumulate diagnostics for the lifetime of the page. The diagnostic
 * arrays are mutated in-place; callers access them directly or through the `alerts()` helper.
 *
 * Because the fixture body runs before the test body, listeners are in place before any navigation
 * or interaction.
 */
export function attachDiagnostics(page: Page): Diagnostics {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedRequests: string[] = [];
  const observedRequests: string[] = [];
  const observedResponses: number[] = [];

  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('request', (request) => observedRequests.push(request.url()));
  page.on('requestfailed', (request) => {
    failedRequests.push(`${request.method()} ${request.url()} — ${request.failure()?.errorText ?? 'unknown'}`);
  });
  page.on('response', (response) => observedResponses.push(response.status()));

  return {
    consoleErrors,
    pageErrors,
    failedRequests,
    observedRequests,
    observedResponses,
    alerts: () => [...consoleErrors, ...pageErrors],
  };
}