/**
 * Advanced accessibility-semantics detection (Phase 12).
 *
 * A11Y-001 (helpers/a11y-detect.ts) proved a dependency-free baseline sharp in both directions for
 * three kinds. This module keeps that byte-identical and expands the baseline with nineteen
 * deterministic kinds that Playwright and the DOM can express without any dependency:
 *
 *   widget-without-accessible-name          — interactive widgets and links with no accessible name
 *   label-without-control                   — a label[for] that references a control that does not exist
 *   document-language-missing               — <html> has no usable lang attribute
 *   landmark-empty                          — header/footer/nav/main/aside landmarks with no content
 *   heading-structure-violation             — zero or more-than-one h1, or a level jump
 *   focus-trap-detected                     — programmatic focus is redirected away from an element
 *   declared-status-without-live-region     — a status-targeted element with no role/aria-live region
 *   text-contrast-below-threshold           — computed WCAG contrast ratio below the size-weighted bar
 *   duplicate-id                            — more than one element sharing the same id attribute
 *   aria-hidden-contains-focusable          — [aria-hidden="true"] with a focusable descendant
 *   expanded-state-inconsistent             — aria-expanded disagrees with the aria-controls target
 *   dialog-semantics-incomplete             — a [role="dialog"] with no accessible name or no modality
 *   input-without-error-association         — aria-invalid="true" without a resolvable non-empty description
 *   frame-without-accessible-name           — an iframe with no title, aria-label, or resolving aria-labelledby
 *   input-without-error-message             — aria-invalid="true" with an unresolvable or empty aria-errormessage
 *   current-item-inconsistent               — invalid aria-current token or more than one current item per set
 *   required-state-mismatch                 — native required contradicted by aria-required other than "true"
 *   disabled-state-mismatch                 — native disabled contradicted by aria-disabled other than "true"
 *   autocomplete-token-invalid              — present autocomplete value outside the WHATWG token grammar
 *
 * The thirteenth kind, `dialog-focus-contract-inconsistent` (A11Y-015), is deliberately NOT in that
 * list and NOT gathered by collectA11yAdvancedFindings: a focus contract is a behaviour over real
 * key presses, not a property a single DOM snapshot can express. It is exposed as its own
 * keyboard-driven API, `checkDialogFocusContract`, alongside the other keyboard-driven helpers in
 * this module (`tabThroughOrder`, `probeAllFocusIndicators`) which are likewise not collector
 * kinds. Keeping the semantic dialog check (A11Y-014) and the behavioural one (A11Y-015) on
 * separate mechanisms is what stops one of them from covering for the other.
 *
 * The same honesty rule as the baseline applies: the collector reports FINDINGS, not verdicts, and
 * it is exercised in both directions — the healthy placeholder must yield zero findings, and the
 * Phase 12 accessibility fixtures collectively surface every implemented kind
 * (duplicate-id defects are on test-data/pages/a11y-duplicate-ids.html;
 * incomplete-modal-dialog semantics are on test-data/pages/a11y-dialog.html).
 * A check that always returns nothing would otherwise certify broken pages forever.
 *
 * Contrast arithmetic is pure and exposed (computeContrastRatio & friends) so tests can pin the
 * math without needing a page; the DOM layer gathers colour samples inside the page and the ratios
 * are then computed here in Node. axe-core remains deferred under ADR-0002/ADR-0007; that decision
 * also stands for A11Y-010 in the catalog.
 */

import type { Page } from '@playwright/test';
import { VIEWPORT_PROFILES, type ViewportProfile } from '../configuration/projects.ts';

export type A11yAdvancedKind =
  | 'widget-without-accessible-name'
  | 'label-without-control'
  | 'document-language-missing'
  | 'landmark-empty'
  | 'heading-structure-violation'
  | 'focus-trap-detected'
  | 'declared-status-without-live-region'
  | 'text-contrast-below-threshold'
  | 'duplicate-id'
  | 'aria-hidden-contains-focusable'
  | 'expanded-state-inconsistent'
  | 'dialog-semantics-incomplete'
  | 'input-without-error-association'
  | 'frame-without-accessible-name'
  | 'input-without-error-message'
  | 'current-item-inconsistent'
  | 'required-state-mismatch'
  | 'disabled-state-mismatch'
  | 'autocomplete-token-invalid';

export interface A11yAdvancedFinding {
  kind: A11yAdvancedKind;
  /** Short human-readable context, e.g. which element or which landmark. */
  context: string;
}

/** The complete set of checks this collector performs, so tests can iterate rather than list kinds. */
export const A11Y_ADVANCED_CHECKED_KINDS: readonly A11yAdvancedKind[] = [
   'widget-without-accessible-name',
   'label-without-control',
   'document-language-missing',
   'landmark-empty',
   'heading-structure-violation',
   'focus-trap-detected',
   'declared-status-without-live-region',
   'text-contrast-below-threshold',
   'duplicate-id',
   'aria-hidden-contains-focusable',
   'expanded-state-inconsistent',
   'dialog-semantics-incomplete',
   'input-without-error-association',
   'frame-without-accessible-name',
   'input-without-error-message',
   'current-item-inconsistent',
   'required-state-mismatch',
   'disabled-state-mismatch',
   'autocomplete-token-invalid',
 ];

/** WCAG 1.4.3 normal-text contrast target. */
export const CONTRAST_NORMAL_THRESHOLD = 4.5;
/** WCAG 1.4.3 large-text contrast target (>=24px, or >=18.66px bold). */
export const CONTRAST_LARGE_THRESHOLD = 3;
export const LARGE_TEXT_PX = 24;
export const LARGE_TEXT_BOLD_PX = 18.66;
/** Responsive touch-target floors measured by RESP-003 (source: Apple/Android guidance, 44px). */
export const MIN_TOUCH_TARGET_MOBILE = 44;
export const MIN_TOUCH_TARGET_DESKTOP = 24;

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

const NAMED_COLORS: Readonly<Record<string, RgbColor>> = {
  black: { r: 0, g: 0, b: 0 },
  white: { r: 255, g: 255, b: 255 },
};

/**
 * Parses the colour strings getComputedStyle produces (hex or rgb/rgba) into an RGB triple.
 * Returns null for anything unparseable — callers skip unparseable colours rather than fail.
 */
export function parseCssColor(value: string): RgbColor | null {
  const v = (value ?? '').trim().toLowerCase();
  if (v === '') return null;

  const named = NAMED_COLORS[v];
  if (named !== undefined) return named;

  const hex3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  if (hex3 !== null) {
    const [, r, g, b] = hex3;
    return { r: Number.parseInt(`${r}${r}`, 16), g: Number.parseInt(`${g}${g}`, 16), b: Number.parseInt(`${b}${b}`, 16) };
  }

  const hex6 = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(v);
  if (hex6 !== null) {
    const [, r, g, b] = hex6;
    return { r: Number.parseInt(r ?? '00', 16), g: Number.parseInt(g ?? '00', 16), b: Number.parseInt(b ?? '00', 16) };
  }

  const parts = /^rgba?\(\s*([\d.]+)%?\s*,\s*([\d.]+)%?\s*,\s*([\d.]+)%?\s*(?:,\s*[\d.]+%?\s*)?\)$/.exec(v);
  if (parts !== null) {
    const [, r, g, b] = parts;
    const channel = (raw: string | undefined): number => {
      const n = Number.parseFloat(raw ?? '0');
      if (Number.isNaN(n)) return 0;
      return raw?.includes('%') === true ? Math.round((n / 100) * 255) : Math.round(n);
    };
    return { r: channel(r), g: channel(g), b: channel(b) };
  }

  return null;
}

