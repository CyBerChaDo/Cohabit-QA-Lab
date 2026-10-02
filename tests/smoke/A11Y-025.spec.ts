/**
 * A11Y-025 — disabled controls do not contradict their disabled state.
 *
 * Disagreement-only: a natively disabled control carrying aria-disabled set
 * to anything other than exactly "true" is a direct contradiction. Lone
 * disabled (native mapping) and lone aria-disabled="true" (ARIA authoring,
 * including the focusable-disabled pattern on enabled controls) are both
 * valid and stay silent. The healthy placeholder must stay silent; the
 * defective furniture plants one contradicted control while agreed,
 * aria-only, and natively-disabled controls must stay silent.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  collectA11yAdvancedFindings,
  type A11yAdvancedKind,
} from '../../helpers/a11y-advanced.ts';

const DISABLED_STATE_KINDS: readonly A11yAdvancedKind[] = ['disabled-state-mismatch'];

test(
  'disabled controls do not contradict their disabled state in both directions',
  { tag: ['@A11Y-025', '@accessibility', '@read-only'] },
  async ({ page }) => {
    await page.goto('/');
    const healthy = (await collectA11yAdvancedFindings(page)).filter((finding) =>
      DISABLED_STATE_KINDS.includes(finding.kind),
    );
    expect(healthy, `healthy placeholder should be clean, got: ${JSON.stringify(healthy)}`).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const defective = (await collectA11yAdvancedFindings(page)).filter((finding) =>
      DISABLED_STATE_KINDS.includes(finding.kind),
    );
    const contexts = defective.map((finding) => finding.context).sort();
    expect(contexts, `unexpected findings: ${JSON.stringify(defective)}`).toEqual(['#disabled-conflict']);
    for (const silent of ['#disabled-agree', '#aria-disabled-only', '#disabled-covered', '#aria-disabled-covered']) {
      expect(
        contexts.includes(silent),
        `${silent} must stay silent; findings: ${JSON.stringify(defective)}`,
      ).toBe(false);
    }
  },
);
