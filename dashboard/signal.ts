/**
 * Phase 18.3 (F7) — the fail-closed signal envelope.
 *
 * Every Quality Intelligence signal used to collapse to `null` when it could not be resolved, which
 * made three different situations look identical to the dashboard: a healthy signal with no
 * evidence behind it, a store that has simply never been seeded, and a store that exists but is
 * corrupt. Those cases deserve different words, because only one of them is a fault.
 *
 * The envelope separates them with one discriminant:
 *
 *   - `ok(data)`        — the signal resolved. Its content may legitimately be empty.
 *   - `unseeded()`      — there is no evidence because none was ever recorded. NOT a fault. An
 *                         absent `cluster-index.json` is a clean checkout, not a broken store.
 *   - `failed(error)`   — evidence exists but could not be read: corrupt, malformed, or
 *                         unreadable. This IS a fault, and the message names the artifact.
 *
 * Both failure arms satisfy the contract `{ available: false, error, data: null }`. They differ
 * only in whether `error` carries a reason, so no reader can mistake a corrupt artifact for one
 * that was never written.
 *
 * Properties:
 * - Pure and dependency-free: no I/O, no clock, no randomness. Two runs over the same evidence
 *   produce identical envelopes.
 * - Total: every arm carries all four keys, so consumers never branch on a missing property and
 *   never have to distinguish `undefined` from `null`.
 * - Read-only: constructing an envelope never touches a store.
 */

/**
 * The three states a signal can be in.
 *
 * `available` is true only when the signal resolved. `unseeded` is true only when the absence of
 * evidence is expected rather than a failure. Exactly one of `available` and `unseeded` is false on
 * any given arm, and `error` is non-null if and only if the signal actually failed.
 */
export type Signal<T> =
  | { available: true; unseeded: false; error: null; data: T }
  | { available: false; unseeded: true; error: null; data: null }
  | { available: false; unseeded: false; error: string; data: null };

/** A resolved signal. An empty array or zero count is a valid `T` — it is not a failure. */
export function ok<T>(data: T): Signal<T> {
  return { available: true, unseeded: false, error: null, data };
}

/**
 * No evidence exists yet. Deliberately carries no error text: a fresh checkout has nothing wrong
 * with it, and labelling it "corrupt" would be a lie the operator cannot act on.
 */
export function unseeded<T>(): Signal<T> {
  return { available: false, unseeded: true, error: null, data: null };
}

/**
 * Evidence exists but could not be resolved. `error` should name the artifact that failed so the
 * message is actionable without a stack trace.
 */
export function failed<T>(error: string): Signal<T> {
  return { available: false, unseeded: false, error, data: null };
}