/** WCAG 2.x relative luminance of a linearised sRGB channel. */
export function relativeLuminance(color: RgbColor): number {
  const channel = (n: number): number => {
    const c = n / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

/** WCAG contrast ratio between two colours: (L1 + 0.05) / (L2 + 0.05). */
export function computeContrastRatio(foreground: RgbColor, background: RgbColor): number {
  const fg = relativeLuminance(foreground);
  const bg = relativeLuminance(background);
  const [hi, lo] = fg >= bg ? [fg, bg] : [bg, fg];
  return (hi + 0.05) / (lo + 0.05);
}

/** WCAG 1.4.3 "large text": >=24px, or >=18.66px bold. */
export function isLargeText(fontSizePx: number, isBold: boolean): boolean {
  return fontSizePx >= LARGE_TEXT_PX || (fontSizePx >= LARGE_TEXT_BOLD_PX && isBold);
}

/** The contrast ratio a sample must at least meet, weighted by its size and weight. */
export function contrastThresholdFor(fontSizePx: number, isBold: boolean): number {
  return isLargeText(fontSizePx, isBold) ? CONTRAST_LARGE_THRESHOLD : CONTRAST_NORMAL_THRESHOLD;
}

/** A text sample the DOM layer gathers; ratios are computed by the pure Node-side function. */
export interface TextContrastSample {
  /** Length of the sampled run, so callers can weigh findings if they want. */
  textLength: number;
  fontSizePx: number;
  isBold: boolean;
  /** Computed foreground colour string, e.g. "rgb(0, 0, 0)". */
  color: string;
  /** Computed background colour string (resolved through ancestors). */
  backgroundColor: string;
}

/**
 * Computes the contrast findings for gathered samples. Unparseable colour strings are skipped —
 * an unreadable colour is a signal for the sampling layer, never a planted failure.
 */
export function computeTextContrastFindings(samples: readonly TextContrastSample[]): A11yAdvancedFinding[] {
  const findings: A11yAdvancedFinding[] = [];
  for (const sample of samples) {
    const foreground = parseCssColor(sample.color);
    const background = parseCssColor(sample.backgroundColor);
    if (foreground === null || background === null) continue;
    const ratio = computeContrastRatio(foreground, background);
    const threshold = contrastThresholdFor(sample.fontSizePx, sample.isBold);
    if (ratio < threshold) {
      findings.push({
        kind: 'text-contrast-below-threshold',
        context: `text (${ratio.toFixed(2)}:1, needs ${threshold.toFixed(1)}:1) at ${sample.fontSizePx}px`,
      });
    }
  }
  return findings;
}

export interface FocusDescriptor {
  /** Stable-ish identity used to compare DOM order with the walked order: "#id" else "tag:[text]". */
  key: string;
  tag: string;
}

/**
 * Enumerates the tabbable controls in DOM order. This is the deterministic expectation the
 * keyboard walk (tabThroughOrder) is asserted against, profile-agnostically.
 */
export function getTabbableDescriptors(page: Page): Promise<FocusDescriptor[]> {
  return page.evaluate<FocusDescriptor[], string>(
    (tabbableSelector: string) => {
      const isFocusable = (el: Element): boolean => {
        if (el.hasAttribute('disabled')) return false;
        if ((el as HTMLElement).tabIndex < 0) return false;
        const style = getComputedStyle(el as HTMLElement);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        const rect = (el as HTMLElement).getBoundingClientRect();
        return rect.width > 0 || rect.height > 0;
      };
      const keyFor = (el: Element): string => {
        const id = (el as HTMLElement).id;
        if (id !== '') return `#${id}`;
        return `${el.tagName.toLowerCase()}:[${(el.textContent ?? '').trim().slice(0, 24)}]`;
      };
      return Array.from(document.querySelectorAll(tabbableSelector))
        .filter(isFocusable)
        .map((el) => ({ key: keyFor(el), tag: el.tagName.toLowerCase() }));
    },
    TABBABLE_SELECTOR,
  );
}

/**
 * Walks the keyboard (Tab) exactly `count` presses from the document body and returns the focused
 * key after each press, using the same key scheme as getTabbableDescriptors.
 */
export async function tabThroughOrder(page: Page, count: number): Promise<string[]> {
  const keys: string[] = [];
  await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (el !== null && el !== document.body) el.blur();
  });
  for (let index = 0; index < count; index += 1) {
    await page.keyboard.press('Tab');
    keys.push(
      await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (el === null || el === document.body) return 'body';
        if (el.id !== '') return `#${el.id}`;
        return `${el.tagName.toLowerCase()}:[${(el.textContent ?? '').trim().slice(0, 24)}]`;
      }),
    );
  }
  return keys;
}

export interface FocusIndicator {
  key: string;
  matchesFocusVisible: boolean;
  hasComputedIndicator: boolean;
}

/**
 * Probes a single control for a visible focus indicator. The control is focused with
 * `focusVisible: true` (falling back to plain focus when unsupported) so the result is
 * independent of the input modality of the rest of the test.
 */
export function probeFocusIndicator(page: Page, selector: string): Promise<FocusIndicator> {
  return page.evaluate<FocusIndicator, string>(
    (targetSelector: string) => {
      const el = document.querySelector<HTMLElement>(targetSelector);
      if (el === null) throw new Error(`probeFocusIndicator: no element for ${targetSelector}`);
      try {
        el.focus({ focusVisible: true });
      } catch (error) {
        el.focus();
      }
      const style = getComputedStyle(el);
      const outline = style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0;
      const boxShadow = style.boxShadow !== '' && style.boxShadow !== 'none';
      return {
        key: targetSelector,
        matchesFocusVisible: el.matches(':focus-visible'),
        hasComputedIndicator: outline || boxShadow,
      };
    },
    selector,
  );
}

/** Probes every tabbable control on the current page for a visible focus indicator. */
export function probeAllFocusIndicators(page: Page): Promise<FocusIndicator[]> {
  return page.evaluate<FocusIndicator[], string>(
    (tabbableSelector: string) => {
      const isFocusable = (el: Element): boolean => {
        if (el.hasAttribute('disabled')) return false;
        if ((el as HTMLElement).tabIndex < 0) return false;
        const style = getComputedStyle(el as HTMLElement);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        const rect = (el as HTMLElement).getBoundingClientRect();
        return rect.width > 0 || rect.height > 0;
      };
      const keyFor = (el: Element): string => {
        const id = (el as HTMLElement).id;
        if (id !== '') return `#${id}`;
        return `${el.tagName.toLowerCase()}:[${(el.textContent ?? '').trim().slice(0, 24)}]`;
      };
      const results: FocusIndicator[] = [];
      const controls = Array.from(
        document.querySelectorAll(tabbableSelector),
      ).filter(isFocusable);
      for (const el of controls) {
        const h = el as HTMLElement;
        try {
          h.focus({ focusVisible: true });
        } catch (error) {
          h.focus();
        }
        const style = getComputedStyle(h);
        const outline = style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0;
        const boxShadow = style.boxShadow !== '' && style.boxShadow !== 'none';
        results.push({
          key: keyFor(el),
          matchesFocusVisible: h.matches(':focus-visible'),
          hasComputedIndicator: outline || boxShadow,
        });
      }
      return results;
    },
    TABBABLE_SELECTOR,
  );
}

