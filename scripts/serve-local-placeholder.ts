/**
 * Harness placeholder server.
 *
 * Serves test-data/pages on a local HTTP origin. An HTTP origin (rather than file://) matters:
 * cookies, localStorage and sessionStorage behave like they do in a real application, so the
 * isolation guarantees the tests rely on are being exercised for real.
 *
 * Uses node:http only — no dependency is justified for serving five static files, and Playwright
 * starts and stops this process through its webServer setting.
 */

import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

const HOST = '127.0.0.1';
const PORT = 4173;
const ROOT = resolve('test-data', 'pages');

/** Security headers served at /security-headers for SEC-001 and header-observation testing. */
const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'strict-transport-security': 'max-age=31536000; includeSubDomains; preload',
  'x-frame-options': 'sameorigin',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'set-cookie':
    'qa-session=placeholder; Secure; HttpOnly; SameSite=Strict; Path=/',
};

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

/** Deterministic read-only JSON API surface for Phase 15.2 (API-002/API-003). */
const API_JSON_CONTENT_TYPE = 'application/json; charset=utf-8';
/** Upper bound for the /api/echo msg parameter: long enough for real input, short enough to stay deterministic. */
const API_ECHO_MAX_MSG_LENGTH = 256;

const server = createServer((request, response) => {
  const requestUrl = new URL(request.url ?? '/', `http://${HOST}:${String(PORT)}`);
  const requestedPath = requestUrl.pathname;

  // SEC-001 security-headers endpoint: return controlled security headers
  if (requestedPath === '/security-headers') {
    response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      ...SECURITY_HEADERS,
    });
    response.end('<html><body>security headers</body></html>');
    return;
  }

  // Phase 15.2 deterministic JSON API surface. Strictly /api/*-prefixed and
  // stateless: nothing here reads or writes state, and non-API behavior below
  // (static files, traversal handling, legacy 404) is unchanged.
  if (requestedPath === '/api/health' || requestedPath === '/api/echo' || requestedPath.startsWith('/api/')) {
    const sendJson = (status: number, body: Record<string, unknown>): void => {
      const payload = JSON.stringify(body);
      response.writeHead(status, {
        'content-type': API_JSON_CONTENT_TYPE,
        'content-length': String(Buffer.byteLength(payload)),
        // Evidence must never come from a cached response.
        'cache-control': 'no-store',
      });
      response.end(payload);
    };

    // Read-only API routes accept GET only; anything else is a contract violation.
    if (request.method !== 'GET') {
      sendJson(405, { error: 'method not allowed' });
      return;
    }

    if (requestedPath === '/api/health') {
      sendJson(200, { status: 'ok', version: 1 });
      return;
    }

    if (requestedPath === '/api/echo') {
      const msg = requestUrl.searchParams.get('msg');
      if (msg === null || msg === '' || msg.length > API_ECHO_MAX_MSG_LENGTH) {
        sendJson(400, { error: 'msg query parameter must be a non-empty string of at most 256 characters' });
        return;
      }
      sendJson(200, { echo: msg });
      return;
    }

    sendJson(404, { error: 'not found' });
    return;
  }

  const relative = requestedPath === '/' ? 'placeholder.html' : requestedPath.replace(/^\/+/, '');

  // Contain the path to ROOT: a traversal attempt gets a 404, never a file outside the harness.
  const target = normalize(join(ROOT, relative));
  if (!target.startsWith(ROOT)) {
    response.writeHead(403).end('forbidden');
    return;
  }

  if (!existsSync(target)) {
    response.writeHead(404).end('not found');
    return;
  }

  try {
    const body = readFileSync(target);
    response.writeHead(200, {
      'content-type': CONTENT_TYPES[extname(target)] ?? 'application/octet-stream',
      'content-length': String(body.byteLength),
      // Evidence must never come from a cached response.
      'cache-control': 'no-store',
    });
    response.end(body);
  } catch (error) {
    response.writeHead(500).end(`server error: ${String(error)}`);
  }
});

server.listen(PORT, HOST, () => {
  // Playwright waits for the URL to answer, so no readiness output is required.
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
