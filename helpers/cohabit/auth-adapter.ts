/**
 * The Cohabit auth adapter — the ONE place where knowledge of how Cohabit authenticates belongs.
 *
 * Isolating it this way means that when the real login flow is supplied, the change is confined to
 * this file instead of being spread across specs. Until then, `createRealSession()` throws loudly
 * rather than returning a fake session: a stub that silently "succeeds" would let a suite report
 * green while testing nothing, which is the most expensive kind of false confidence.
 */

import type { BrowserContext, Page } from '@playwright/test';

/** Harness-owned session marker name. Explicitly NOT a Cohabit credential. */
export const PLACEHOLDER_SESSION_COOKIE = 'qa-session';
export const PLACEHOLDER_SESSION_STORAGE_KEY = 'qa-session-marker';

export class AuthNotImplementedError extends Error {
  override readonly name = 'AuthNotImplementedError';
}

/** Everything that must be supplied before real authentication can be automated. */
export const REAL_LOGIN_MISSING_INPUTS: readonly string[] = [
  'the sign-in URL (and whether sign-in is a page, a modal, or a redirect to a third party)',
  'the authentication mechanism: password form, magic link, OAuth provider, or an API token exchange',
  'how synthetic test accounts are provisioned (sign-up flow, seed script, or admin endpoint)',
  'the role model, so role-boundary tests can be written against real roles rather than invented ones',
  'how the environment handles bot protection, captcha or MFA for automated logins',
  'whether a documented test-mode bypass exists, and its scope',
];

/**
 * The single declaration that the real Cohabit login flow has been supplied and implemented.
 *
 * Until it is true, `canEstablishSession()` refuses every non-local environment even when the
 * operator explicitly opts in via COHABIT_AUTH_REUSE=true, and `createRealSession()` throws.
 * Setting it true before this function body is written is a configuration error, not a feature —
 * the cross-check below makes that loud.
 */
export const REAL_LOGIN_IMPLEMENTED = false;

/**
 * Real Cohabit session creation. Intentionally unimplemented.
 *
 * Throws rather than returning a placeholder so that any run targeting a real environment fails
 * visibly at setup instead of proceeding with nothing authenticated.
 */
export function createRealSession(): never {
  if (REAL_LOGIN_IMPLEMENTED) {
    // If the flag was flipped without writing the function body, the guard in canEstablishSession()
    // would unlock non-local session reuse and createRealSession() would still throw at setup —
    // a combination that should be impossible and is therefore called out by name.
    throw new Error(
      'MISCONFIGURATION: REAL_LOGIN_IMPLEMENTED is true but createRealSession() is still throwing. ' +
        'Set the flag only after implementing the real login flow in this function.',
    );
  }
  throw new AuthNotImplementedError(
    'Cohabit authentication is not implemented: this project has never been given the login flow, ' +
      'and inventing it would fabricate a contract. Supply the following and implement it in ' +
      'helpers/cohabit/auth-adapter.ts (see documentation/authentication.md):\n' +
      REAL_LOGIN_MISSING_INPUTS.map((item) => `  - ${item}`).join('\n'),
  );
}

export interface PlaceholderSession {
  cookieValue: string;
  markerValue: string;
  /** Human-readable note recorded with the run, so no reader mistakes this for authentication. */
  note: string;
}

/**
 * Establishes a *harness-owned* session so the storage-state plumbing can be verified end to end
 * without any Cohabit connection.
 *
 * This proves: the setup project runs before its dependents, the state file is written to the right
 * place, dependent projects load it, and non-dependent projects do not. It proves nothing about
 * Cohabit authentication, and says so in its return value.
 */
export async function createPlaceholderSession(context: BrowserContext, page: Page): Promise<PlaceholderSession> {
  const cookieValue = 'placeholder-session-not-a-credential';
  const markerValue = 'set-by-auth-setup';

  const url = new URL(page.url());
  await context.addCookies([
    {
      name: PLACEHOLDER_SESSION_COOKIE,
      value: cookieValue,
      domain: url.hostname,
      path: '/',
      httpOnly: false,
      secure: false,
      sameSite: 'Lax',
    },
  ]);
  await page.evaluate(
    ([key, value]) => window.localStorage.setItem(key, value),
    [PLACEHOLDER_SESSION_STORAGE_KEY, markerValue] as const,
  );

  return {
    cookieValue,
    markerValue,
    note: 'Harness-owned placeholder session. Verified storage-state plumbing only — not Cohabit authentication.',
  };
}
