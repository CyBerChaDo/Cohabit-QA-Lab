/**
 * Reusable console / network diagnostics capture.
 *
 * Failure evidence is built on observing what the page actually did. Until now that logic lived
 * inline in INFRA-002; extracting it here means every spec can attach the same capture and the
 * capture layer is exercised rather than assumed. A test that captures nothing looks identical to
 * a clean page, so positive evidence (requests were observed) and negative evidence (no errors
 * occurred) are both checked at the point of use.
 *
 * RETENTION IS ENFORCED HERE, NOT DOCUMENTED SOMEWHERE ELSE
 *
 * A console error message can contain a token echoed by application code, a user identifier or an
 * internal stack trace, and a request URL is network metadata: this project classifies both as
 * evidence that a production environment may not retain. The health suite still has to *detect*
 * them, so capture is never disabled — but the payload is withheld the moment it is captured,
 * according to the artifact policy for this environment (reporting/evidence.ts).
 *
 * Doing it here matters because this fixture is the only channel through which a spec receives
 * captured console/network state, and every spec must import fixtures/test.ts (the catalog verifier
 * enforces that). There is therefore no path round it: a spec cannot opt out of retention rules,
 * and a future contributor cannot accidentally store production payload by using this fixture
 * normally.
 */

import type { Page } from '@playwright/test';
import {
  WITHHELD_CONSOLE_TEXT,
  WITHHELD_REQUEST_DETAIL,
  WITHHELD_REQUEST_URL,
  WITHHELD_STATUS_CODE,
  type EvidenceRetention,
} from '../reporting/evidence.ts';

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
 *
 * `retention` is required on purpose: a call site must state which payload classes this environment
 * may keep, and the fixtures/test.ts wiring derives it from the resolved artifact policy.
 */
export function attachDiagnostics(page: Page, retention: EvidenceRetention): Diagnostics {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedRequests: string[] = [];
  const observedRequests: string[] = [];
  const observedResponses: number[] = [];

  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    consoleErrors.push(retention.consoleText ? message.text() : WITHHELD_CONSOLE_TEXT);
  });
  page.on('pageerror', (error) => pageErrors.push(retention.consoleText ? error.message : WITHHELD_CONSOLE_TEXT));
  page.on('request', (request) => {
    observedRequests.push(retention.requestDetail ? request.url() : WITHHELD_REQUEST_URL);
  });
  page.on('requestfailed', (request) => {
    // The method is not sensitive; the URL and the failure text are.
    failedRequests.push(
      retention.requestDetail
        ? `${request.method()} ${request.url()} — ${request.failure()?.errorText ?? 'unknown'}`
        : `${request.method()} ${WITHHELD_REQUEST_DETAIL}`,
    );
  });
  page.on('response', (response) => {
    observedResponses.push(retention.requestDetail ? response.status() : WITHHELD_STATUS_CODE);
  });

  return {
    consoleErrors,
    pageErrors,
    failedRequests,
    observedRequests,
    observedResponses,
    alerts: () => [...consoleErrors, ...pageErrors],
  };
}