export interface HorizontalOverflow {
  viewportWidth: number;
  scrollWidth: number;
}

/** Measures whether the document scrolls horizontally on its own width. */
export function measureHorizontalOverflow(page: Page): Promise<HorizontalOverflow> {
  return page.evaluate<HorizontalOverflow>(() => ({
    viewportWidth: window.innerWidth,
    scrollWidth: document.body.scrollWidth,
  }));
}

export interface InteractiveTarget {
  selector: string;
  width: number;
  height: number;
}

/** Collects the rendered bounding boxes of the page's interactive controls. */
export function collectInteractiveTargets(page: Page): Promise<InteractiveTarget[]> {
  return page.evaluate<InteractiveTarget[]>(() => {
    const selectorFor = (el: Element): string => {
      const id = (el as HTMLElement).id;
      return id !== '' ? `#${id}` : el.tagName.toLowerCase();
    };
    return Array.from(
      document.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, [role="button"]'),
    )
      .filter((el) => {
        const rect = (el as HTMLElement).getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      })
      .map((el) => {
        const rect = (el as HTMLElement).getBoundingClientRect();
        return { selector: selectorFor(el), width: rect.width, height: rect.height };
      });
  });
}

export interface TouchTargetVerdict extends InteractiveTarget {
  min: number;
  violates: boolean;
}

/** The touch-target verdicts for a set of measured targets: a control violates when either side is below the profile floor. */
export function touchTargetVerdicts(targets: readonly InteractiveTarget[], isMobile: boolean): TouchTargetVerdict[] {
  const min = isMobile ? MIN_TOUCH_TARGET_MOBILE : MIN_TOUCH_TARGET_DESKTOP;
  return targets.map((target) => ({
    selector: target.selector,
    width: target.width,
    height: target.height,
    min,
    violates: target.width < min || target.height < min,
  }));
}

export interface OverlappingPair {
  selectorA: string;
  selectorB: string;
}

export interface PointerEventHazard {
  selector: string;
}

export interface CoveredControl {
  selector: string;
  coverSelector: string;
}

/** Returns pairs of interactive targets whose bounding boxes overlap. Self-overlap and zero-area elements are excluded. */
export function findOverlappingTargets(page: Page): Promise<OverlappingPair[]> {
  return page.evaluate<OverlappingPair[]>(() => {
    const results: OverlappingPair[] = [];
    const selector = 'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"]';
    const targets = Array.from(document.querySelectorAll(selector))
      .map((el) => ({
        el: el as HTMLElement,
        rect: (el as HTMLElement).getBoundingClientRect(),
      }))
      .filter((item) => item.rect.width > 0 && item.rect.height > 0);

    const selectorFor = (element: Element): string => {
      const id = (element as HTMLElement).id;
      return id !== '' ? '#' + id : element.tagName.toLowerCase();
    };

    for (let i = 0; i < targets.length; i++) {
      const a = targets[i];
      if (!a) continue;
      for (let j = i + 1; j < targets.length; j++) {
        const b = targets[j];
        if (!b) continue;
        if (a.rect.right > b.rect.left && b.rect.right > a.rect.left && a.rect.bottom > b.rect.top && b.rect.bottom > a.rect.top) {
          results.push({
            selectorA: selectorFor(a.el),
            selectorB: selectorFor(b.el),
          });
        }
      }
    }
    return results;
  });
}

/** Returns interactive targets whose computed pointer-events is 'none'. Does not inspect touch-action. */
export function inspectPointerEventsHazards(page: Page): Promise<PointerEventHazard[]> {
  return page.evaluate<PointerEventHazard[]>(() => {
    const results: PointerEventHazard[] = [];
    const selector = 'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"]';
    const targets = Array.from(document.querySelectorAll(selector));
    for (const el of targets) {
      const style = getComputedStyle(el as HTMLElement);
      if (style.pointerEvents === 'none') {
        results.push({
          selector: el.id !== '' ? '#' + el.id : el.tagName.toLowerCase(),
        });
      }
    }
    return results;
  });
}

/** Returns enabled interactive targets physically covered by a visible non-ancestor element. Excludes disabled, aria-disabled="true", and inert controls, and ignores covering elements whose computed pointer-events is "none" since they cannot intercept pointer input. */
export function findCoveredControls(page: Page): Promise<CoveredControl[]> {
  return page.evaluate<CoveredControl[]>(() => {
    const results: CoveredControl[] = [];
    const selector = 'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"]';
    const targets = Array.from(document.querySelectorAll(selector))
      .map((el) => ({
        el: el as HTMLElement,
        rect: (el as HTMLElement).getBoundingClientRect(),
      }))
      .filter((item) => item.rect.width > 0 && item.rect.height > 0);

    for (const target of targets) {
      if (target.el.hasAttribute('disabled')) continue;
      if (target.el.getAttribute('aria-disabled') === 'true') continue;
      if (target.el.hasAttribute('inert')) continue;

      // A control that cannot receive pointer input itself cannot be meaningfully
      // covered: #overlap-a/#overlap-b live inside a pointer-events:none wrapper.
      const targetStyle = getComputedStyle(target.el);
      if (targetStyle.pointerEvents === 'none') continue;

      // Bring below-the-fold targets (e.g. #covered-button) into the viewport so
      // elementFromPoint() can resolve the true hit-test result at their center.
      target.el.scrollIntoView({ block: 'center', inline: 'center' });
      const rect = target.el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;

      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      if (centerX < 0 || centerX > window.innerWidth || centerY < 0 || centerY > window.innerHeight) continue;

      const topElement = document.elementFromPoint(centerX, centerY);
      if (!topElement) continue;

      if (topElement === target.el) continue;
      if (target.el.contains(topElement)) continue;
      if (topElement.contains(target.el)) continue;

      const topStyle = getComputedStyle(topElement as HTMLElement);
      if (topStyle.display === 'none' || topStyle.visibility === 'hidden') continue;
      // A covering element with computed pointer-events "none" cannot intercept
      // pointer input. elementFromPoint() may still return such a descendant in
      // some browsers, so it must not count as covering the target.
      if (topStyle.pointerEvents === 'none') continue;
      let ancestor: Element | null = (topElement as HTMLElement).parentElement;
      let nonInterceptingAncestor = false;
      while (ancestor !== null) {
        if (getComputedStyle(ancestor as HTMLElement).pointerEvents === 'none') {
          nonInterceptingAncestor = true;
          break;
        }
        ancestor = ancestor.parentElement;
      }
      if (nonInterceptingAncestor && topStyle.pointerEvents !== 'auto') continue;

      const selectorFor = (element: Element): string => {
        const id = (element as HTMLElement).id;
        return id !== '' ? '#' + id : element.tagName.toLowerCase();
      };

      results.push({
        selector: selectorFor(target.el),
        coverSelector: selectorFor(topElement),
      });
    }
    return results;
  });
}

const TABBABLE_SELECTOR =
  'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** Resolves the viewport profile whose declared size matches the running project's viewport. */
export function profileForViewport(viewport: { width: number; height: number } | null): ViewportProfile | null {
  if (viewport === null) return null;
  return (
    Object.values(VIEWPORT_PROFILES).find((profile) => profile.width === viewport.width && profile.height === viewport.height) ??
    null
  );
}

