/**
 * Web server configuration decision — the only module that decides how (and whether)
 * the QA Lab owns and starts a target web server.
 *
 * The QA Lab's own placeholder server is never reused. Playwright's webServer readiness
 * gate is a bare HTTP status probe of `url`: it proves only that *a* server answers on
 * the port, never that the answering process is this repository's placeholder. When reuse
 * was allowed outside CI, any existing listener on 127.0.0.1:4173 — a stale placeholder
 * from an older checkout, a leftover dev server, an unrelated service — was silently
 * adopted, and the run measured, and reported green against, a target that was not the
 * harness. Reuse is therefore always forbidden here: a pre-existing process on the port
 * fails loudly at startup (EADDRINUSE) instead of being measured.
 */

import { PLACEHOLDER_ORIGIN } from './environments.ts';
import type { QaConfig } from './env.ts';
import { isPlaceholderOrigin } from '../helpers/origin.ts';

export interface PlaceholderServerConfig {
  command: string;
  url: string;
  reuseExistingServer: boolean;
  timeout: number;
  stdout: 'ignore';
  stderr: 'pipe';
}

/**
 * The server configuration for a run, or undefined when the run does not aim at the
 * placeholder origin. Real Cohabit targets never get this server, started or adopted.
 */
export function placeholderServerFor(config: Pick<QaConfig, 'baseUrl'>): PlaceholderServerConfig | undefined {
  if (!isPlaceholderOrigin(config.baseUrl)) return undefined;
  return {
    command: 'node scripts/serve-local-placeholder.ts',
    url: PLACEHOLDER_ORIGIN,
    reuseExistingServer: false,
    timeout: 30_000,
    stdout: 'ignore',
    stderr: 'pipe',
  };
}