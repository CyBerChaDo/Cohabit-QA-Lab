/**
 * HEALTH-001 — a target origin is reachable and renders a non-degenerate document.
 *
 * The read-only health baseline in its production-safe form: reachable, serving HTTP 200 from its
 * own origin, with a non-empty document title and a single level-1 heading. These are the minimum
 * assertions that mean "the thing answered and is not a blank stub". Locally they run against the
 * repository's own placeholder page; once a real Cohabit URL is supplied the same assertions run
 * against it unchanged, and they make no claim about any Cohabit feature.
 *
 * The checks themselves live in helpers/health-probe.ts so they can be exercised in both
 * directions: this spec is the positive control, and INFRA-015 is the negative control which proves
 * the same code reports a degenerate document. A check that has never failed is an assumption, and
 * this is the one check that will run against production.
 */

import { test, expect } from '../../fixtures/test.ts';
import { findDocumentHealthViolations } from '../../helpers/health-probe.ts';

test(
  'target origin is reachable and renders a non-degenerate document',
  { tag: ['@HEALTH-001', '@smoke', '@read-only', '@health'] },
  async ({ page, baseURL }) => {
    const response = await page.goto('/');

    const violations = await findDocumentHealthViolations(page, response, baseURL);

    // Reported as a complete list rather than one assertion at a time, so a broken target says
    // everything that is wrong with it in a single failure.
    expect(violations, `read-only health violations for the target origin:\n${violations.join('\n')}`).toEqual([]);
  },
);
