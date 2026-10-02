/**
 * API-003 — local API error contract.
 *
 * Stateless and deterministic: unknown `/api/*` routes fail with a 404 JSON
 * envelope, non-GET requests to read-only routes fail with a 405 JSON
 * envelope, `/api/echo` without a valid non-empty `msg` fails with a 400 JSON
 * envelope, and a valid `/api/echo?msg=...` succeeds. Happy-path calls never
 * return 5xx. No authentication, pagination, rate-limit or versioning behavior
 * is exercised — none exists on this surface.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  API_ECHO_MAX_MSG_LENGTH,
  assertEchoBody,
  assertErrorEnvelope,
  assertJsonContentType,
  assertNoServerError,
  assertStatus,
  readJsonBody,
} from '../../helpers/api-contract.ts';

test(
  'local API error contract returns deterministic JSON envelopes',
  { tag: ['@API-003', '@api', '@read-only'] },
  async ({ request, baseURL }) => {
    if (baseURL === undefined) {
      throw new Error(
        'baseURL is not configured; API-003 resolves /api/* against the configured target origin and refuses to guess one',
      );
    }
    const resolveApi = (path: string): string => new URL(path, baseURL).toString();

    const unknownRoute = await request.get(resolveApi('/api/does-not-exist'));
    assertStatus(unknownRoute, 404);
    assertJsonContentType(unknownRoute);
    assertErrorEnvelope(await readJsonBody(unknownRoute), 'not found');

    const wrongMethod = await request.post(resolveApi('/api/health'));
    assertStatus(wrongMethod, 405);
    assertJsonContentType(wrongMethod);
    assertErrorEnvelope(await readJsonBody(wrongMethod), 'method not allowed');

    const missingParam = await request.get(resolveApi('/api/echo'));
    assertStatus(missingParam, 400);
    assertJsonContentType(missingParam);
    const missingBody = await readJsonBody(missingParam);
    expect(typeof (missingBody as Record<string, unknown>)['error'] === 'string').toBe(true);

    const emptyParam = await request.get(resolveApi('/api/echo?msg='));
    assertStatus(emptyParam, 400);
    assertJsonContentType(emptyParam);

    const tooLongParam = await request.get(
      resolveApi(`/api/echo?msg=${'x'.repeat(API_ECHO_MAX_MSG_LENGTH + 1)}`),
    );
    assertStatus(tooLongParam, 400);
    assertJsonContentType(tooLongParam);

    const validEcho = await request.get(resolveApi('/api/echo?msg=hello'));
    expect(validEcho.url().startsWith(baseURL)).toBe(true);
    assertStatus(validEcho, 200);
    assertNoServerError(validEcho);
    assertJsonContentType(validEcho);
    assertEchoBody(await readJsonBody(validEcho), 'hello');

    const health = await request.get(resolveApi('/api/health'));
    assertStatus(health, 200);
    assertNoServerError(health);
  },
);
