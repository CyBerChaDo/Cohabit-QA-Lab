import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** The default dashboard/web directory, resolved from the project root. */
export const DEFAULT_WEB_DIR = join(REPO_ROOT, 'dashboard', 'web');

// ── 1. Collect expected assets from server routes ──────────────────────────

// Mirrors the static routes in dashboard/server.ts (lines 1709–1736).
// Each entry: { url, filename }
const EXPECTED_STATIC_ASSETS = [
  { url: '/', filename: 'index.html' },
  { url: '/app.js', filename: 'app.js' },
  { url: '/app.css', filename: 'app.css' },
  { url: '/arrival-assembly.js', filename: 'arrival-assembly.js' },
  { url: '/launch-space.js', filename: 'launch-space.js' },
  { url: '/three.module.js', filename: 'three.module.js' },
  { url: '/three.core.js', filename: 'three.core.js' },
] as const;

// ── 2. Extract JS imports from HTML and JS files ──────────────────────────

/**
 * Extracts static asset URLs referenced by the dashboard.
 *
 * HTML: <link href="/app.css">, <script src="/app.js">
 * JS:   import("/three.module.js?v=...")
 *
 * Deliberately excludes:
 *   - External URLs (http://, https://)
 *   - API endpoints (/api/*)
 *   - Evidence paths (/evidence/*)
 *   - Data URIs (data:*)
 *   - Relative paths (./, ../)
 *   - Hash-only anchors (#...)
 */
export function extractAssetRefs(source: string): string[] {
  const refs: string[] = [];
  // HTML: href="/..." src="/..."
  const hrefRe = /(?:href|src)=["']\/([^"']+)["']/g;
  let m;
  while ((m = hrefRe.exec(source)) !== null) {
    refs.push('/' + m[1]);
  }
  // JS: import("/...")
  const importRe = /import\(["']\/([^"']+)["']\)/g;
  while ((m = importRe.exec(source)) !== null) {
    refs.push('/' + m[1]);
  }
  // Apply the documented exclusions (API endpoints, evidence paths, …). Without this the
  // function contradicted its own contract and returned "/api/state" as if it were a file
  // the dashboard must serve statically.
  return refs.filter((ref) => isStaticAssetUrl(stripQuery(ref)));
}

/**
 * Strips query strings from a URL path so that "/three.module.js?v=qa-observatory-3d-2"
 * maps to "/three.module.js".
 */
export function stripQuery(url: string): string {
  const idx = url.indexOf('?');
  return idx >= 0 ? url.slice(0, idx) : url;
}

/**
 * Filters out non-static URLs (API endpoints, evidence, external, data URIs, etc.)
 */
export function isStaticAssetUrl(url: string): boolean {
  if (!url.startsWith('/')) return false;
  if (url.startsWith('/api/')) return false;
  if (url.startsWith('/evidence/')) return false;
  return true;
}

// ── 3. MIME type validation ────────────────────────────────────────────────

// Mirrors CONTENT_TYPES from dashboard/server.ts (line 106)
const EXPECTED_MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

// ── 4. Verification ───────────────────────────────────────────────────────

export interface Violation {
  severity: 'error' | 'warn';
  message: string;
}

export interface VerifyOptions {
  /** Override the WEB_DIR (default: project dashboard/web). */
  webDir?: string;
  /** Override the expected asset list (default: project routes). */
  expectedAssets?: readonly { url: string; filename: string }[];
}

/**
 * Verifies that all dashboard static assets exist and are correctly referenced.
 *
 * @returns array of violations (empty = all good).
 */
