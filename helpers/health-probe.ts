/**
 * Read-only health detection.
 *
 * HEALTH-001 and HEALTH-002 are the only checks this project will ever run against a real Cohabit
 * environment, so "the health suite is green" is a claim about *these checks* being sharp, not about
 * the target. A detector that can only pass is worse than no detector: it manufactures confidence.
 *
 * So the checks live here as FINDINGS rather than verdicts — this module measures, the tests decide
 * what a measurement means. That is what lets the same code be exercised in both directions:
 * clean against the healthy placeholder (the positive control that HEALTH-001/002 themselves
 * provide) and reporting every planted defect against deliberately degenerate harness pages
 * (negative control, INFRA-015). It mirrors helpers/a11y-detect.ts for exactly that reason.
 *
 * Nothing here reads page content: only response metadata, the document title, heading structure,
 * landmark presence, control counts and diagnostics the caller already attached. That is what keeps
 * these checks safe to run in production under the restricted artifact policy.
 *
 * Both probes bound their structural wait, so a legitimately late-rendering application is not
 * reported as degenerate; when nothing appears within the budget the finding is reported honestly.
 */

import type { Locator, Page, Response } from '@playwright/test';
import type { Diagnostics } from '../fixtures/diagnostics.ts';

/** How long a structural element may take to appear before its absence is a finding. */
export const STRUCTURE_SETTLE_TIMEOUT_MS = 5_000;

/** Bounded wait for an element, so a slow render is not mistaken for a degenerate document. */
async function settle(locator: Locator, state: 'attached' | 'visible', timeoutMs: number): Promise<void> {
  try {
    await locator.first().waitFor({ state, timeout: timeoutMs });
  } catch {
    // Absent within the budget — the checks below report that as a finding, not silently.
  }
}

/**
 * True when both URLs resolve to the same origin: the scheme, host and port triple, never a string
 * prefix. "http://127.0.0.1:41730/…" begins with "http://127.0.0.1:4173" but is a different port,
 * and a host like "127.0.0.1:4173.evil.test" begins with the allowed host but is not it — both
 * would pass a `startsWith` check and silently leave the target origin while staying green.
 */
export function isSameOrigin(expected: string, actual: string): boolean {
  return new URL(expected).origin === new URL(actual).origin;
}

/**
 * The HEALTH-001 checks: the target answered, from its own origin, with a document that is not a
 * blank stub (a non-empty title and exactly one level-1 heading).
 */
export async function findDocumentHealthViolations(
  page: Page,
  response: Response | null,
  expectedOrigin: string | undefined,
  /** How long a late-rendering document may take to produce its heading. */
  timeoutMs: number = STRUCTURE_SETTLE_TIMEOUT_MS,
): Promise<string[]> {
  const violations: string[] = [];

  if (response === null) {
    return ['navigation produced no response; the target may be unreachable'];
  }
  if (response.status() !== 200) {
    violations.push(`expected HTTP 200 from the target origin, got ${response.status()}`);
  }
  if (expectedOrigin !== undefined && !isSameOrigin(expectedOrigin, response.url())) {
    violations.push(`the response came from ${response.url()}, outside the target origin ${expectedOrigin}`);
  }

  const titleElement = page.locator('title').filter({ hasText: /\S/ });
  await settle(titleElement, 'attached', timeoutMs);
  const title = await page.title();
  if (title.trim() === '') {
    violations.push('the document title is empty; the target may be a blank stub');
  }

  const headings = page.getByRole('heading', { level: 1 });
  await settle(headings, 'attached', timeoutMs);
  const headingCount = await headings.count();
  if (headingCount !== 1) {
    violations.push(`expected exactly one level-1 heading, found ${headingCount}; the document may be degenerate`);
  }

  return violations;
}

/**
 * The HEALTH-002 checks: the page is usable rather than a static stub (a visible main landmark and
 * at least one interactive control), traffic was actually observed (so the capture layer is real and
 * not silently empty), and nothing alarming was heard on the console or the network.
 */
export async function findUsablePageViolations(
  page: Page,
  diagnostics: Diagnostics,
  response: Response | null,
  /** How long a late-rendering document may take to produce its main landmark. */
  timeoutMs: number = STRUCTURE_SETTLE_TIMEOUT_MS,
): Promise<string[]> {
  const violations: string[] = [];

  if (response === null) {
    return ['navigation produced no response; the target may be unreachable'];
  }
  if (response.status() !== 200) {
    violations.push(`expected HTTP 200 from the target origin, got ${response.status()}`);
  }

  const main = page.getByRole('main');
  await settle(main, 'visible', timeoutMs);
  if (!(await main.first().isVisible())) {
    violations.push('no visible main landmark; the page may be a static stub');
  }

  const controls = page.getByRole('button');
  await settle(controls, 'attached', timeoutMs);
  const buttonCount = await controls.count();
  if (buttonCount === 0) {
    violations.push('no interactive button control; the page may be a static stub');
  }

  if (diagnostics.observedRequests.length === 0) {
    violations.push('no requests were observed at all — the capture layer is not working');
  }
  const alerts = diagnostics.alerts();
  if (alerts.length > 0) {
    violations.push(`unexpected console errors: ${alerts.join(' | ')}`);
  }
  if (diagnostics.failedRequests.length > 0) {
    violations.push(`unexpected failed requests: ${diagnostics.failedRequests.join(' | ')}`);
  }

  return violations;
}
