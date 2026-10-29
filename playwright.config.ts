/**
 * Playwright configuration.
 *
 * Everything environment-dependent comes from configuration/, which is why this file contains
 * no URLs, no credentials and no environment branching of its own.
 *
 * Note on workers and retries: both are deliberately conservative for Phase 0. `workers: 1`
 * keeps failure evidence readable and avoids overwhelming a tablet-class machine; `retries: 0`
 * means a flake is reported as a flake instead of being hidden by a retry. Strategic retries
 * arrive later, together with flake tracking, and will be a deliberate decision rather than a
 * default.
 */

import { defineConfig } from '@playwright/test';
import { qaConfig } from './configuration/env.ts';
import { enabledProjects, executionHostFor, browserLaunchOptions } from './configuration/projects.ts';
import { ARTIFACTS_ROOT } from './configuration/artifacts.ts';
import { isPlaceholderOrigin } from './helpers/origin.ts';
import { placeholderServerFor } from './configuration/web-server.ts';
import { buildRunPlan } from './configuration/plan.ts';
import {
  AUTH_REUSE_PROJECT_SUFFIX,
  AUTH_SETUP_PROJECT,
  canEstablishSession,
  storageStatePath,
} from './configuration/auth.ts';
import { TEST_CATALOG } from './test-cases/index.ts';

/** The placeholder server is only started when we are actually aiming at it. */
const usePlaceholderServer = isPlaceholderOrigin(qaConfig.baseUrl);

const runPlan = buildRunPlan(qaConfig, TEST_CATALOG);

/**
 * Policy exclusions must prevent execution, not merely be reported.
 *
 * Each test declares its catalog ID as a tag, so an ineligible test can be filtered out before
 * Playwright even collects it. Without this, a production run would still open a browser for a
 * test that must never run there and then fail it — attempting the very thing the policy exists
 * to prevent. The runtime guard in fixtures/test.ts stays as the third layer, because a filter
 * can be overridden and a guard is what catches that.
 */
const ineligibleAutomatedIds = runPlan.excludedByPolicy
  .filter((entry) => entry.testCase.status === 'automated')
  .map((entry) => entry.testCase.id);

const policyGrepInvert =
  ineligibleAutomatedIds.length > 0 ? new RegExp(ineligibleAutomatedIds.map((id) => `@${id}`).join('|')) : undefined;

