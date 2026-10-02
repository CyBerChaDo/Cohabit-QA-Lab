/**
 * A11Y-008 — heading hierarchy is coherent and the contrast math is pinned to known ratios.
 *
 * Screen-reader users navigate by headings, so a page must have exactly one h1 and never a
 * heading-level jump. Contrast, in turn, is the difference between relative luminances, so the
 * WCAG arithmetic it depends on — parsing CSS colours, their relative luminance, and their ratio —
 * is pinned with fixed unit samples: black/white at 21:1, a mid-gray inside the 3-to-4.5 band, and
 * a flooded pair at exactly 1:1. The healthy placeholder passes both gates; the
 * a11y-advanced-defective furniture plants two h1 elements and exactly one 1:1 contrast pair.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  collectA11yAdvancedFindings,
  computeTextContrastFindings,
  parseCssColor,
  relativeLuminance,
  computeContrastRatio,
} from '../../helpers/a11y-advanced.ts';

const CONTRAST_OR_HEADING = ['heading-structure-violation', 'text-contrast-below-threshold'] as const;

test(
  'heading hierarchy is coherent and contrast ratios match the pinned WCAG math',
  { tag: ['@A11Y-008', '@accessibility', '@read-only', '@phase12'] },
  async ({ page }) => {
    const black = parseCssColor('rgb(0, 0, 0)');
    const white = parseCssColor('#ffffff');
    expect(black).not.toBeNull();
    expect(white).not.toBeNull();
    if (black === null || white === null) return;
    expect(relativeLuminance(black)).toBeCloseTo(0, 6);
    expect(relativeLuminance(white)).toBeCloseTo(1, 6);
    expect(computeContrastRatio(black, white)).toBeCloseTo(21, 1);

    const midgray = parseCssColor('#8a8a8a');
    expect(midgray).not.toBeNull();
    if (midgray !== null) {
      const midRatio = computeContrastRatio(midgray, white);
      expect(midRatio).toBeGreaterThan(3);
      expect(midRatio).toBeLessThan(4.5);
    }

    const flooded = parseCssColor('#777777');
    expect(flooded).not.toBeNull();

    const pinnedSamples = [
      {
        textLength: 10,
        fontSizePx: 16,
        isBold: false,
        color: '#777777',
        backgroundColor: '#777777',
      },
      {
        textLength: 10,
        fontSizePx: 16,
        isBold: false,
        color: 'rgb(0, 0, 0)',
        backgroundColor: 'rgb(255, 255, 255)',
      },
      {
        textLength: 10,
        fontSizePx: 24,
        isBold: false,
        color: '#8a8a8a',
        backgroundColor: 'white',
      },
      {
        textLength: 10,
        fontSizePx: 16,
        isBold: false,
        color: '#ffffff',
        backgroundColor: 'rgb(0, 0, 0)',
      },
    ];
    const pinnedFindings = computeTextContrastFindings(pinnedSamples);
    expect(pinnedFindings.map((finding) => finding.kind)).toEqual(['text-contrast-below-threshold']);

    await page.goto('/');
    const healthyFindings = await collectA11yAdvancedFindings(page);
    const healthy = healthyFindings.filter((finding) =>
      (CONTRAST_OR_HEADING as readonly string[]).includes(finding.kind),
    );
    expect(healthy, `placeholder should be structurally clean, got: ${JSON.stringify(healthy)}`).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');

    // Prove opaque black is retained by resolveBackground rather than replaced by the white fallback.
    await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.id = 'black-bg-probe';
      probe.style.backgroundColor = 'rgb(0, 0, 0)';
      probe.style.color = 'rgb(255, 255, 255)';
      probe.style.width = '10px';
      probe.style.height = '10px';
      probe.textContent = 'probe';
      document.body.appendChild(probe);
    });
    const probeBg = await page.evaluate(() => {
      const probe = document.getElementById('black-bg-probe');
      if (probe === null) throw new Error('black-bg-probe was not injected');
      return getComputedStyle(probe).backgroundColor;
    });
    expect(probeBg).toBe('rgb(0, 0, 0)');

    const defectiveFindings = await collectA11yAdvancedFindings(page);
    expect(defectiveFindings.map((finding) => finding.kind)).toContain('heading-structure-violation');
    const contrastFindings = defectiveFindings.filter(
      (finding) => finding.kind === 'text-contrast-below-threshold',
    );
    expect(contrastFindings.length).toBe(1);
  },
);

test(
  'native-disabled text is excluded from contrast while aria-disabled text is still reported',
  { tag: ['@A11Y-008', '@accessibility', '@read-only', '@phase12'] },
  async ({ page }) => {
    await page.goto('/');

    // Native-disabled text with a 1:1 colour pair must be excluded: WCAG 1.4.3
    // exempts inactive UI, and Firefox renders native-disabled controls with
    // browser-native styling that legitimately falls below the ordinary bar.
    await page.evaluate(() => {
      const disabled = document.createElement('button');
      disabled.type = 'button';
      disabled.id = 'contrast-native-disabled';
      disabled.disabled = true;
      disabled.style.color = '#777777';
      disabled.style.backgroundColor = '#777777';
      disabled.textContent = 'Native-disabled low-contrast text.';
      document.body.appendChild(disabled);
    });
    const nativeOnly = (await collectA11yAdvancedFindings(page)).filter(
      (finding) => finding.kind === 'text-contrast-below-threshold',
    );
    expect(nativeOnly, `native-disabled text must be excluded, got: ${JSON.stringify(nativeOnly)}`).toEqual([]);

    // The same 1:1 pair behind aria-disabled="true" must still be reported:
    // it is the focusable-disabled authoring pattern, not native inactivity.
    await page.evaluate(() => {
      const ariaDisabled = document.createElement('button');
      ariaDisabled.type = 'button';
      ariaDisabled.id = 'contrast-aria-disabled';
      ariaDisabled.setAttribute('aria-disabled', 'true');
      ariaDisabled.style.color = '#777777';
      ariaDisabled.style.backgroundColor = '#777777';
      ariaDisabled.textContent = 'Aria-disabled low-contrast text.';
      document.body.appendChild(ariaDisabled);
    });
    const withAria = (await collectA11yAdvancedFindings(page)).filter(
      (finding) => finding.kind === 'text-contrast-below-threshold',
    );
    expect(withAria.length).toBe(1);

    // The intentional #777/#777 defect still reports exactly once, even though
    // the defective furniture also contains natively-disabled controls.
    await page.goto('/a11y-advanced-defective.html');
    const defective = (await collectA11yAdvancedFindings(page)).filter(
      (finding) => finding.kind === 'text-contrast-below-threshold',
    );
    expect(defective.length).toBe(1);
  },
);