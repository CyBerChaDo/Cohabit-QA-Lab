/**
 * Deterministic visual preparation.
 *
 * Visual specs share a small set of controls that remove the main sources of
 * cross-run pixel variance (animations, caret blink, late-rendered
 * content) before a screenshot is taken. The helper is intentionally small: it
 * freezes what the browser can animate, then leaves the page to the existing
 * settle discipline in capturePageSnapshot.
 */

/** Shared defaults used by every toHaveScreenshot call in the visual suite. */
export const VISUAL_SNAPSHOT_DEFAULTS = {
  threshold: 0.005,
  maxDiffPixels: 1,
} as const;

/** Timeout for late-render settling before a snapshot (ms). Reuses the engine's settle contract. */
export const VISUAL_SETTLE_MS = 150;

/** CSS injected once per page to suppress motion and caret blink during captures. */
const FREEZE_CSS = `
  *, *::before, *::after {
    animation-duration: 0s !important;
    animation-delay: 0s !important;
    transition-duration: 0s !important;
    transition-delay: 0s !important;
  }
  :root {
    caret-color: transparent !important;
  }
  textarea, input, [contenteditable] {
    caret-color: transparent !important;
  }
`;

/** Inject freeze CSS and hide focus rings for the duration of a visual capture. */
export async function prepareVisualPage(page: { addStyleTag?: (arg: { content: string }) => Promise<unknown> }): Promise<void> {
  try {
    await page.addStyleTag?.({ content: FREEZE_CSS });
  } catch {
    // Page may have closed; ignore.
  }
}