export default defineConfig({
  testDir: './tests',
  outputDir: `${ARTIFACTS_ROOT}/test-results`,
  globalSetup: './scripts/global-setup.ts',

  fullyParallel: true,
  workers: 1,
  retries: 0,
  forbidOnly: qaConfig.isCi,

  // Tests that policy forbids for this environment are never selected. When this filters
  // everything, Playwright reports "no tests found" instead of running something unsafe.
  grepInvert: policyGrepInvert,

  // Playwright's defaults, stated explicitly so they are a documented decision rather than an
  // implicit one. Phase 0 measures real timings; these values are revisited once measured.
  timeout: 30_000,
  expect: { timeout: 5_000 },

  /*
   * No HTML report by default: it embeds attachments and can therefore carry A2/A3 evidence,
   * and most runs do not need it. Add it on demand with --add-reporter=html, which appends
   * rather than replaces the reporters below.
   */
  reporter: [
    ['line'],
    ['json', { outputFile: `${ARTIFACTS_ROOT}/results/results.json` }],
    ['./reporting/run-manifest-reporter.ts', { outputFile: `${ARTIFACTS_ROOT}/run-manifest.json` }],
  ],

  use: {
    baseURL: qaConfig.baseUrl,
    // Artifact collection follows the environment's policy: rich where data is disposable,
    // text-only in production. See configuration/artifacts.ts.
    trace: qaConfig.artifactPolicy.trace,
    screenshot: qaConfig.artifactPolicy.screenshot,
    video: qaConfig.artifactPolicy.video,
    // Never masked: a TLS problem is a finding, not an inconvenience.
    ignoreHTTPSErrors: false,
  },

  projects: [
    /*
     * Auth setup, and the authenticated variant that opts into it.
     *
     * Reuse is never ambient: only projects listed as depending on the setup project receive session
     * state. The default matrix projects below explicitly ignore the auth-reuse directory, so ordinary
     * tests keep clean contexts and per-test isolation is preserved. INFRA-001 and INFRA-005 assert
     * exactly that pairing. See documentation/authentication.md.
     *
     * Both exist only where a session can be established honestly (currently `local`, against the QA
     * Lab's own placeholder). For any real environment the setup project fails loudly rather than
     * inventing a login.
     */
    ...(canEstablishSession(qaConfig)
      ? [
          {
            name: AUTH_SETUP_PROJECT,
            testMatch: /tests\/setup\/.*\.setup\.ts/,
            // The setup project launches chromium (Playwright's default browser), so it needs the
            // same executable override as the matrix projects — otherwise it would fail with the
            // bundled browser's error and block every auth-reuse project that depends on it.
            use: { launchOptions: browserLaunchOptions('chromium') },
          },
        ]
      : []),

    // Only projects permitted on this host are configured at all (ADR-0001).
    ...enabledProjects(executionHostFor(qaConfig.isCi)).map((project) => {
      const launchOptions = browserLaunchOptions(project.browser);
      return {
        name: project.name,
        // Execution surface equals the verified surface: only catalog-verified *.spec.ts files run here.
        // The desktop reference runs everything. Viewport projects run responsive specs only, so the
        // matrix pins layout behaviour across every profile without multiplying the whole suite per
        // viewport (Phase 3, decision 6) — qa:all stays bounded by construction.
        testMatch: project.profile.name === 'desktop' ? /tests\/.*\.spec\.ts/ : /RESP-.*\.spec\.ts$/,
        // Session-requiring specs belong to the authenticated variant, never to the plain project.
        testIgnore: [/tests\/auth-reuse\//, /tests\/setup\//],
        use: {
          browserName: project.browser,
          viewport: { width: project.profile.width, height: project.profile.height },
          deviceScaleFactor: project.profile.deviceScaleFactor,
          isMobile: project.profile.isMobile,
          hasTouch: project.profile.hasTouch,
          // Chromium executable override (CHROMIUM_EXECUTABLE_PATH_ENV_VAR) is applied here. It must
          // be nested under `launchOptions`; spreading it into `use` directly is silently ignored.
          launchOptions,
        },
      };
    }),

    // Auth-reuse variants are desktop-only: the auth-reuse specs assert session plumbing and are not
    // responsive, so a viewport variant of them would add nothing but redundant projects (decision 6).
    ...(canEstablishSession(qaConfig)
      ? enabledProjects(executionHostFor(qaConfig.isCi))
          .filter((project) => project.profile.name === 'desktop')
          .map((project) => {
            const launchOptions = browserLaunchOptions(project.browser);
            return {
              name: `${project.name}${AUTH_REUSE_PROJECT_SUFFIX}`,
              testMatch: /tests\/auth-reuse\/.*\.spec\.ts/,
              dependencies: [AUTH_SETUP_PROJECT],
              use: {
                browserName: project.browser,
                viewport: { width: project.profile.width, height: project.profile.height },
                deviceScaleFactor: project.profile.deviceScaleFactor,
                isMobile: project.profile.isMobile,
                hasTouch: project.profile.hasTouch,
                // Credential-equivalent (A3). Loaded only here, and gitignored.
                storageState: storageStatePath(qaConfig.environmentName),
                // Chromium executable override (CHROMIUM_EXECUTABLE_PATH_ENV_VAR) is applied here.
                launchOptions,
              },
            };
          })
      : []),
  ],

  // The frozen origin gate above decides whether the placeholder server exists at all; the server
  // configuration itself — including the never-reuse decision — lives in configuration/web-server.ts.
  webServer: usePlaceholderServer ? placeholderServerFor(qaConfig) : undefined,
});
