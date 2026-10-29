/**
 * INFRA-019 — safety-critical configuration validation functions are pinned by tests.
 *
 * These tests prove that the fail-fast validation functions used by the QA Lab's safety
 * architecture behave as documented and reject invalid inputs. Each test is pure logic
 * (no browser) and follows the same conventions as INFRA-010 (eligibility) and INFRA-009 (auth).
 */

import { test, expect } from '../../fixtures/test.ts';
import { assertStorageStateAllowed, storageStatePath } from '../../configuration/auth.ts';
import { assertPolicyCoherent, RICH_ARTIFACT_POLICY, RESTRICTED_ARTIFACT_POLICY } from '../../configuration/artifacts.ts';
import { assertEnabledBrowsersAreLaunchable } from '../../helpers/browser-verdicts.ts';
import { assertRunPlanIsSafe } from '../../configuration/plan.ts';
import { stripCredentials, parseAllowedHosts, qaConfig } from '../../configuration/env.ts';

// ---------------------------------------------------------------------------
// assertStorageStateAllowed
// ---------------------------------------------------------------------------

test(
  'assertStorageStateAllowed rejects when storageState is forbidden and permits when allowed',
  { tag: ['@INFRA-019', '@smoke', '@read-only', '@auth'] },
  async () => {
    // A config with a forbidden storageState policy must be rejected.
    const forbiddenConfig = { ...qaConfig, artifactPolicy: { ...qaConfig.artifactPolicy, storageState: 'forbidden' as const } };
    expect(() => assertStorageStateAllowed(forbiddenConfig)).toThrow(/storage state may not be created/);

    // A config with an allowed storageState policy must not be rejected.
    const allowedConfig = { ...qaConfig, artifactPolicy: { ...qaConfig.artifactPolicy, storageState: 'allowed-for-test-accounts' as const } };
    expect(() => assertStorageStateAllowed(allowedConfig)).not.toThrow();

    // The storage state path helper must produce the expected path.
    expect(storageStatePath('local')).toBe('artifacts/.auth/local.storageState.json');
  },
);

// ---------------------------------------------------------------------------
// assertPolicyCoherent
// ---------------------------------------------------------------------------

