/**
 * A11Y-007 — status messages live in a live region.
 *
 * A status message that is not inside a live region will never be announced to a screen-reader
 * user. A message-only element that carries the harness data-qa="status-target" marker but neither
 * an ARIA live-role/aria-live itself nor an ancestor live region is reported. The healthy
 * placeholder's role="status" region must stay silent; the a11y-advanced-defective furniture
 * plants a non-announced status marker so the detector cannot silently certify it forever.
 */

import { test, expect } from '../../fixtures/test.ts';
import { collectA11yAdvancedFindings } from '../../helpers/a11y-advanced.ts';

test(
  'declared status messages are always in a live region',
  { tag: ['@A11Y-007', '@accessibility', '@read-only', '@phase12'] },
  async ({ page }) => {
    await page.goto('/');
    let healthy = await collectA11yAdvancedFindings(page);
    healthy = healthy.filter((finding) => finding.kind === 'declared-status-without-live-region');
    expect(healthy, `placeholder status should be live, got: ${JSON.stringify(healthy)}`).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const defective = await collectA11yAdvancedFindings(page);
    const statusFindings = defective.filter(
      (finding) => finding.kind === 'declared-status-without-live-region',
    );
    expect(statusFindings.length).toBe(1);
    const statusFinding = statusFindings[0];
    expect(statusFinding?.context).toContain('#plain-status');
    expect(statusFinding?.context).not.toContain('#good-status');
  },
);