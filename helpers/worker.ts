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
  /** 1-based parallel slot, for human-readable namespacing. */
  slot: number;
  /** Process id, useful when correlating logs to a worker on a single machine. */
  pid: number;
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
