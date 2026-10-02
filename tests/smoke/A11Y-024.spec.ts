/**
 * A11Y-024 — required controls do not contradict their required state.
 *
 * Disagreement-only: a natively required control carrying aria-required set
 * to anything other than exactly "true" is a direct contradiction. Lone
 * required (native mapping) and lone aria-required="true" (ARIA authoring)
 * are both valid and stay silent. The healthy placeholder must stay silent;
 * the defective furniture plants one contradicted control while agreed,
 * aria-only, and native-only controls must stay silent.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  collectA11yAdvancedFindings,
  type A11yAdvancedKind,
} from '../../helpers/a11y-advanced.ts';

const REQUIRED_STATE_KINDS: readonly A11yAdvancedKind[] = ['required-state-mismatch'];

test(
  'required controls do not contradict their required state in both directions',
  { tag: ['@A11Y-024', '@accessibility', '@read-only'] },
  async ({ page }) => {
    await page.goto('/');
    const healthy = (await collectA11yAdvancedFindings(page)).filter((finding) =>
      REQUIRED_STATE_KINDS.includes(finding.kind),
    );
    expect(healthy, `healthy placeholder should be clean, got: ${JSON.stringify(healthy)}`).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const defective = (await collectA11yAdvancedFindings(page)).filter((finding) =>
      REQUIRED_STATE_KINDS.includes(finding.kind),
    );
    const contexts = defective.map((finding) => finding.context).sort();
    expect(contexts, `unexpected findings: ${JSON.stringify(defective)}`).toEqual(['#required-conflict']);
    for (const silent of ['#required-agree', '#aria-required-only', '#plain-required']) {
      expect(
        contexts.includes(silent),
        `${silent} must stay silent; findings: ${JSON.stringify(defective)}`,
      ).toBe(false);
    }
  },
);
