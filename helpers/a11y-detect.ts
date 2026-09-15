/**
 * Accessibility-semantics detection.
 *
 * Deliberately dependency-free: these are baseline, WCAG-adjacent checks that Playwright's own
 * semantics (plus a few DOM queries) can express, so the foundation exists before a full scanning
 * tool is justified. A real WCAG scanner (axe-core) is deferred to Phase 3 — ADR-0002 — when
 * there is a real application to scan and a verdict this suite reports.
 *
 * The collector reports FINDINGS, not verdicts: it measures, and tests decide what the measurement
 * means. It is exercised in both directions — a healthy page must produce zero findings and the
 * deliberate defective page must produce every planted one — so the detectors are proven sharp
 * rather than assumed.
 */

import type { Page } from '@playwright/test';

export type A11yFindingKind =
  | 'control-without-accessible-name'
  | 'button-without-accessible-name'
  | 'heading-order-jump';

export interface A11yFinding {
  kind: A11yFindingKind;
  /** Short human-readable context, e.g. which element or which heading pair. */
  context: string;
}

/** The complete set of checks this collector performs, so tests can iterate rather than list kinds. */
export const A11Y_CHECKED_KINDS: readonly A11yFindingKind[] = [
  'control-without-accessible-name',
  'button-without-accessible-name',
  'heading-order-jump',
];

/**
 * Runs the baseline checks inside the page and returns the findings.
 *
 * The name-resolution logic approximates the accessible-name computation closely enough for test
 * work (aria-label, aria-labelledby, label[for], wrapping label, placeholder) while staying honest
 * that a full ACCNAME walk needs a scanning library.
 */
export function collectA11yFindings(page: Page): Promise<A11yFinding[]> {
  return page.evaluate<A11yFinding[]>(() => {
    const findings: A11yFinding[] = [];

    const controlName = (el: Element): string => {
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

      if (el.id !== '') {
        const forLabel = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        const labelText = forLabel?.textContent?.trim() ?? '';
        if (labelText !== '') return labelText;
      }

      const wrappingLabel = el.closest('label');
      const wrappingText = wrappingLabel?.textContent?.trim() ?? '';
      if (wrappingText !== '') return wrappingText;

      const placeholder = el.getAttribute('placeholder') ?? '';
      if (placeholder.trim() !== '') return placeholder.trim();

      return '';
    };

    for (const el of Array.from(document.querySelectorAll('input, select, textarea'))) {
      if (controlName(el) === '') {
        findings.push({ kind: 'control-without-accessible-name', context: `${el.tagName.toLowerCase()}#${el.id}` });
      }
    }

    for (const el of Array.from(document.querySelectorAll('button'))) {
      const text = (el.textContent ?? '').trim();
      const ariaLabel = el.getAttribute('aria-label') ?? '';
      const title = el.getAttribute('title') ?? '';
      if (text === '' && ariaLabel.trim() === '' && title.trim() === '') {
        findings.push({ kind: 'button-without-accessible-name', context: `button#${el.id}` });
      }
    }

    const levels = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).map((heading) =>
      Number(heading.tagName.slice(1)),
    );
    for (let index = 1; index < levels.length; index += 1) {
      const previous = levels[index - 1] ?? 0;
      const current = levels[index] ?? 0;
      if (current > previous + 1) {
        findings.push({ kind: 'heading-order-jump', context: `h${previous} -> h${current}` });
      }
    }

    return findings;
  });
}