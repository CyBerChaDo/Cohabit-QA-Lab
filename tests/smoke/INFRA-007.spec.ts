/**
 * INFRA-007 — the security observation foundation: response headers are readable, both directions.
 *
 * A security suite has nothing to assert until Cohabit supplies its response policy, and inventing
 * an expected threat-model for a system we have not seen would be exactly the fabrication this
 * project forbids. What CAN be built now is the mechanism: proving the harness can observe response
 * headers, assert presence, and assert absence — so that when Cohabit documents its posture, the
 * assertions slot in without any plumbing.
 *
 * This test asserts NO security posture for Cohabit. It proves the capture layer exists, in the
 * same spirit the auth plumbing was built before the login was supplied
 * (documentation/authentication.md).
 */

import { test, expect } from '../../fixtures/test.ts';

test(
  'response headers are observable and presence/absence is assertable',
  { tag: ['@INFRA-007', '@security', '@read-only', '@foundation', '@phase15'] },
  async ({ page, baseURL }) => {
    const response = await page.goto('/');
    expect(response, 'navigation produced no response; the server may not be reachable').not.toBeNull();

    // The observed traffic belongs to the target origin.
    expect(response?.url().startsWith(baseURL ?? '')).toBe(true);

    const headers = response?.headers() ?? {};

    // Presence is observable: the placeholder server declares a content type.
    expect(headers['content-type']).toMatch(/text\/html/);

    // Absence is observable too: the placeholder declares no X-Frame-Options, and the harness must
    // be able to assert that rather than assuming header inspection works.
    expect(headers['x-frame-options']).toBeUndefined();

    // The header surface is non-trivial, so these are real reads rather than an empty object.
    expect(Object.keys(headers).length).toBeGreaterThan(0);

    // Metadata observation needs no body capture: this is the A1/A3 boundary held by design.
    expect(response?.request().resourceType()).toBe('document');
  },
);