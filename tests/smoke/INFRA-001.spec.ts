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
import {
  PLACEHOLDER_SESSION_COOKIE,
  PLACEHOLDER_SESSION_STORAGE_KEY,
} from '../../helpers/cohabit/auth-adapter.ts';

test(
  'harness can page, interact and assert against a local page',
  { tag: ['@INFRA-001', '@smoke', '@read-only'] },
  async ({ page, context, qaCase, qaConfig }) => {
    // The catalog entry this test executes as. Keeps the spec tied to its catalog identity.
    expect(qaCase.id).toBe('INFRA-001');
    expect(qaConfig.environmentName).toBe('local');

    await page.goto('/');

    // Isolation evidence: a fresh context must start with no marker left by a previous run.
    // Under --repeat-each this is what proves contexts are not shared.
    const preExistingMarker = await page.evaluate(() => window.localStorage.getItem('qa-infra-marker'));
    expect(preExistingMarker).toBeNull();

    // Scoping evidence, and the counterpart to INFRA-005: this project does NOT depend on the auth
    // setup project, so no session state may reach it. If auth reuse ever leaked into the default
    // projects, per-test isolation would be gone and this assertion is what would catch it.
    const sessionCookie = (await context.cookies()).find((cookie) => cookie.name === PLACEHOLDER_SESSION_COOKIE);
    expect(sessionCookie, 'session state leaked into a project that did not opt into it').toBeUndefined();
    expect(await page.evaluate((key) => window.localStorage.getItem(key), PLACEHOLDER_SESSION_STORAGE_KEY)).toBeNull();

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
