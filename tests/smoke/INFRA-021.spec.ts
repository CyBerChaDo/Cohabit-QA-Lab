import { test, expect } from '../../fixtures/test.ts';
import {
  verifyDashboardAssets,
  extractAssetRefs,
  stripQuery,
  isStaticAssetUrl,
} from '../../scripts/verify-dashboard-assets.ts';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// INFRA-021: Dashboard asset verifier regression tests
//
// Every test declares the catalog ID as an explicit `tag` option. The ID is also part of the
// title for readability, but a title alone is not a binding: Playwright parses inline title tags
// with /@[\S]+/g, so "@INFRA-021: …" yields the tag "@INFRA-021:" (colon included), which the
// safety guard rejects as "declares no catalog ID tag".
// ---------------------------------------------------------------------------

const INFRA_021_TAGS = { tag: ['@INFRA-021', '@smoke', '@read-only', '@regression'] };

function createTempWebDir(label: string): string {
  const d = mkdtempSync(join(tmpdir(), `qa-lab-verify-reg-${label}-`));
  return d;
}

function cleanupTempDir(d: string): void {
  if (existsSync(d)) rmSync(d, { recursive: true, force: true });
}

test('@INFRA-021: extractAssetRefs extracts HTML href and src references', INFRA_021_TAGS, () => {
  const html = `
    <link href="/app.css" rel="stylesheet">
    <script src="/app.js"></script>
    <script src="/launch-space.js"></script>
    <a href="https://example.com">external</a>
    <a href="/api/state">api</a>
    <img src="data:image/png;base64,abc">
  `;
  const refs = extractAssetRefs(html);
  expect(refs).toContain('/app.css');
  expect(refs).toContain('/app.js');
  expect(refs).toContain('/launch-space.js');
  expect(refs).not.toContain('https://example.com');
  expect(refs).not.toContain('/api/state');
  expect(refs).not.toContain('data:image/png');
});

test('@INFRA-021: extractAssetRefs extracts JS dynamic imports', INFRA_021_TAGS, () => {
  const js = `
    import("/three.module.js?v=qa-observatory-3d-2").then(m => {});
    fetch("/api/state");
  `;
  const refs = extractAssetRefs(js);
  expect(refs).toContain('/three.module.js?v=qa-observatory-3d-2');
  expect(refs).not.toContain('/api/state');
});

test('@INFRA-021: stripQuery removes query strings', INFRA_021_TAGS, () => {
  expect(stripQuery('/three.module.js?v=qa-observatory-3d-2')).toBe('/three.module.js');
  expect(stripQuery('/app.js')).toBe('/app.js');
  expect(stripQuery('/path?foo=bar&baz=qux')).toBe('/path');
});

test('@INFRA-021: isStaticAssetUrl filters correctly', INFRA_021_TAGS, () => {
  expect(isStaticAssetUrl('/app.css')).toBe(true);
  expect(isStaticAssetUrl('/three.core.js')).toBe(true);
  expect(isStaticAssetUrl('/api/state')).toBe(false);
  expect(isStaticAssetUrl('/evidence/screenshot.png')).toBe(false);
  expect(isStaticAssetUrl('https://example.com/x')).toBe(false);
  expect(isStaticAssetUrl('./relative.js')).toBe(false);
});

test('@INFRA-021: valid fixture passes verification', INFRA_021_TAGS, () => {
  const webDir = createTempWebDir('valid');
  try {
    writeFileSync(join(webDir, 'index.html'), '<script src="/app.js"></script>');
    writeFileSync(join(webDir, 'app.js'), 'console.log("ok");');
    writeFileSync(join(webDir, 'three.module.js'), "import { X } from './three.core.js'; export { X };");
    writeFileSync(join(webDir, 'three.core.js'), 'export const X = 1;');

    const violations = verifyDashboardAssets({
      webDir,
      expectedAssets: [
        { url: '/', filename: 'index.html' },
        { url: '/app.js', filename: 'app.js' },
        { url: '/three.module.js', filename: 'three.module.js' },
        { url: '/three.core.js', filename: 'three.core.js' },
      ],
    });
    expect(violations).toEqual([]);
  } finally {
    cleanupTempDir(webDir);
  }
});

test('@INFRA-021: missing asset is detected', INFRA_021_TAGS, () => {
  const webDir = createTempWebDir('missing');
  try {
    writeFileSync(join(webDir, 'index.html'), '<script src="/app.js"></script>');
    // app.js intentionally missing

    const violations = verifyDashboardAssets({
      webDir,
      expectedAssets: [
        { url: '/', filename: 'index.html' },
        { url: '/app.js', filename: 'app.js' },
      ],
    });
    expect(violations.length).toBeGreaterThan(0);
    const msgs = violations.map((v) => v.message);
    expect(msgs.some((m) => m.includes('app.js'))).toBe(true);
  } finally {
    cleanupTempDir(webDir);
  }
});

test('@INFRA-021: broken JS module import is detected', INFRA_021_TAGS, () => {
  const webDir = createTempWebDir('broken-import');
  try {
    writeFileSync(join(webDir, 'index.html'), '<html></html>');
    writeFileSync(
      join(webDir, 'app.js'),
      "import('/missing-helper.js').then(m => {});",
    );
    // missing-helper.js intentionally not created

    const violations = verifyDashboardAssets({
      webDir,
      expectedAssets: [
        { url: '/', filename: 'index.html' },
        { url: '/app.js', filename: 'app.js' },
      ],
    });
    expect(violations.length).toBeGreaterThan(0);
    const msgs = violations.map((v) => v.message);
    expect(msgs.some((m) => m.includes('missing-helper.js'))).toBe(true);
  } finally {
    cleanupTempDir(webDir);
  }
});

test('@INFRA-021: three.module.js without three.core.js is detected', INFRA_021_TAGS, () => {
  const webDir = createTempWebDir('no-core');
  try {
    writeFileSync(join(webDir, 'index.html'), '<html></html>');
    writeFileSync(
      join(webDir, 'three.module.js'),
      "import { Matrix3 } from './three.core.js'; export { Matrix3 };",
    );
    // three.core.js intentionally missing

    const violations = verifyDashboardAssets({
      webDir,
      expectedAssets: [
        { url: '/', filename: 'index.html' },
        { url: '/three.module.js', filename: 'three.module.js' },
      ],
    });
    expect(violations.length).toBeGreaterThan(0);
    const msgs = violations.map((v) => v.message);
    expect(msgs.some((m) => m.includes('three.core.js'))).toBe(true);
  } finally {
    cleanupTempDir(webDir);
  }
});

test('@INFRA-021: real project assets pass verification', INFRA_021_TAGS, () => {
  const violations = verifyDashboardAssets(); // uses DEFAULT_WEB_DIR
  expect(violations).toEqual([]);
});
