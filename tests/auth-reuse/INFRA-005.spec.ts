/**
 * INFRA-005 — session state created once is reused by a project that deliberately opts in.
 *
 * This test runs ONLY in the authenticated project variant (`chromium-desktop-authenticated`), which
 * declares the `auth-setup` project as a dependency and loads its storage state. It never establishes
 * a session itself, so if the marker is present, reuse demonstrably happened.
 *
 * Its counterpart is INFRA-001, which runs in the plain project and asserts the same markers are
 * ABSENT. Together they prove the property that matters: auth reuse is deliberate and scoped, and it
 * does not leak into ordinary tests, where it would destroy per-test isolation.
 *
 * The session here is harness-owned placeholder state, NOT Cohabit authentication — see
 * documentation/authentication.md.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  PLACEHOLDER_SESSION_COOKIE,
  PLACEHOLDER_SESSION_STORAGE_KEY,
} from '../../helpers/cohabit/auth-adapter.ts';

test(
  'session state from the setup project is reused without being recreated',
  { tag: ['@INFRA-005', '@smoke', '@read-only', '@auth-reuse'] },
  async ({ page, context, qaConfig }) => {
    // Establishes the precondition for this test to mean anything: the state file must come from the
    // setup project for the same environment we are running against.
    expect(qaConfig.environmentName).toBe('local');

    await page.goto('/');

    const cookies = await context.cookies();
    const sessionCookie = cookies.find((cookie) => cookie.name === PLACEHOLDER_SESSION_COOKIE);
    expect(sessionCookie, 'session cookie from the setup project was not loaded into this context').toBeDefined();

    const marker = await page.evaluate(
      (key) => window.localStorage.getItem(key),
      PLACEHOLDER_SESSION_STORAGE_KEY,
    );
    expect(marker, 'localStorage marker from the setup project was not restored').toBe('set-by-auth-setup');

    // The marker must be identical to what the setup project wrote, not a fresh value produced here.
    expect(sessionCookie?.value).toBe('placeholder-session-not-a-credential');
  },
);