/** Detects duplicate `id` attributes across elements. */
export function findDuplicateIds(page: Page): Promise<string[]> {
  return page.evaluate<string[]>(() => {
    const counts = new Map<string, number>();
    for (const el of document.querySelectorAll('[id]')) {
      const id = (el as HTMLElement).id;
      if (id === '') continue;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return Array.from(counts.entries()).filter(([, count]) => count > 1).map(([id]) => id);
  });
}

/** Detects `[aria-hidden="true"]` elements that contain focusable descendants. */
export function findAriaHiddenWithFocusable(page: Page): Promise<string[]> {
  return page.evaluate<string[], string>((tabbableSelector: string) => {
    const isFocusable = (el: Element): boolean => {
      if (el.hasAttribute('disabled')) return false;
      if ((el as HTMLElement).tabIndex < 0) return false;
      const style = getComputedStyle(el as HTMLElement);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = (el as HTMLElement).getBoundingClientRect();
      return rect.width > 0 || rect.height > 0;
    };
    const results: string[] = [];
    for (const el of Array.from(document.querySelectorAll('[aria-hidden="true"]'))) {
      const focusable = Array.from(el.querySelectorAll(tabbableSelector)).filter(isFocusable);
      if (focusable.length > 0) {
        results.push(`#${(el as HTMLElement).id || el.tagName.toLowerCase()}`);
      }
    }
    return results;
  }, TABBABLE_SELECTOR);
}

/**
 * Checks `aria-expanded` + `aria-controls` contract consistency.
 * Fail-closed when `aria-controls` is missing, malformed, or the target cannot be resolved.
 * Only `aria-expanded` is validated here; `aria-selected` and `aria-checked` are not handled.
 */
export function checkExpandedStateConsistency(page: Page): Promise<string[]> {
  return page.evaluate<string[]>(() => {
    const results: string[] = [];
    for (const el of Array.from(document.querySelectorAll('[aria-expanded]'))) {
      const ariaExpanded = el.getAttribute('aria-expanded');
      const controlsId = el.getAttribute('aria-controls');
      if (controlsId === null || controlsId === '') {
        results.push(`#${(el as HTMLElement).id || el.tagName.toLowerCase()}`);
        continue;
      }
      const target = document.getElementById(controlsId);
      if (target === null) {
        results.push(`#${(el as HTMLElement).id || el.tagName.toLowerCase()}`);
        continue;
      }
      const isVisible = (getComputedStyle(target as HTMLElement).display !== 'none');
      if (ariaExpanded === 'true' && !isVisible) {
        results.push(`#${(el as HTMLElement).id}`);
      } else if (ariaExpanded === 'false' && isVisible) {
        results.push(`#${(el as HTMLElement).id}`);
      }
    }
    return results;
  });
}

/**
 * Checks `aria-selected` (tabs) + `aria-checked` (checkboxes/switches) consistency.
 * Fail-closed like checkExpandedStateConsistency, which is left untouched.
 * Only `aria-selected` and `aria-checked` are validated here; `aria-pressed`,
 * `aria-current`, listboxes, menus and activedescendant are out of scope.
 */
export function checkSelectionStateConsistency(page: Page): Promise<string[]> {
  return page.evaluate<string[]>(() => {
    const results: string[] = [];
    const keyFor = (el: Element): string => {
      const id = (el as HTMLElement).id;
      return id !== '' ? `#${id}` : el.tagName.toLowerCase();
    };
    const isPanelHidden = (panel: Element): boolean =>
      panel.hasAttribute('hidden') || getComputedStyle(panel as HTMLElement).display === 'none';

    for (const el of Array.from(document.querySelectorAll('[role="tab"]'))) {
      const selected = el.getAttribute('aria-selected');
      if (selected === null) continue;
      if (selected !== 'true' && selected !== 'false') {
        results.push(keyFor(el));
        continue;
      }
      if (selected !== 'true') continue;
      const controlsId = el.getAttribute('aria-controls');
      if (controlsId === null || controlsId.trim() === '') {
        results.push(keyFor(el));
        continue;
      }
      const target = document.getElementById(controlsId);
      if (target === null || target.getAttribute('role') !== 'tabpanel' || isPanelHidden(target)) {
        results.push(keyFor(el));
      }
    }

    for (const list of Array.from(document.querySelectorAll('[role="tablist"]'))) {
      const tabs = Array.from(list.querySelectorAll('[role="tab"]'));
      if (tabs.length === 0) continue;
      const selectedCount = tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true').length;
      if (selectedCount !== 1) {
        results.push(keyFor(list));
      }
    }

    for (const el of Array.from(document.querySelectorAll('[aria-checked]'))) {
      const value = el.getAttribute('aria-checked') ?? '';
      if (el instanceof HTMLInputElement && el.getAttribute('type') === 'checkbox') {
        if (value === 'true' && el.checked) continue;
        if (value === 'false' && !el.checked) continue;
        results.push(keyFor(el));
        continue;
      }
      const role = el.getAttribute('role');
      if (role === 'switch') {
        if (value !== 'true' && value !== 'false') {
          results.push(keyFor(el));
        }
        continue;
      }
      if (role === 'checkbox') {
        if (value !== 'true' && value !== 'false' && value !== 'mixed') {
          results.push(keyFor(el));
        }
        continue;
      }
    }

    return results;
  });
}

/**
 * The two semantics a modal dialog must declare for a screen reader to describe it correctly.
 * Both are pure attribute contracts, so the rule logic is a plain function (pinned in memory) and
 * the DOM layer only has to gather the raw declarations.
 */
export const DIALOG_SEMANTICS_RULES = ['accessible-name', 'modality'] as const;
export type DialogSemanticsRule = (typeof DIALOG_SEMANTICS_RULES)[number];

/** What a single [role="dialog"] declares about itself, as gathered from the live DOM. */
export interface DialogSemantics {
  /** Stable identity in the module's usual key scheme: "#id" else "tag:[text]". */
  key: string;
  /** Resolved accessible name; '' when the dialog declares none at all. */
  accessibleName: string;
  /** The raw aria-modal attribute, or null when the dialog declares no modality. */
  ariaModal: string | null;
}

/**
 * Gathers what every [role="dialog"] on the page declares, regardless of whether it is currently
 * open: a closed dialog still has to be correctly described the moment it is revealed, so its
 * semantics are checked without opening anything.
 *
 * Only div[role="dialog"]-style custom dialogs are in scope; the native <dialog> element is
 * deliberately out of scope for this check (see ADR-0039's Build 3 amendment).
 */
export function inspectDialogSemantics(page: Page): Promise<DialogSemantics[]> {
  return page.evaluate<DialogSemantics[]>(() => {
    const keyFor = (el: Element): string => {
      const id = (el as HTMLElement).id;
      if (id !== '') return `#${id}`;
      return `${el.tagName.toLowerCase()}:[${(el.textContent ?? '').trim().slice(0, 24)}]`;
    };

    const resolveName = (el: Element): string => {
      const ariaLabel = (el.getAttribute('aria-label') ?? '').trim();
      if (ariaLabel !== '') return ariaLabel;

      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy !== null) {
        const refs = labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
          .filter((ref) => ref !== '')
          .join(' ');
        if (refs.trim() !== '') return refs.trim();
      }

      return (el.getAttribute('title') ?? '').trim();
    };

    return Array.from(document.querySelectorAll('[role="dialog"]')).map((el) => ({
      key: keyFor(el),
      accessibleName: resolveName(el),
      ariaModal: el.getAttribute('aria-modal'),
    }));
  });
}

