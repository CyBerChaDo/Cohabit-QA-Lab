/**
 * Permanently retired test IDs.
 *
 * Test IDs are identities, not labels. Regression history, triage notes and (later) trend
 * charts all reference them, so an ID that once meant something must never be recycled to mean
 * something else — that would silently rewrite history and make past results misleading.
 *
 * When a test is retired, its ID is appended here and its catalog entry keeps
 * `status: 'retired'`. scripts/verify-catalog.ts enforces both directions: every retired entry
 * must appear in this list, and no live entry may use an ID from it.
 */

export const RETIRED_TEST_IDS: readonly string[] = [
  // Intentionally empty. Format:
  // 'AUTH-004', // retired 2026-09-13 — superseded by AUTH-011; role model changed.
];

export function isRetiredId(id: string): boolean {
  return RETIRED_TEST_IDS.includes(id);
}
