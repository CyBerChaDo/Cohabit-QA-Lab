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

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

const server = createServer((request, response) => {
  const requestedPath = new URL(request.url ?? '/', `http://${HOST}:${String(PORT)}`).pathname;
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
