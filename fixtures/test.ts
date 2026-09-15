/**
 * The extended test object every spec imports.
 *
 * Specs must import `test` and `expect` from here rather than from @playwright/test, because
 * that is what makes the safety guard automatic and forgettable-proof. A spec importing the
 * base test directly would silently skip the guard, so scripts/verify-catalog.ts requires
 * every spec to import this module — the rule is checked, not merely documented.
 *
 * Fixtures are the only channel through which tests receive configuration. No spec reads
 * process.env, and no spec reaches into another spec's state.
 */

import { test as base, expect, type TestInfo } from '@playwright/test';
import { qaConfig, type QaConfig } from '../configuration/env.ts';
import { getWorkerIndex, type QaWorker } from '../helpers/worker.ts';
import { assertTestIsEligible, type GuardResult } from './safety-guard.ts';
import { attachDiagnostics, type Diagnostics } from './diagnostics.ts';
import { createQaDataset, type QaDataset } from './dataset.ts';

/**
 * Resolves the catalog entry for a test. Pure and cheap, so the auto guard and the `qaCase`
 * fixture can both call it without duplicating guard logic in two places.
 */
function resolveCase(testInfo: TestInfo): GuardResult['testCase'] {
  return assertTestIsEligible(
    { title: testInfo.title, file: testInfo.file, tags: testInfo.tags },
    qaConfig,
  ).testCase;
}

export interface QaFixtures {
  /** Auto-applied safety guard: verifies catalog identity and environment eligibility. */
  policyGuard: void;
  /** Resolved configuration for this run. */
  qaConfig: QaConfig;
  /** The catalog entry this test is executing as. */
  qaCase: GuardResult['testCase'];
  /** Stable per-worker identity, useful for data namespacing in later phases. */
  qaWorker: QaWorker;
  /** Console / network / page-error capture attached to this test's page. */
  diagnostics: Diagnostics;
  /** Namespaced deterministic synthetic data bound to this worker's identity. */
  qaDataset: QaDataset;
}

export const test = base.extend<QaFixtures>({
  policyGuard: [
    async ({}, use, testInfo) => {
      resolveCase(testInfo);
      await use();
    },
    { auto: true },
  ],

  qaConfig: async ({}, use) => {
    await use(qaConfig);
  },

  qaCase: async ({}, use, testInfo) => {
    await use(resolveCase(testInfo));
  },

  qaWorker: async ({}, use, testInfo) => {
    await use(getWorkerIndex(testInfo));
  },

  diagnostics: async ({ page }, use) => {
    await use(attachDiagnostics(page));
  },

  qaDataset: async ({ qaWorker }, use) => {
    await use(createQaDataset(qaConfig.runSeed, qaWorker.index));
  },
});

export { expect };
