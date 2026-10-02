/**
 * API-002 — local JSON read contract.
 *
 * GET-only, read-only and side-effect-free: the deterministic placeholder
 * route `GET /api/health` must return HTTP 200, a JSON content type, and the
 * exact parsed shape `{ status: 'ok', version: 1 }`. The shape is asserted on
 * the parsed object, never on the raw JSON string, so key ordering cannot
 * affect the result.
 */

import { test, expect } from '../../fixtures/test.ts';
import {
  assertHealthBody,
  assertJsonContentType,
  assertNoServerError,
  assertStatus,
  readJsonBody,
} from '../../helpers/api-contract.ts';

test(
  'local JSON read contract returns the expected status, content type and shape',
  { tag: ['@API-002', '@api', '@read-only'] },
  async ({ request, baseURL }) => {
    if (baseURL === undefined) {
      throw new Error(
        'baseURL is not configured; API-002 resolves /api/health against the configured target origin and refuses to guess one',
      );
    }
    const url = new URL('/api/health', baseURL).toString();

    const response = await request.get(url);

    expect(response.url().startsWith(baseURL)).toBe(true);
    assertStatus(response, 200);
    assertNoServerError(response);
    assertJsonContentType(response);
    assertHealthBody(await readJsonBody(response));
  },
);
