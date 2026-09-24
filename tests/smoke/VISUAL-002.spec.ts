/**
 * VISUAL-002 — deterministic visual states of the QA Lab are stable across runs.
 *
 * The placeholder page exposes three deterministic states (default, details-expanded,
 * echo-submitted). Each is captured against a committed, operator-reviewed reference
 * snapshot under the corresponding *-snapshots/ directory.
 *
 * This spec exercises thresholded `expect(page).toHaveScreenshot()` comparisons,
 * not the SHA-256 engine (VISUAL-001). The settle discipline and visual freeze
 * helper are reused from the existing visual-regression helpers.
 */

import { test, expect } from '../../fixtures/test.ts';
import { prepareVisualPage, VISUAL_SNAPSHOT_DEFAULTS, VISUAL_SETTLE_MS } from '../../helpers/visual-regression/stabilize.ts';

const SUBJECT = 'VISUAL-002';
const SNAPSHOT_DIR = `tests/smoke/${SUBJECT}-snapshots`;

test(
  'default placeholder state matches its committed reference snapshot',
  { tag: ['@VISUAL-002', '@smoke', '@read-only', '@visual', '@phase9'] },
  async ({ page }) => {
    await page.goto('/');
    await prepareVisualPage(page);
    await expect(page).toHaveScreenshot(`${SNAPSHOT_DIR}/${SUBJECT}.default.png`, {
      ...VISUAL_SNAPSHOT_DEFAULTS,
    });
  },
);

test(
  'details-expanded state matches its committed reference snapshot',
  { tag: ['@VISUAL-002', '@read-only', '@visual', '@phase9'] },
  async ({ page }) => {
    await page.goto('/');
    await prepareVisualPage(page);
    await page.locator('#toggle').click();
    await page.waitForTimeout(VISUAL_SETTLE_MS);
    await expect(page).toHaveScreenshot(`${SNAPSHOT_DIR}/${SUBJECT}.details-expanded.png`, {
      ...VISUAL_SNAPSHOT_DEFAULTS,
    });
  },
);

test(
  'echo-submitted state matches its committed reference snapshot',
  { tag: ['@VISUAL-002', '@read-only', '@visual', '@phase9'] },
  async ({ page }) => {
    await page.goto('/');
    await prepareVisualPage(page);
    await page.locator('#echo').fill('qa');
    await page.locator('#echo-form button[type="submit"]').click();
    await page.waitForTimeout(VISUAL_SETTLE_MS);
    await expect(page).toHaveScreenshot(`${SNAPSHOT_DIR}/${SUBJECT}.echo-submitted.png`, {
      ...VISUAL_SNAPSHOT_DEFAULTS,
    });
  },
);