test(
  'assertPolicyCoherent rejects rich evidence in environments that forbid it',
  { tag: ['@INFRA-019', '@smoke', '@read-only', '@policy'] },
  async () => {
    // Production environment forbids rich evidence; a rich policy is rejected.
    expect(() => assertPolicyCoherent(RICH_ARTIFACT_POLICY, false)).toThrow(/collects evidence in an environment that forbids it/);

    // Production environment allows rich evidence; a rich policy passes.
    expect(() => assertPolicyCoherent(RICH_ARTIFACT_POLICY, true)).not.toThrow();

    // Restricted environment does not allow rich evidence; a rich policy is rejected.
    expect(() => assertPolicyCoherent(RICH_ARTIFACT_POLICY, false)).toThrow();

    // Restricted environment does not allow rich evidence; a restricted policy passes.
    expect(() => assertPolicyCoherent(RESTRICTED_ARTIFACT_POLICY, false)).not.toThrow();

    // The error message names the offending policy fields.
    let message = '';
    try {
      assertPolicyCoherent(RICH_ARTIFACT_POLICY, false);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('trace=');
    expect(message).toContain('screenshot=');
    expect(message).toContain('consoleLogs=');
    expect(message).toContain('networkMetadata=');
    expect(message).toContain('storageState=');
    // video and networkBodies are 'off' in the rich policy, so they must not be flagged.
    expect(message).not.toContain('video=');
    expect(message).not.toContain('networkBodies=');
  },
);

// ---------------------------------------------------------------------------
// assertEnabledBrowsersAreLaunchable
// ---------------------------------------------------------------------------

test(
  'assertEnabledBrowsersAreLaunchable rejects browsers that are not installed or failed to launch',
  { tag: ['@INFRA-019', '@smoke', '@read-only', '@browser'] },
  async () => {
    // Create a mock report where chromium is not installed.
    const notInstalledReport = {
      generatedAt: '2024-01-01T00:00:00.000Z',
      playwrightVersion: '1.63.0',
      results: [
        {
          browser: 'chromium',
          verdict: 'not-installed' as const,
          requiredLaunchArgs: [],
          errorSignature: 'no libraries found',
        },
        {
          browser: 'firefox',
          verdict: 'runs' as const,
          requiredLaunchArgs: [],
          errorSignature: null,
        },
        {
          browser: 'webkit',
          verdict: 'runs' as const,
          requiredLaunchArgs: [],
          errorSignature: null,
        },
      ],
    };

    // Should throw when a project uses the failing browser.
    expect(() =>
      assertEnabledBrowsersAreLaunchable(notInstalledReport, [
        { name: 'chromium-desktop', browser: 'chromium', profile: { name: 'desktop', width: 1280, height: 800, deviceScaleFactor: 2, isMobile: false, hasTouch: false, rationale: 'desktop' }, executionHosts: ['local'], enabledOn: ['local'] },
      ]),
    ).toThrow(/refusing to run against a browser this machine cannot start/);

    // Should not throw when the browser is not in the projects list.
    expect(() =>
      assertEnabledBrowsersAreLaunchable(notInstalledReport, [
        { name: 'firefox-desktop', browser: 'firefox', profile: { name: 'desktop', width: 1280, height: 800, deviceScaleFactor: 2, isMobile: false, hasTouch: false, rationale: 'desktop' }, executionHosts: ['local'], enabledOn: ['local'] },
      ]),
    ).not.toThrow();

    // Should not throw when the report is null.
    expect(() => assertEnabledBrowsersAreLaunchable(null, [])).not.toThrow();

    // Create a mock report where chromium failed to launch.
    const failedLaunchReport = {
      generatedAt: '2024-01-01T00:00:00.000Z',
      playwrightVersion: '1.63.0',
      results: [
        {
          browser: 'chromium',
          verdict: 'fails' as const,
          requiredLaunchArgs: [],
          errorSignature: 'EADDRINUSE',
        },
      ],
    };

    // Should throw when a project uses the failing browser.
    expect(() =>
      assertEnabledBrowsersAreLaunchable(failedLaunchReport, [
        { name: 'chromium-desktop', browser: 'chromium', profile: { name: 'desktop', width: 1280, height: 800, deviceScaleFactor: 2, isMobile: false, hasTouch: false, rationale: 'desktop' }, executionHosts: ['local'], enabledOn: ['local'] },
      ]),
    ).toThrow(/refusing to run against a browser this machine cannot start/);
  },
);

// ---------------------------------------------------------------------------
// assertRunPlanIsSafe
// ---------------------------------------------------------------------------

test(
  'assertRunPlanIsSafe rejects production plans with non-read-only or unsafe side effects',
  { tag: ['@INFRA-019', '@smoke', '@read-only', '@production'] },
  async () => {
    // Build a production run plan with a mutating test.
    const mutatingTest = {
      testCase: {
        id: 'TEST-001',
        riskClass: 'mutating',
        productionSafe: false,
        expectedSideEffects: 'modified',
        environments: ['local'],
      },
      decision: {
        eligible: true,
        reason: 'eligible',
      },
    };

    const plan = {
      environmentName: 'production',
      production: true,
      planned: [mutatingTest],
    };

    // Should throw when production plan has mutating test.
    expect(() => assertRunPlanIsSafe(plan as any)).toThrow(/PRODUCTION SAFETY VIOLATION/);

    // Build a production plan with a read-only test that has unsafe side effects.
    const unsafeSideEffectsTest = {
      testCase: {
        id: 'TEST-002',
        riskClass: 'read-only',
        productionSafe: false,
        expectedSideEffects: 'deleted',
        environments: ['local'],
      },
      decision: {
        eligible: true,
        reason: 'eligible',
      },
    };

    const plan2 = {
      environmentName: 'production',
      production: true,
      planned: [unsafeSideEffectsTest],
    };

    // Should throw when production plan has test with unsafe side effects.
    expect(() => assertRunPlanIsSafe(plan2 as any)).toThrow(/PRODUCTION SAFETY VIOLATION/);

    // Build a production plan with a read-only test that is productionSafe.
    const safeTest = {
      testCase: {
        id: 'TEST-003',
        riskClass: 'read-only',
        productionSafe: true,
        expectedSideEffects: 'none',
        environments: ['local'],
      },
      decision: {
        eligible: true,
        reason: 'eligible',
      },
    };

    const plan3 = {
      environmentName: 'production',
      production: true,
      planned: [safeTest],
    };

    // Should not throw when production plan has only safe tests.
    expect(() => assertRunPlanIsSafe(plan3 as any)).not.toThrow();
  },
);

// ---------------------------------------------------------------------------
// stripCredentials
// ---------------------------------------------------------------------------

test(
  'stripCredentials removes userinfo from URLs and preserves host',
  { tag: ['@INFRA-019', '@smoke', '@read-only', '@security'] },
  async () => {
    // Test URL with username and password.
    const result = stripCredentials('https://user:pass@example.com/path');
    expect(result.url).toBe('https://example.com/path');
    expect(result.host).toBe('example.com');

    // Test URL with only username.
    const result2 = stripCredentials('https://user@example.com/path');
    expect(result2.url).toBe('https://example.com/path');
    expect(result2.host).toBe('example.com');

    // Test URL with only password.
    const result3 = stripCredentials('https://:pass@example.com/path');
    expect(result3.url).toBe('https://example.com/path');
    expect(result3.host).toBe('example.com');

    // Test URL without userinfo (should remain unchanged).
    const result4 = stripCredentials('https://example.com/path');
    expect(result4.url).toBe('https://example.com/path');
    expect(result4.host).toBe('example.com');

    // Test URL with special characters in username/password.
    const result5 = stripCredentials('https://user%40name:pass%20word@example.com/path');
    expect(result5.url).toBe('https://example.com/path');
    expect(result5.host).toBe('example.com');

    // Test URL with port.
    const result6 = stripCredentials('https://user:pass@example.com:8080/path');
    expect(result6.url).toBe('https://example.com:8080/path');
    expect(result6.host).toBe('example.com:8080');

    // Test URL with query parameters and fragment.
    const result7 = stripCredentials('https://user:pass@example.com/path?query=value#fragment');
    expect(result7.url).toBe('https://example.com/path?query=value#fragment');
    expect(result7.host).toBe('example.com');
  },
);

// ---------------------------------------------------------------------------
// parseAllowedHosts
// ---------------------------------------------------------------------------

test(
  'parseAllowedHosts correctly parses comma-separated host lists',
  { tag: ['@INFRA-019', '@smoke', '@read-only', '@validation'] },
  async () => {
    // Test normal comma-separated list.
    expect(parseAllowedHosts('example.com,localhost,127.0.0.1')).toEqual(['example.com', 'localhost', '127.0.0.1']);

    // Test with spaces.
    expect(parseAllowedHosts('example.com, localhost, 127.0.0.1')).toEqual(['example.com', 'localhost', '127.0.0.1']);

    // Test with empty entries.
    expect(parseAllowedHosts('example.com,,localhost,127.0.0.1')).toEqual(['example.com', 'localhost', '127.0.0.1']);

    // Test with single entry.
    expect(parseAllowedHosts('example.com')).toEqual(['example.com']);

    // Test with empty string.
    expect(parseAllowedHosts('')).toBeNull();

    // Test with whitespace only.
    expect(parseAllowedHosts('   ')).toBeNull();

    // Test with undefined.
    expect(parseAllowedHosts(undefined)).toBeNull();

    // Test with empty list after trimming.
    expect(parseAllowedHosts('   ,   ')).toBeNull();

    // Test with trailing comma.
    expect(parseAllowedHosts('example.com,localhost,')).toEqual(['example.com', 'localhost']);
  },
);