/**
 * The pure rule core for A11Y-014: which of the two semantics a dialog fails to declare. An empty
 * result means the dialog is completely described; anything else is one finding naming the dialog.
 */
export function missingDialogSemanticsRules(dialog: DialogSemantics): DialogSemanticsRule[] {
  const missing: DialogSemanticsRule[] = [];
  if (dialog.accessibleName === '') missing.push('accessible-name');
  if ((dialog.ariaModal ?? '').trim() === '') missing.push('modality');
  return missing;
}

/** The keys of the dialogs whose semantics are incomplete — the fail-closed, id-shaped result. */
export async function checkDialogSemantics(page: Page): Promise<string[]> {
  const dialogs = await inspectDialogSemantics(page);
  return dialogs
    .filter((dialog) => missingDialogSemanticsRules(dialog).length > 0)
    .map((dialog) => dialog.key);
}

/**
 * The five sub-rules of the modal-dialog focus contract, in the order they are evaluated. The
 * contract is about behaviour, so a dialog that breaks any of them is not operable by keyboard:
 * focus that never enters the dialog leaves the user behind it, focus that leaves again strands
 * them, and a dialog that ignores Escape and never returns focus is a keyboard trap.
 */
export const DIALOG_FOCUS_CONTRACT_RULES = [
  'focus-enters-dialog',
  'focus-contained-within-dialog',
  'focus-cycles-within-dialog',
  'escape-dismisses-dialog',
  'focus-returns-to-opener',
] as const;
export type DialogFocusContractRule = (typeof DIALOG_FOCUS_CONTRACT_RULES)[number];

/** One recorded Tab stop, and whether it was still inside the dialog under test. */
export interface DialogFocusStop {
  key: string;
  insideDialog: boolean;
}

/** The opener/dialog pair a focus contract is measured against. */
export interface DialogFocusTarget {
  /** Selector of the control that opens the dialog. */
  opener: string;
  /** Selector of the [role="dialog"] element that control opens. */
  dialog: string;
}

/** The measured focus contract for one dialog. Every boolean is false when the dialog never opened. */
export interface DialogFocusContract {
  dialog: string;
  /** False when clicking the opener never revealed the dialog: the contract cannot be evaluated. */
  opened: boolean;
  enteredDialog: boolean;
  containedFocus: boolean;
  cycledWithinDialog: boolean;
  escapeDismissed: boolean;
  focusReturnedToOpener: boolean;
  /** One entry per real Tab press, in press order. */
  stops: readonly DialogFocusStop[];
}

/** The pure rule core for A11Y-015: which focus-contract sub-rules a measured dialog breaks. */
export function violatedDialogFocusRules(contract: DialogFocusContract): DialogFocusContractRule[] {
  const verdicts: Record<DialogFocusContractRule, boolean> = {
    'focus-enters-dialog': contract.enteredDialog,
    'focus-contained-within-dialog': contract.containedFocus,
    'focus-cycles-within-dialog': contract.cycledWithinDialog,
    'escape-dismisses-dialog': contract.escapeDismissed,
    'focus-returns-to-opener': contract.focusReturnedToOpener,
  };
  return DIALOG_FOCUS_CONTRACT_RULES.filter((rule) => !verdicts[rule]);
}

interface DialogFocusProbe {
  opened: boolean;
  openerKey: string;
  initialFocusKey: string;
  initialFocusInsideDialog: boolean;
  tabbableKeys: string[];
}

interface DialogFocusEnd {
  stillOpen: boolean;
  focusKey: string;
}

/**
 * Measures the focus contract of one dialog by driving it with a real click and real key presses:
 * the opener is clicked, the initial focus placement is read, Tab is then pressed enough times to
 * cross the dialog's own boundary at least twice, and Escape is pressed last.
 *
 * Every DOM read is its own top-level page.evaluate and the tabbable selector is passed in by
 * argument through the module's usual TABBABLE_SELECTOR pattern, so there is no nested evaluate and
 * no top-level await inside a browser callback. Keyboard dispatch only — never wall-clock dependent.
 */
export async function checkDialogFocusContract(
  page: Page,
  target: DialogFocusTarget,
): Promise<DialogFocusContract> {
  await page.locator(target.opener).click();

  const probe = await page.evaluate<DialogFocusProbe, { opener: string; dialog: string; tabbable: string }>(
    (input) => {
      const dialogEl = document.querySelector(input.dialog);
      const openerEl = document.querySelector(input.opener);
      const keyFor = (el: Element | null): string => {
        if (el === null) return 'none';
        const id = (el as HTMLElement).id;
        if (id !== '') return `#${id}`;
        return `${el.tagName.toLowerCase()}:[${(el.textContent ?? '').trim().slice(0, 24)}]`;
      };
      const isVisible = (el: Element): boolean => el.getClientRects().length > 0;
      const isFocusable = (el: Element): boolean => {
        if (el.hasAttribute('disabled')) return false;
        if ((el as HTMLElement).tabIndex < 0) return false;
        if (!isVisible(el)) return false;
        const style = getComputedStyle(el as HTMLElement);
        return style.display !== 'none' && style.visibility !== 'hidden';
      };
      const opened = dialogEl !== null && isVisible(dialogEl);
      const active = document.activeElement;
      return {
        opened,
        openerKey: keyFor(openerEl),
        initialFocusKey: keyFor(active),
        initialFocusInsideDialog:
          opened && dialogEl !== null && active !== null && dialogEl.contains(active),
        tabbableKeys:
          dialogEl === null
            ? []
            : Array.from(dialogEl.querySelectorAll(input.tabbable))
                .filter(isFocusable)
                .map((el) => keyFor(el)),
      };
    },
    { opener: target.opener, dialog: target.dialog, tabbable: TABBABLE_SELECTOR },
  );

  const stops: DialogFocusStop[] = [];
  // Two presses beyond the dialog's own control count guarantees the boundary is crossed twice,
  // which is what distinguishes a real cycle from a dead end at the last control.
  const pressCount = probe.tabbableKeys.length + 2;
  for (let index = 0; index < pressCount; index += 1) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate<DialogFocusStop, { dialog: string }>((input) => {
      const dialogEl = document.querySelector(input.dialog);
      const active = document.activeElement;
      const keyFor = (el: Element | null): string => {
        if (el === null) return 'none';
        const id = (el as HTMLElement).id;
        if (id !== '') return `#${id}`;
        return `${el.tagName.toLowerCase()}:[${(el.textContent ?? '').trim().slice(0, 24)}]`;
      };
      return {
        key: keyFor(active),
        insideDialog: dialogEl !== null && active !== null && dialogEl.contains(active),
      };
    }, { dialog: target.dialog });
    stops.push(stop);
  }

  await page.keyboard.press('Escape');

  const end = await page.evaluate<DialogFocusEnd, { dialog: string }>((input) => {
    const dialogEl = document.querySelector(input.dialog);
    const active = document.activeElement;
    const keyFor = (el: Element | null): string => {
      if (el === null) return 'none';
      const id = (el as HTMLElement).id;
      if (id !== '') return `#${id}`;
      return `${el.tagName.toLowerCase()}:[${(el.textContent ?? '').trim().slice(0, 24)}]`;
    };
    return {
      stillOpen: dialogEl !== null && dialogEl.getClientRects().length > 0,
      focusKey: keyFor(active),
    };
  }, { dialog: target.dialog });

  const firstInsideKey = probe.tabbableKeys[0] ?? '';
  return {
    dialog: target.dialog,
    opened: probe.opened,
    enteredDialog: probe.opened && probe.initialFocusInsideDialog,
    containedFocus: probe.opened && stops.length > 0 && stops.every((stop) => stop.insideDialog),
    cycledWithinDialog:
      probe.opened && firstInsideKey !== '' && stops.filter((stop) => stop.key === firstInsideKey).length >= 2,
    escapeDismissed: probe.opened && !end.stillOpen,
    focusReturnedToOpener:
      probe.opened && !end.stillOpen && end.focusKey === probe.openerKey,
    stops,
  };
}

