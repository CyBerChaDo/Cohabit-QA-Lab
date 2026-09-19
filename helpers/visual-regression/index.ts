/**
 * Visual-regression engine (Phase 3, decision K).
 *
 * Composes capture, hashing and the baseline lifecycle behind one name, so a suite can do:
 *
 *   const store = { directory: BASELINES_DIR };
 *   const image = await capturePageSnapshot(page);
 *   ensure and compare...
 *
 * The engine never navigates on its own and never decides what a drift means — again the
 * measure/decide split, exactly like helpers/health-probe.ts.
 */

export { capturePageSnapshot, VISUAL_SETTLE_TIMEOUT_MS, type CaptureOptions } from './capture.ts';
export {
  baselineSlug,
  compareSnapshot,
  hasBaseline,
  loadBaseline,
  removeBaseline,
  saveBaseline,
  type BaselineStore,
  type Comparison,
  type SaveBaselineInput,
  type VisualBaseline,
} from './baseline.ts';
export { visualHash } from './hash.ts';