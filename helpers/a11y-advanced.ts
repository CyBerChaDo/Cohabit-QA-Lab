/**
 * Advanced accessibility-semantics detection (Phase 12).
 *
 * A11Y-001 (helpers/a11y-detect.ts) proved a dependency-free baseline sharp in both directions for
 * three kinds. This module keeps that byte-identical and expands the baseline with eleven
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
 *
 * The same honesty rule as the baseline applies: the collector reports FINDINGS, not verdicts, and
 * it is exercised in both directions — the healthy placeholder must yield zero findings and the
 * deliberate a11y-advanced-defective furniture (test-data/pages/a11y-advanced-defective.html) must
 * surface every planted kind. A check that always returns nothing would otherwise certify broken
 * pages forever.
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
  | 'expanded-state-inconsistent';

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
  return page.evaluate<FocusIndicator[]>(() => {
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
      document.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'),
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
  });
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
  return allFindings;
}