/**
 * WHATWG autocomplete field-name tokens (the `on`/`off` keywords and the
 * `webauthn` credential token are handled positionally, never as field names).
 */
const AUTOCOMPLETE_FIELD_TOKENS: ReadonlySet<string> = new Set([
  'name',
  'honorific-prefix',
  'given-name',
  'additional-name',
  'family-name',
  'honorific-suffix',
  'nickname',
  'username',
  'new-password',
  'current-password',
  'one-time-code',
  'organization-title',
  'organization',
  'street-address',
  'address-line1',
  'address-line2',
  'address-line3',
  'address-level4',
  'address-level3',
  'address-level2',
  'address-level1',
  'country',
  'country-name',
  'postal-code',
  'cc-name',
  'cc-given-name',
  'cc-additional-name',
  'cc-family-name',
  'cc-number',
  'cc-exp',
  'cc-exp-month',
  'cc-exp-year',
  'cc-csc',
  'cc-type',
  'transaction-currency',
  'transaction-amount',
  'language',
  'bday',
  'bday-day',
  'bday-month',
  'bday-year',
  'sex',
  'tel',
  'tel-country-code',
  'tel-national',
  'tel-area-code',
  'tel-local',
  'tel-local-prefix',
  'tel-local-suffix',
  'tel-extension',
  'email',
  'impp',
  'url',
  'photo',
]);

/** Field names the WHATWG grammar permits before a trailing `webauthn` token. */
const AUTOCOMPLETE_WEBAUTHN_FIELDS: ReadonlySet<string> = new Set([
  'username',
  'new-password',
  'current-password',
]);

/**
 * Validates an autocomplete attribute value against the WHATWG grammar,
 * deterministically and without a page: ASCII-whitespace tokenization,
 * case-insensitive comparison. `"on"`/`"off"` are valid standalone; otherwise
 * an optional `section-*` prefix, an optional `shipping`/`billing` token, then
 * exactly one field-name token with an optional trailing `webauthn` limited to
 * credential fields. Empty is invalid; presence is never required (callers
 * skip controls without the attribute). Whether a token suits the specific
 * field is deliberately not judged.
 */
export function isValidAutocompleteTokenList(value: string): boolean {
  const tokens = value
    .split(/[\t\n\f\r ]+/)
    .filter((token) => token !== '')
    .map((token) => token.toLowerCase());
  if (tokens.length === 0) return false;
  if (tokens.length === 1 && (tokens[0] === 'on' || tokens[0] === 'off')) return true;
  let rest = tokens;
  const first = rest[0] ?? '';
  if (first.startsWith('section-')) {
    if (first.length <= 'section-'.length) return false;
    rest = rest.slice(1);
  }
  if (rest[0] === 'shipping' || rest[0] === 'billing') {
    rest = rest.slice(1);
  }
  if (rest.length === 1) {
    return AUTOCOMPLETE_FIELD_TOKENS.has(rest[0] ?? '');
  }
  if (rest.length === 2 && rest[1] === 'webauthn') {
    return AUTOCOMPLETE_WEBAUTHN_FIELDS.has(rest[0] ?? '');
  }
  return false;
}

 interface CollectedA11yAdvanced {
   widgetsWithoutNames: string[];
   labelsWithoutControl: string[];
   documentLanguage: string | null;
   emptyLandmarks: string[];
   headingViolations: string[];
   focusTrapContexts: string[];
   statusWithoutLive: string[];
   contrastSamples: TextContrastSample[];
   duplicateIds: string[];
    ariaHiddenWithFocusable: string[];
    expandedStateInconsistent: string[];
    dialogSemantics: DialogSemantics[];
    inputsWithoutErrorAssociation: string[];
    framesWithoutAccessibleName: string[];
    inputsWithoutErrorMessage: string[];
    currentItemInconsistent: string[];
    requiredStateMismatch: string[];
    disabledStateMismatch: string[];
    autocompleteTokens: { key: string; value: string }[];
  }

/**
 * Runs the Phase 12 checks against the current page and returns the findings.
 *
 * The DOM layer gathers everything that must be measured in the browser (names, geometry, computed
 * styles, focus behaviour); colour contrast is the one check computed here in Node, from gathered
 * samples, so its arithmetic is testable without a page.
 */
