/**
 * Deterministic read-only JSON API contract helpers (Phase 15.2).
 *
 * Small reusable assertions for the local placeholder `/api/*` surface
 * (API-002/API-003). Dependency-free: the only import is the Playwright
 * `APIResponse` type. Failure messages carry status codes and header names
 * only — never full response bodies or request data, so nothing sensitive can
 * leak into the run manifest or defect export.
 */

import type { APIResponse } from '@playwright/test';

/** Content-type prefix every JSON API response must carry. */
export const API_JSON_CONTENT_TYPE_PREFIX = 'application/json';

/** Exact deterministic body of `GET /api/health`. */
export const API_HEALTH_BODY = { status: 'ok', version: 1 } as const;

/** Upper bound for the `/api/echo` msg parameter, mirroring the server. */
export const API_ECHO_MAX_MSG_LENGTH = 256;

/** Parses a JSON response body. */
export async function readJsonBody(response: APIResponse): Promise<unknown> {
  return response.json();
}

/** Asserts the response carries the expected HTTP status. */
export function assertStatus(response: APIResponse, expected: number): void {
  const actual = response.status();
  if (actual !== expected) {
    throw new Error(`API contract violation: expected status ${expected}, got ${actual}`);
  }
}

/** Asserts the response content-type starts with `application/json`. */
export function assertJsonContentType(response: APIResponse): void {
  const contentType = response.headers()['content-type'] ?? '';
  if (!contentType.startsWith(API_JSON_CONTENT_TYPE_PREFIX)) {
    throw new Error(
      `API contract violation: expected JSON content-type, got ${contentType === '' ? '<missing>' : contentType}`,
    );
  }
}

/** Asserts a happy-path response is not a server error. */
export function assertNoServerError(response: APIResponse): void {
  const status = response.status();
  if (status >= 500) {
    throw new Error(`API contract violation: happy-path request returned server error ${status}`);
  }
}

/** Asserts the exact deterministic `GET /api/health` shape. Key order is irrelevant. */
export function assertHealthBody(body: unknown): void {
  if (
    typeof body !== 'object' ||
    body === null ||
    (body as Record<string, unknown>)['status'] !== API_HEALTH_BODY.status ||
    (body as Record<string, unknown>)['version'] !== API_HEALTH_BODY.version ||
    Object.keys(body).length !== 2
  ) {
    throw new Error('API contract violation: /api/health body shape mismatch');
  }
}

/** Asserts a JSON error envelope `{ error: <expectedError> }`. */
export function assertErrorEnvelope(body: unknown, expectedError: string): void {
  if (
    typeof body !== 'object' ||
    body === null ||
    (body as Record<string, unknown>)['error'] !== expectedError
  ) {
    throw new Error(`API contract violation: expected error envelope "${expectedError}"`);
  }
}

/** Asserts the exact `GET /api/echo` shape for a valid message. */
export function assertEchoBody(body: unknown, expectedMsg: string): void {
  if (
    typeof body !== 'object' ||
    body === null ||
    (body as Record<string, unknown>)['echo'] !== expectedMsg ||
    Object.keys(body).length !== 1
  ) {
    throw new Error('API contract violation: /api/echo body shape mismatch');
  }
}
