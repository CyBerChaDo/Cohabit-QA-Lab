/**
 * HEALTH-002 — a target renders a usable read-only page free of console and network errors.
 *
 * The production-safe counterpart to the INFRA diagnostics pair on the same shared fixture: the
 * page is not a static stub (a main landmark exists and at least one interactive control exists),
 * traffic was actually observed (so the capture is real, not silently empty), and nothing alarming
 * was heard. The fixture is the one the INFRA adversarial tests proved has ears.
 *
 * As with HEALTH-001, the checks live in helpers/health-probe.ts: this spec is the positive
 * control, and INFRA-015 plants a console error and a failed request on a harness page to prove the
 * same code hears them.
 */

import { test, expect } from '../../fixtures/test.ts';
import { findUsablePageViolations } from '../../helpers/health-probe.ts';

test(
  'target renders a usable read-only page free of console and network errors',
  { tag: ['@HEALTH-002', '@smoke', '@read-only', '@health', '@diagnostics'] },
  async ({ page, diagnostics }) => {
    const response = await page.goto('/');

    const violations = await findUsablePageViolations(page, diagnostics, response);

    expect(violations, `read-only health violations for the target page:\n${violations.join('\n')}`).toEqual([]);
  },
);
