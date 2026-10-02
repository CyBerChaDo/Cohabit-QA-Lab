/**
 * A11Y-022 — invalid controls using aria-errormessage expose a resolvable error element.
 *
 * Only controls carrying an `aria-errormessage` attribute are inspected here;
 * controls without it are A11Y-019 territory and are skipped, so the two kinds
 * never double-report. Every referenced ID must resolve to an element with
 * non-empty text. The healthy placeholder must stay silent; the defective
 * furniture plants dangling and empty error-message references while wired
 * and absent-attribute controls must stay silent.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  collectA11yAdvancedFindings,
  type A11yAdvancedKind,
} from '../../helpers/a11y-advanced.ts';

const ERROR_MESSAGE_KINDS: readonly A11yAdvancedKind[] = ['input-without-error-message'];

test(
  'invalid controls expose a resolvable aria-errormessage element',
  { tag: ['@A11Y-022', '@accessibility', '@read-only'] },
  async ({ page }) => {
    await page.goto('/');
    const healthy = (await collectA11yAdvancedFindings(page)).filter((finding) =>
      ERROR_MESSAGE_KINDS.includes(finding.kind),
    );
    expect(healthy, `healthy placeholder should be clean, got: ${JSON.stringify(healthy)}`).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const defective = (await collectA11yAdvancedFindings(page)).filter((finding) =>
      ERROR_MESSAGE_KINDS.includes(finding.kind),
    );
    const contexts = defective.map((finding) => finding.context).sort();
    expect(contexts, `unexpected findings: ${JSON.stringify(defective)}`).toEqual(
      ['#errmsg-dangling', '#errmsg-empty'],
    );
    for (const silent of ['#errmsg-wired', '#errmsg-absent']) {
      expect(
        contexts.includes(silent),
        `${silent} must stay silent; findings: ${JSON.stringify(defective)}`,
      ).toBe(false);
    }
  },
);
