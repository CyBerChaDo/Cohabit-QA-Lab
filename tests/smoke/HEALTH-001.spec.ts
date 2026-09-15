/**
 * HEALTH-001 — a target origin is reachable and renders a non-degenerate document.
 *
 * The read-only health baseline in its production-safe form: reachable, serving HTTP 200 from its
 * own origin, with a non-empty document title and a single level-1 heading. These are the minimum
 * assertions that mean "the thing answered and is not a blank stub". Locally they run against the
 * repository's own placeholder page; once a real Cohabit URL is supplied the same assertions run
 * against it unchanged, and they make no claim about any Cohabit feature.
 */

import { test, expect } from '../../fixtures/test.ts';

test(
  'target origin is reachable and renders a non-degenerate document',
  { tag: ['@HEALTH-001', '@smoke', '@read-only', '@health'] },
  async ({ page, baseURL }) => {
    const response = await page.goto('/');

    expect(response, 'navigation produced no response; the target may be unreachable').not.toBeNull();
    expect(response?.status()).toBe(200);
    expect(response?.url().startsWith(baseURL ?? '')).toBe(true);

    const title = await page.title();
    expect(title.trim()).not.toBe('');

    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  },
);