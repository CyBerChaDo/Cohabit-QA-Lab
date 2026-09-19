/**
 * SEC-001 — security headers baseline against the configured target origin.
 *
 * This test proves the header-observation mechanism works against a controlled
 * response (the /security-headers endpoint this repository's placeholder server
 * serves). It does not assert a security posture for Cohabit; it proves the
 * capture layer exists, exactly as INFRA-007 does for the absence case.
 *
 * The endpoint is resolved from the configured base URL, never hardcoded: the
 * playwright configuration derives every URL from configuration/, and a spec
 * that pinned an absolute origin would keep asserting against the placeholder
 * after the suite was aimed at a real environment — a green test that checked
 * the wrong target. The response is therefore also asserted to be same-origin
 * with the configured target, so a redirect cannot silently move the
 * observation elsewhere while the test stays green.
 */

import { test, expect } from '../../fixtures/test.ts';

test(
  'security headers baseline observable against the configured origin',
  { tag: ['@SEC-001', '@security', '@read-only', '@foundation', '@phase15'] },
  async ({ page, baseURL }) => {
    if (baseURL === undefined) {
      throw new Error(
        'baseURL is not configured; SEC-001 resolves /security-headers against the configured target origin and refuses to guess one',
      );
    }

    const response = await page.request.get(new URL('/security-headers', baseURL).toString());

    expect(response, 'response should not be null').not.toBeNull();
    // The observation belongs to the target origin, not to whatever answers elsewhere.
    expect(response.url().startsWith(baseURL)).toBe(true);
    expect(response.status()).toBe(200);

    // Presence of all expected security headers
    const headers = response.headers();
    expect(headers['content-security-policy']).toBeTruthy();
    expect(headers['strict-transport-security']).toBeTruthy();
    expect(headers['x-frame-options']).toBe('sameorigin');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(Object.keys(headers).length).toBeGreaterThan(5);

    // Cookie with secure attributes
    const setCookie = headers['set-cookie'] ?? '';
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Strict/);
  },
);
