/**
 * Worker identity.
 *
 * Later phases need per-worker namespacing so that parallel workers generate test data that
 * cannot collide (and so that leftover data can be attributed). Capturing it now, behind one
 * helper, keeps that decision out of individual tests.
 */

import type { TestInfo } from '@playwright/test';

export interface QaWorker {
  /** Playwright's worker index; stable for the lifetime of the worker process. */
  index: number;
  /**
   * 1-based parallel slot, for human-readable namespacing. Roadmap-reserved: today's matrix runs
   * `workers: 1` (see playwright.config.ts), but once parallel workers are enabled the slot is the
   * stable identity for per-worker data namespacing and leftover-data attribution — kept so that
   * decision lands in one place rather than appearing per-spec later.
   */
  slot: number;
  /**
   * Process id, useful when correlating logs to a worker on a single machine. Roadmap-reserved for
   * the same parallel-worker rollout.
   */
  pid: number;
  /** Current retry pass (0 is the first attempt). Retries are disabled today (retries: 0); kept so flake-tracking needs no new plumbing. */
  retry: number;
}

export function getWorkerIndex(testInfo: TestInfo): QaWorker {
  return {
    index: testInfo.workerIndex,
    slot: testInfo.workerIndex + 1,
    pid: process.pid,
    retry: testInfo.retry,
  };
}
