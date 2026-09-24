/**
 * RESP-002 — the canonical placeholder state renders consistently across every viewport profile.
 *
 * Named RESP-002.spec.ts so the existing project-routing convention (non-desktop projects
 * run only RESP-*.spec.ts) gives this spec coverage under all seven viewport profiles.
 * Desktop projects run it as part of the full suite.
 *
 * This spec exercises thresholded `expect(page).toHaveScreenshot()` comparisons
 * against a committed, operator-reviewed reference snapshot for the placeholder
 * default state, using the same visual preparation and snapshot defaults as VISUAL-002.
 */

import { test, expect } from '../../fixtures/test.ts';
import { prepareVisualPage, VISUAL_SNAPSHOT_DEFAULTS } from '../../helpers/visual-regression/stabilize.ts';

const SUBJECT = 'RESP-002';
const SNAPSHOT_DIR = `tests/smoke/${SUBJECT}-snapshots`;

test(
  'canonical placeholder state matches its committed reference snapshot at every viewport',
  { tag: ['@RESP-002', '@responsive', '@matrix', '@read-only', '@visual', '@phase9'] },
  async ({ page }) => {
    await page.goto('/');
    await prepareVisualPage(page);
    await expect(page).toHaveScreenshot(`${SNAPSHOT_DIR}/${SUBJECT}.viewport.png`, {
      ...VISUAL_SNAPSHOT_DEFAULTS,
    });
  },
);
