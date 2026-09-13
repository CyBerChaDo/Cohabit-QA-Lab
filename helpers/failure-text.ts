/**
 * Failure text classification.
 *
 * A policy violation (a test that should never have been eligible against this environment
 * reaching execution) is not an ordinary product failure. It means the guard failed, and it
 * must be visible in the run summary as its own category rather than blended into the failure
 * count. Recognising it from failure text keeps the reporter independent of Playwright internals.
 */

export const POLICY_VIOLATION_MARKER = 'POLICY VIOLATION';
export const POLICY_VIOLATION_ERROR_NAME = 'PolicyViolationError';

/**
 * Returns the matched marker when the text describes a policy violation, otherwise null.
 * Deliberately matches only the explicit markers, so ordinary product failures are never
 * misreported as policy problems.
 */
export function policyViolationSummary(failureText: string): string | null {
  if (failureText.includes(POLICY_VIOLATION_MARKER)) return POLICY_VIOLATION_MARKER;
  if (failureText.includes(POLICY_VIOLATION_ERROR_NAME)) return POLICY_VIOLATION_ERROR_NAME;
  return null;
}
