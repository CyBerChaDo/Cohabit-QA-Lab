/**
 * RESP-003 — responsive behaviour at each declared viewport: no horizontal overflow, and the
 * touch-target measurement machinery is pinned to the 44px/24px boundary.
 *
 * The viewport matrix (7 profiles × chromium locally) is configuration, not test logic; this spec
 * runs wherever the config routes it (all profiles locally via RESP-*.spec.ts and the desktop
 * reference elsewhere) and proves four profile-agnostic facts:
 *
 *   - keyboard traversal order is DOM-deterministic on the healthy page at every viewport;
 *   - the planted 1500px-wide element overflows exactly the viewports below 1564px and nothing
 *     wider, so a fixed-width leak cannot silently appear on small screens;
 *   - the tiny control violates the 44px mobile floor and satisfies the 24px desktop floor, and
 *     that decision is pure — pinned in-memory without a page;
 *   - overlapping interactive targets are detected on the defective page and absent on the healthy page.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  collectInteractiveTargets,
  findOverlappingTargets,
  getTabbableDescriptors,
  measureHorizontalOverflow,
  MIN_TOUCH_TARGET_DESKTOP,
  MIN_TOUCH_TARGET_MOBILE,
  profileForViewport,
  tabThroughOrder,
  touchTargetVerdicts,
} from '../../helpers/a11y-advanced.ts';

test(
  'no horizontal overflow and touch-target verdicts at the pinned 44px/24px boundary',
  { tag: ['@RESP-003', '@responsiveness', '@read-only', '@phase12'] },
  async ({ page }) => {
    const viewport = page.viewportSize();
    const profile = profileForViewport(viewport);
    expect(profile, `unrecognised viewport ${JSON.stringify(viewport)}`).not.toBeNull();
    if (profile === null) return;

    await page.goto('/');
    const expected = (await getTabbableDescriptors(page)).map((descriptor) => descriptor.key);
    expect(expected.length, 'placeholder should expose a non-empty keyboard order').toBeGreaterThan(0);
    const walked = await tabThroughOrder(page, expected.length);
    expect(walked, `walked ${walked.join(',')} vs expected ${expected.join(',')}`).toEqual(expected);

    const healthyOverlaps = await findOverlappingTargets(page);
    expect(
      healthyOverlaps,
      `healthy placeholder should have no overlapping targets, got: ${JSON.stringify(healthyOverlaps)}`,
    ).toEqual([]);

    await page.goto('/a11y-advanced-defective.html');
    const overflow = await measureHorizontalOverflow(page);
    if (profile.width < 1564) {
      expect(overflow.scrollWidth, 'planted 1500px element must overflow the viewport').toBeGreaterThan(profile.width);
    } else {
      expect(overflow.scrollWidth, 'desktop viewports must fit the planted element').toBeLessThanOrEqual(profile.width);
    }

    const targets = await collectInteractiveTargets(page);
    const verdicts = touchTargetVerdicts(targets, profile.isMobile);
    const tiny = verdicts.find((verdict) => verdict.selector === '#tiny-target');
    expect(tiny, `measured targets: ${JSON.stringify(verdicts)}`).toBeDefined();
    if (tiny !== undefined) {
      if (profile.isMobile) {
        expect(tiny.min).toBe(MIN_TOUCH_TARGET_MOBILE);
        expect(tiny.violates).toBe(true);
      } else {
        expect(tiny.min).toBe(MIN_TOUCH_TARGET_DESKTOP);
        expect(tiny.violates).toBe(false);
      }
    }

    const pinned = touchTargetVerdicts([{ selector: '#probe', width: 24, height: 24 }], true);
    expect(pinned[0]?.violates).toBe(true);
    const pinnedDesktop = touchTargetVerdicts([{ selector: '#probe', width: 24, height: 24 }], false);
    expect(pinnedDesktop[0]?.violates).toBe(false);

    const defectiveOverlaps = await findOverlappingTargets(page);
    const overlapIds = defectiveOverlaps.map((pair) => `${pair.selectorA}+${pair.selectorB}`);
    expect(
      overlapIds,
      `defective page should report the planted overlap, got: ${JSON.stringify(overlapIds)}`,
    ).toContain('#overlap-a+#overlap-b');
  },
);