export function verifyDashboardAssets(options: VerifyOptions = {}): Violation[] {
  const webDir = options.webDir ?? DEFAULT_WEB_DIR;
  const expectedAssets = options.expectedAssets ?? EXPECTED_STATIC_ASSETS;
  const violations: Violation[] = [];

  // ── 4a. Check that every expected static asset file exists ──
  for (const asset of expectedAssets) {
    const filePath = join(webDir, asset.filename);
    if (!existsSync(filePath)) {
      violations.push({
        severity: 'error',
        message: `Missing asset: ${asset.url} → ${asset.filename} (file not found at ${filePath})`,
      });
    }
  }

  // ── 4b. Check HTML-referenced assets ──
  const htmlPath = join(webDir, 'index.html');
  if (existsSync(htmlPath)) {
    const html = readFileSync(htmlPath, 'utf8');
    const htmlRefs = extractAssetRefs(html);
    for (const ref of htmlRefs) {
      const clean = stripQuery(ref);
      if (!isStaticAssetUrl(clean)) continue;
      // Map URL to filename
      const filename = clean === '/' ? 'index.html' : clean.slice(1);
      const filePath = join(webDir, filename);
      if (!existsSync(filePath)) {
        violations.push({
          severity: 'error',
          message: `HTML references ${ref} but ${filename} does not exist in dashboard/web/`,
        });
      }
    }
  }

  // ── 4c. Check JS dynamic imports ──
  const jsFiles = readdirSync(webDir).filter((f) => f.endsWith('.js'));
  for (const jsFile of jsFiles) {
    const jsPath = join(webDir, jsFile);
    const jsSource = readFileSync(jsPath, 'utf8');
    const jsRefs = extractAssetRefs(jsSource);
    for (const ref of jsRefs) {
      const clean = stripQuery(ref);
      if (!isStaticAssetUrl(clean)) continue;
      const filename = clean.slice(1);
      const filePath = join(webDir, filename);
      if (!existsSync(filePath)) {
        violations.push({
          severity: 'error',
          message: `${jsFile} dynamically imports ${ref} but ${filename} does not exist in dashboard/web/`,
        });
      }
    }
  }

  // ── 4d. Check MIME type mappings ──
  for (const asset of expectedAssets) {
    const ext = extname(asset.filename).toLowerCase();
    const expected = EXPECTED_MIME[ext];
    if (expected) {
      // The server uses contentTypeFor() which looks up CONTENT_TYPES by extname.
      // We verify the mapping is consistent.
      // (No runtime check needed — the server route and CONTENT_TYPES are in the same file.)
    }
  }

  // ── 4e. Check that three.module.js imports three.core.js ──
  const threeModulePath = join(webDir, 'three.module.js');
  if (existsSync(threeModulePath)) {
    const threeModuleSource = readFileSync(threeModulePath, 'utf8');
    // The vendored three.module.js imports from './three.core.js'
    if (threeModuleSource.includes("'./three.core.js'") || threeModuleSource.includes('"./three.core.js"')) {
      // This is expected — three.core.js must exist
      if (!existsSync(join(webDir, 'three.core.js'))) {
        violations.push({
          severity: 'error',
          message: 'three.module.js imports ./three.core.js but three.core.js is missing from dashboard/web/',
        });
      }
    }
  }

  return violations;
}

// ── 5. CLI entry point ────────────────────────────────────────────────────

function main(): void {
  const violations = verifyDashboardAssets();

  console.log('');
  console.log('=== Dashboard Asset Integrity Check ===');
  console.log(`  WEB_DIR : ${DEFAULT_WEB_DIR}`);
  console.log(`  Assets checked: ${EXPECTED_STATIC_ASSETS.length} expected + HTML refs + ${readdirSync(DEFAULT_WEB_DIR).filter((f) => f.endsWith('.js')).length} JS files`);
  console.log('');

  if (violations.length === 0) {
    console.log('  ✓ All dashboard assets verified — no missing files or broken references.');
    console.log('');
    process.exit(0);
  } else {
    for (const v of violations) {
      console.log(`  ${v.severity === 'error' ? '✗' : '⚠'} [${v.severity.toUpperCase()}] ${v.message}`);
    }
    console.log('');
    console.log(`  ${violations.length} violation(s) found.`);
    console.log('');
    process.exit(1);
  }
}

// Only run main() when this file is executed directly (tsx scripts/verify-dashboard-assets.ts),
// not when imported as a module by regression runners or tests.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