export async function collectA11yAdvancedFindings(page: Page): Promise<A11yAdvancedFinding[]> {
  const collected = await page.evaluate<CollectedA11yAdvanced, string>((tabbableSelector: string) => {
    const findings: CollectedA11yAdvanced = {
      widgetsWithoutNames: [],
      labelsWithoutControl: [],
      documentLanguage: null,
      emptyLandmarks: [],
      headingViolations: [],
      focusTrapContexts: [],
      statusWithoutLive: [],
      contrastSamples: [],
      duplicateIds: [],
      ariaHiddenWithFocusable: [],
      expandedStateInconsistent: [],
      dialogSemantics: [],
      inputsWithoutErrorAssociation: [],
      framesWithoutAccessibleName: [],
      inputsWithoutErrorMessage: [],
      currentItemInconsistent: [],
      requiredStateMismatch: [],
      disabledStateMismatch: [],
      autocompleteTokens: [],
    };

    const isVisible = (el: Element): boolean => {
      const rects = el.getClientRects();
      if (rects.length > 0) return true;
      const style = getComputedStyle(el as HTMLElement);
      return style.display !== 'none' && style.visibility !== 'hidden';
    };

    const resolveName = (el: Element): string => {
      const ariaLabel = el.getAttribute('aria-label') ?? '';
      if (ariaLabel.trim() !== '') return ariaLabel.trim();

      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy !== null) {
        const refs = labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
          .filter((ref) => ref !== '')
          .join(' ');
        if (refs.trim() !== '') return refs.trim();
      }

      const title = el.getAttribute('title') ?? '';
      if (title.trim() !== '') return title.trim();

      const text = (el.textContent ?? '').trim();
      if (text !== '') return text;

      if (el.id !== '') {
        const forLabel = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        const labelText = forLabel?.textContent?.trim() ?? '';
        if (labelText !== '') return labelText;
      }

      const wrappingLabel = el.closest('label');
      const wrappingText = wrappingLabel?.textContent?.trim() ?? '';
      if (wrappingText !== '') return wrappingText;

      return '';
    };

    const NAME_WORTHY_ROLES = new Set([
      'button',
      'link',
      'checkbox',
      'radio',
      'switch',
      'tab',
      'menuitem',
      'menuitemcheckbox',
      'menuitemradio',
      'textbox',
      'combobox',
      'slider',
      'spinbutton',
      'treeitem',
      'option',
      'searchbox',
      'search',
      'listbox',
    ]);

    const requiresName = (el: Element): boolean => {
      if (el instanceof HTMLButtonElement) return true;
      if (el instanceof HTMLAnchorElement && el.hasAttribute('href')) return true;
      if (el instanceof HTMLInputElement && el.getAttribute('type') !== 'hidden') return true;
      if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return true;
      const role = el.getAttribute('role');
      return role !== null && NAME_WORTHY_ROLES.has(role);
    };

    for (const el of Array.from(
      document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, [role]'),
    )) {
      if (isVisible(el) && requiresName(el) && resolveName(el) === '') {
        findings.widgetsWithoutNames.push(`#${(el as HTMLElement).id || el.tagName.toLowerCase()}`);
      }
    }

    for (const el of Array.from(document.querySelectorAll('label'))) {
      const forAttr = el.getAttribute('for');
      if (forAttr !== null && forAttr !== '' && document.getElementById(forAttr) === null) {
        findings.labelsWithoutControl.push(`label#${el.id || forAttr}`);
      }
    }

    const lang = document.documentElement.getAttribute('lang');
    if (lang === null || lang.trim() === '') {
      findings.documentLanguage = 'html has no usable lang attribute';
    }

    const landmarkSelector =
      'header, footer, nav, main, aside, [role="banner"], [role="contentinfo"], [role="navigation"], [role="main"], [role="complementary"]';
    const landmarks = new Set<Element>(Array.from(document.querySelectorAll(landmarkSelector)));
    for (const el of landmarks) {
      if ((el.textContent ?? '').trim() === '') {
        findings.emptyLandmarks.push(`#${(el as HTMLElement).id || el.tagName.toLowerCase()}`);
      }
    }

    const levels = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((heading) =>
      Number(heading.tagName.slice(1)),
    );
    const h1Count = levels.filter((level) => level === 1).length;
    if (h1Count !== 1) {
      findings.headingViolations.push(`h1 count is ${h1Count}, expected 1`);
    }
    for (let index = 1; index < levels.length; index += 1) {
      const previous = levels[index - 1] ?? 0;
      const current = levels[index] ?? 0;
      if (current > previous + 1) {
        findings.headingViolations.push(`h${previous} -> h${current}`);
      }
    }

    const isFocusable = (el: Element): boolean => {
      if (el.hasAttribute('disabled')) return false;
      if ((el as HTMLElement).tabIndex < 0) return false;
      const style = getComputedStyle(el as HTMLElement);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = (el as HTMLElement).getBoundingClientRect();
      return rect.width > 0 || rect.height > 0;
    };
    const tabbable = Array.from(document.querySelectorAll(tabbableSelector)).filter(isFocusable);
    for (const el of tabbable) {
      (el as HTMLElement).focus();
      if (document.activeElement !== el) {
        const id = (el as HTMLElement).id;
        findings.focusTrapContexts.push(`focus was redirected from ${id !== '' ? `#${id}` : el.tagName.toLowerCase()}`);
      }
    }

    for (const el of Array.from(document.querySelectorAll('[data-qa="status-target"]'))) {
      const ownLive = (el.getAttribute('role') ?? el.getAttribute('aria-live') ?? '').trim() !== '';
      const ancestorLive = el.closest('[role="status"], [role="alert"], [role="log"], [aria-live]') !== null;
      if (!ownLive && !ancestorLive) {
        findings.statusWithoutLive.push(`#${el.id}`);
      }
    }

    // A11Y-019: only aria-invalid="true" declares the error state. Native
    // constraint invalidity alone is not an accessibility error — the error may
    // not have been presented yet — so validity.valid is deliberately not read.
    for (const el of Array.from(
      document.querySelectorAll('input:not([type="hidden"]), select, textarea'),
    )) {
      const htmlEl = el as HTMLElement;
      if (htmlEl.hasAttribute('disabled')) continue;
      if (!isVisible(el)) continue;
      if (el.getAttribute('aria-invalid') !== 'true') continue;
      const describedBy = (el.getAttribute('aria-describedby') ?? '').trim();
      if (describedBy === '') {
        findings.inputsWithoutErrorAssociation.push(`#${htmlEl.id || el.tagName.toLowerCase()}`);
        continue;
      }
      const refs = describedBy.split(/\s+/).filter((ref) => ref !== '');
      const resolved = refs.every((ref) => {
        const target = document.getElementById(ref);
        return target !== null && (target.textContent ?? '').trim() !== '';
      });
      if (!resolved) {
        findings.inputsWithoutErrorAssociation.push(`#${htmlEl.id || el.tagName.toLowerCase()}`);
      }
    }

    // A11Y-022: only controls that carry aria-errormessage are inspected here.
    // Controls without the attribute are A11Y-019 territory and are skipped, so
    // the two kinds never double-report. A11Y-019 logic above is untouched.
    for (const el of Array.from(
      document.querySelectorAll('input:not([type="hidden"]), select, textarea'),
    )) {
      const htmlEl = el as HTMLElement;
      if (htmlEl.hasAttribute('disabled')) continue;
      if (!isVisible(el)) continue;
      if (el.getAttribute('aria-invalid') !== 'true') continue;
      const errorMessage = el.getAttribute('aria-errormessage');
      if (errorMessage === null) continue;
      const refs = errorMessage.trim().split(/\s+/).filter((ref) => ref !== '');
      const resolved = refs.length > 0 && refs.every((ref) => {
        const target = document.getElementById(ref);
        return target !== null && (target.textContent ?? '').trim() !== '';
      });
      if (!resolved) {
        findings.inputsWithoutErrorMessage.push(`#${htmlEl.id || el.tagName.toLowerCase()}`);
      }
    }

    // A11Y-023: every aria-current value must be exactly one valid token, and
    // each nav/ol/navigation set holds at most one truthy current item.
    for (const el of Array.from(document.querySelectorAll('[aria-current]'))) {
      const htmlEl = el as HTMLElement;
      const value = el.getAttribute('aria-current') ?? '';
      if (
        value !== 'page' &&
        value !== 'step' &&
        value !== 'location' &&
        value !== 'date' &&
        value !== 'time' &&
        value !== 'true' &&
        value !== 'false'
      ) {
        findings.currentItemInconsistent.push(`#${htmlEl.id || el.tagName.toLowerCase()}`);
      }
    }

    for (const set of Array.from(document.querySelectorAll('nav, ol, [role="navigation"]'))) {
      const current = Array.from(set.querySelectorAll('[aria-current]')).filter(
        (el) => (el.getAttribute('aria-current') ?? '') !== 'false',
      );
      if (current.length > 1) {
        const htmlSet = set as HTMLElement;
        findings.currentItemInconsistent.push(`#${htmlSet.id || set.tagName.toLowerCase()}`);
      }
    }

    // A11Y-024: native required contradicted by aria-required. Disagreement-only:
    // lone required (native mapping) and lone aria-required="true" (ARIA
    // authoring) are both valid and stay silent. A11Y-019/A11Y-022 logic above
    // is untouched.
    for (const el of Array.from(
      document.querySelectorAll('input:not([type="hidden"]), select, textarea'),
    )) {
      const htmlEl = el as HTMLElement;
      if (htmlEl.hasAttribute('disabled')) continue;
      if (!isVisible(el)) continue;
      if (!htmlEl.hasAttribute('required')) continue;
      const ariaRequired = el.getAttribute('aria-required');
      if (ariaRequired === null) continue;
      if (ariaRequired !== 'true') {
        findings.requiredStateMismatch.push(`#${htmlEl.id || el.tagName.toLowerCase()}`);
      }
    }

    // A11Y-025: native disabled contradicted by aria-disabled. Disagreement-only:
    // lone disabled and lone aria-disabled="true" are both valid and stay
    // silent, and enabled controls carrying aria-disabled="true" (the
    // focusable-disabled pattern) are never judged operable here. This loop
    // reads the combination directly and never inherits the disabled
    // exclusions used by the focus and covered-control helpers, so the
    // A11Y-018 exclusions behave exactly as before.
    for (const el of Array.from(
      document.querySelectorAll('input:not([type="hidden"]), button, select, textarea'),
    )) {
      const htmlEl = el as HTMLElement;
      if (!isVisible(el)) continue;
      if (!htmlEl.hasAttribute('disabled')) continue;
      const ariaDisabled = el.getAttribute('aria-disabled');
      if (ariaDisabled === null) continue;
      if (ariaDisabled !== 'true') {
        findings.disabledStateMismatch.push(`#${htmlEl.id || el.tagName.toLowerCase()}`);
      }
    }

    // A11Y-026: gather present autocomplete values; the WHATWG grammar is
    // applied in Node (isValidAutocompleteTokenList), like contrast ratios, so
    // the rule is pinnable without a page. Presence is never required.
    for (const el of Array.from(
      document.querySelectorAll('input:not([type="hidden"]), select, textarea'),
    )) {
      const htmlEl = el as HTMLElement;
      if (htmlEl.hasAttribute('disabled')) continue;
      if (!isVisible(el)) continue;
      const autocomplete = el.getAttribute('autocomplete');
      if (autocomplete === null) continue;
      findings.autocompleteTokens.push({
        key: `#${htmlEl.id || el.tagName.toLowerCase()}`,
        value: autocomplete,
      });
    }

    // A11Y-020: every iframe needs title, aria-label, or resolving aria-labelledby.
    // Referenced label elements are a naming mechanism, not rendered content, so
    // their own visibility is not required. aria-hidden never suppresses this.
    for (const el of Array.from(document.querySelectorAll('iframe'))) {
      const htmlEl = el as HTMLElement;
      if ((el.getAttribute('title') ?? '').trim() !== '') continue;
      if ((el.getAttribute('aria-label') ?? '').trim() !== '') continue;
      const labelledBy = (el.getAttribute('aria-labelledby') ?? '').trim();
      if (labelledBy === '') {
        findings.framesWithoutAccessibleName.push(`#${htmlEl.id || el.tagName.toLowerCase()}`);
        continue;
      }
      const refs = labelledBy.split(/\s+/).filter((ref) => ref !== '');
      const name = refs
        .map((ref) => document.getElementById(ref)?.textContent?.trim() ?? '')
        .filter((ref) => ref !== '')
        .join(' ');
      if (name === '') {
        findings.framesWithoutAccessibleName.push(`#${htmlEl.id || el.tagName.toLowerCase()}`);
      }
    }

    const resolveBackground = (el: Element): string => {
      let current: Element | null = el;
      while (current !== null) {
        const bg = getComputedStyle(current as HTMLElement).backgroundColor;
        if (bg !== '' && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
          return bg;
        }
        current = current.parentElement;
      }
      return 'rgb(255, 255, 255)';
    };

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode()) !== null) {
      const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (text === '') continue;
      const el = node.parentElement;
      if (el === null || !isVisible(el)) continue;
      // WCAG 1.4.3 exempts inactive UI: browser-native disabled styling can
      // legitimately fall below the ordinary text-contrast threshold (seen on
      // Firefox CI). aria-disabled="true" stays sampled — it is the
      // focusable-disabled authoring pattern, not native inactivity.
      if (el.closest('[disabled]') !== null) continue;
      const style = getComputedStyle(el as HTMLElement);
      findings.contrastSamples.push({
        textLength: text.length,
        fontSizePx: Number.parseFloat(style.fontSize),
        isBold: Number.parseInt(style.fontWeight, 10) >= 700,
        color: style.color,
        backgroundColor: resolveBackground(el),
      });
    }

    return findings;
  }, TABBABLE_SELECTOR);

  const duplicateIds = await findDuplicateIds(page);
  for (const id of duplicateIds) {
    collected.duplicateIds.push(id);
  }

  const ariaHiddenWithFocusable = await findAriaHiddenWithFocusable(page);
  for (const id of ariaHiddenWithFocusable) {
    collected.ariaHiddenWithFocusable.push(id);
  }

  const expandedStateInconsistent = await checkExpandedStateConsistency(page);
  for (const id of expandedStateInconsistent) {
    collected.expandedStateInconsistent.push(id);
  }

  const dialogSemantics = await inspectDialogSemantics(page);
  for (const dialog of dialogSemantics) {
    collected.dialogSemantics.push(dialog);
  }

  const allFindings: A11yAdvancedFinding[] = [];
  for (const context of collected.widgetsWithoutNames) allFindings.push({ kind: 'widget-without-accessible-name', context });
  for (const context of collected.labelsWithoutControl) allFindings.push({ kind: 'label-without-control', context });
  if (collected.documentLanguage !== null) allFindings.push({ kind: 'document-language-missing', context: collected.documentLanguage });
  for (const context of collected.emptyLandmarks) allFindings.push({ kind: 'landmark-empty', context });
  for (const context of collected.headingViolations) allFindings.push({ kind: 'heading-structure-violation', context });
  for (const context of collected.focusTrapContexts) allFindings.push({ kind: 'focus-trap-detected', context });
  for (const context of collected.statusWithoutLive) allFindings.push({ kind: 'declared-status-without-live-region', context });
  allFindings.push(...computeTextContrastFindings(collected.contrastSamples));
  for (const context of collected.duplicateIds) allFindings.push({ kind: 'duplicate-id', context });
  for (const context of collected.ariaHiddenWithFocusable) allFindings.push({ kind: 'aria-hidden-contains-focusable', context });
  for (const context of collected.expandedStateInconsistent) allFindings.push({ kind: 'expanded-state-inconsistent', context });
  for (const context of collected.inputsWithoutErrorAssociation) allFindings.push({ kind: 'input-without-error-association', context });
  for (const context of collected.framesWithoutAccessibleName) allFindings.push({ kind: 'frame-without-accessible-name', context });
  for (const context of collected.inputsWithoutErrorMessage) allFindings.push({ kind: 'input-without-error-message', context });
  for (const context of collected.currentItemInconsistent) allFindings.push({ kind: 'current-item-inconsistent', context });
  for (const context of collected.requiredStateMismatch) allFindings.push({ kind: 'required-state-mismatch', context });
  for (const context of collected.disabledStateMismatch) allFindings.push({ kind: 'disabled-state-mismatch', context });
  for (const sample of collected.autocompleteTokens) {
    if (!isValidAutocompleteTokenList(sample.value)) {
      allFindings.push({ kind: 'autocomplete-token-invalid', context: sample.key });
    }
  }
  for (const dialog of collected.dialogSemantics) {
    if (missingDialogSemanticsRules(dialog).length > 0) {
      allFindings.push({ kind: 'dialog-semantics-incomplete', context: dialog.key });
    }
  }
  return allFindings;
}