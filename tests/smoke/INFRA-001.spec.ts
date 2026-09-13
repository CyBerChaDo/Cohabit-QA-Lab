/**
 * INFRA-001 — the Phase 0 feasibility test.
 *
 * Its purpose is not to test Cohabit (it never touches it). It proves the harness can navigate,
 * locate elements semantically, interact, assert, and start from a clean browser context, which
 * is what "this environment can run Playwright tests" actually requires.
 *
 * Locators are user-facing (roles, labels, text) on purpose: the same style must work against a
 * real application without reaching into DOM structure or class names.
 */

import { test, expect } from '../../fixtures/test.ts';

test(
  'harness can page, interact and assert against a local page',
  { tag: ['@INFRA-001', '@smoke', '@read-only'] },
  async ({ page, qaCase, qaConfig }) => {
    // The catalog entry this test executes as. Keeps the spec tied to its catalog identity.
    expect(qaCase.id).toBe('INFRA-001');
    expect(qaConfig.environmentName).toBe('local');

    await page.goto('/');

    // Isolation evidence: a fresh context must start with no marker left by a previous run.
    // Under --repeat-each this is what proves contexts are not shared.
    const preExistingMarker = await page.evaluate(() => window.localStorage.getItem('qa-infra-marker'));
    expect(preExistingMarker).toBeNull();

    await expect(page.getByRole('heading', { level: 1, name: 'QA Lab placeholder' })).toBeVisible();
    await expect(page.getByText('Details are now visible.')).toBeHidden();

    await page.getByRole('button', { name: 'Toggle details' }).click();
    await expect(page.getByText('Details are now visible.')).toBeVisible();

    await page.getByLabel('Echo this text').fill('qa-lab');
    await page.getByRole('button', { name: 'Echo' }).click();
    await expect(page.getByRole('status').first()).toHaveText('You typed: qa-lab');

    // Prove the context really is writable and disposable, so isolation is assertion-able rather
    // than assumed: the marker must be gone on the next execution of this test.
    await page.evaluate(() => window.localStorage.setItem('qa-infra-marker', 'set-by-INFRA-001'));
    expect(await page.evaluate(() => window.localStorage.getItem('qa-infra-marker'))).toBe('set-by-INFRA-001');
  },
);
