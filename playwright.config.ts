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
import { enabledProjects } from './configuration/projects.ts';
import { ARTIFACTS_ROOT } from './configuration/artifacts.ts';
import { PLACEHOLDER_ORIGIN } from './configuration/environments.ts';
import { buildRunPlan } from './configuration/plan.ts';
import { TEST_CATALOG } from './test-cases/index.ts';

/** The placeholder server is only started when we are actually aiming at it. */
const usePlaceholderServer = qaConfig.baseUrl.startsWith(PLACEHOLDER_ORIGIN);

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
const ineligibleAutomatedIds = runPlan.excluded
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

  projects: enabledProjects().map((project) => ({
    name: project.name,
    use: {
      browserName: project.browser,
      viewport: { width: project.profile.width, height: project.profile.height },
      deviceScaleFactor: project.profile.deviceScaleFactor,
      isMobile: project.profile.isMobile,
      hasTouch: project.profile.hasTouch,
    },
  })),

  webServer: usePlaceholderServer
    ? {
        command: 'node scripts/serve-local-placeholder.ts',
        url: PLACEHOLDER_ORIGIN,
        reuseExistingServer: !qaConfig.isCi,
        timeout: 30_000,
        stdout: 'ignore',
        stderr: 'pipe',
      }
    : undefined,
});
