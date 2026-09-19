/**
 * Structural origin identity.
 *
 * Same-origin is scheme + host + port, never a string prefix. A port count like
 * "http://127.0.0.1:41730" begins with the QA Lab placeholder origin text
 * ("http://127.0.0.1:4173") but is a different origin — and a `startsWith` check would
 * silently accept it. This predicate is the single place that encodes that distinction,
 * shared by the config layer (which decides whether the run aims at the repo's own
 * placeholder server at all) and pinned by test.
 */

import { PLACEHOLDER_ORIGIN } from '../configuration/environments.ts';

/** True when both URLs resolve to the same origin (scheme, host and port). */
export function sameOrigin(expected: string, actual: string): boolean {
  return new URL(expected).origin === new URL(actual).origin;
}

/** True when the URL resolves to the QA Lab's own placeholder origin, exactly. */
export function isPlaceholderOrigin(url: string): boolean {
  return sameOrigin(url, PLACEHOLDER_ORIGIN);
}