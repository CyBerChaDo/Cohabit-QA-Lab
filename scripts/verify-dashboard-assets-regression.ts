/**
 * INFRA-021 regression runner for scripts/verify-dashboard-assets.ts.
 *
 * Runs the dashboard asset verifier against isolated temporary fixtures so that
 * regression coverage executes without launching a browser. Uses the exported
 * verifyDashboardAssets() function with injected temp web directories.
 *
 * Covers:
 *   1. Valid fixture → 0 violations.
 *   2. Missing referenced asset → violation emitted.
 *   3. Broken JS module import → violation emitted.
 *   4. three.module.js present but three.core.js missing → violation emitted.
 */

import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyDashboardAssets } from './verify-dashboard-assets.ts';

let failures = 0;

function check(name: string, condition: boolean, detail?: string): void {
  if (condition) {
    console.log(`  ✓ ${name}`);
  } else {
    failures++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function createTempWebDir(label: string): string {
  const d = mkdtempSync(join(tmpdir(), `qa-lab-verify-reg-${label}-`));
  return d;
}

function cleanupTempDir(d: string): void {
  if (existsSync(d)) rmSync(d, { recursive: true, force: true });
}

// ── 1. Valid fixture passes ────────────────────────────────────────────────
{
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
    check('valid fixture passes (0 violations)', violations.length === 0, JSON.stringify(violations));
  } finally {
    cleanupTempDir(webDir);
  }
}

// ── 2. Missing asset is detected ───────────────────────────────────────────
{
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
    check('missing asset is detected', violations.length > 0, JSON.stringify(violations));
  } finally {
    cleanupTempDir(webDir);
  }
}

// ── 3. Broken JS module import is detected ─────────────────────────────────
{
  const webDir = createTempWebDir('broken-import');
  try {
    writeFileSync(join(webDir, 'index.html'), '<html></html>');
    writeFileSync(join(webDir, 'app.js'), "import('/missing-helper.js').then(m => {});");
    // missing-helper.js intentionally not created

    const violations = verifyDashboardAssets({
      webDir,
      expectedAssets: [
        { url: '/', filename: 'index.html' },
        { url: '/app.js', filename: 'app.js' },
      ],
    });
    check('broken JS module import is detected', violations.length > 0, JSON.stringify(violations));
  } finally {
    cleanupTempDir(webDir);
  }
}

// ── 4. three.module.js without three.core.js is detected ───────────────────
{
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
    check('three.module.js without three.core.js is detected', violations.length > 0, JSON.stringify(violations));
  } finally {
    cleanupTempDir(webDir);
  }
}

// ── 5. Real project assets pass ────────────────────────────────────────────
{
  const violations = verifyDashboardAssets(); // uses DEFAULT_WEB_DIR
  check('real project assets pass (0 violations)', violations.length === 0, JSON.stringify(violations));
}

console.log('');
if (failures > 0) {
  console.log(`  ${failures} regression check(s) FAILED.`);
  process.exit(1);
} else {
  console.log('  All dashboard asset regression checks passed.');
  process.exit(0);
}
