/**
 * Page capture for visual comparison.
 *
 * Capture is deliberately the dull part: navigate, let the render settle, screenshot. The engine's
 * value is the baseline lifecycle around it (helpers/visual-regression/baseline.ts), not the
 * screenshot call itself. The settle exists because a latently-rendering page would otherwise be
 * captured mid-layout on one run and complete on another, producing a drift report against a page
 * that never changed.
 */

import type { Page } from '@playwright/test';

/** How long a late-rendering page may take before it is captured as-is. */
export const VISUAL_SETTLE_TIMEOUT_MS = 150;

export interface CaptureOptions {
  /** Bounded settle after load before the screenshot, so a slow render is not captured mid-layout. */
  settleTimeoutMs?: number;
}

/** Captures the current page as a PNG buffer after a bounded settle. */
export async function capturePageSnapshot(page: Page, options: CaptureOptions = {}): Promise<Buffer> {
  await page.waitForLoadState('load');
  await page.waitForTimeout(options.settleTimeoutMs ?? VISUAL_SETTLE_TIMEOUT_MS);
  return page.screenshot({ type: 'png' });
}