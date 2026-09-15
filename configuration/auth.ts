/**
 * Authentication configuration.
 *
 * WHY THIS EXISTS BEFORE A REAL LOGIN DOES
 *
 * Cohabit's sign-in flow has not been supplied: its URL, form structure or API, its role model, and
 * how synthetic test accounts are provisioned are all unknown. Guessing any of them would fabricate a
 * contract, and the project rule is explicit that we do not invent Cohabit behaviour.
 *
 * What can be built honestly right now is the *mechanism*: a Playwright setup project that produces a
 * storage state which dependent projects deliberately opt into. That plumbing is real, and it is
 * verified on this repository's own placeholder page rather than by pretending to log into something.
 * The moment real credentials and a login flow exist, exactly one function changes — see
 * `helpers/cohabit/auth-adapter.ts`.
 *
 * REUSE IS DELIBERATE, NEVER AMBIENT
 *
 * Authorisation state is credential-equivalent (artifact class A3). It is therefore never applied to
 * tests by default: only projects that explicitly depend on the setup project receive the storage
 * state. The default browser projects keep clean contexts, so per-test isolation stays intact, and a
 * test proving session reuse exists alongside a test proving the default project does *not* inherit
 * that session.
 */

import type { QaConfig } from './env.ts';
import { ConfigurationError } from './env.ts';
import { REAL_LOGIN_IMPLEMENTED } from '../helpers/cohabit/auth-adapter.ts';
import type { EnvironmentName } from './environments.ts';

/** Setup project that establishes session state. Produces no test cases. */
export const AUTH_SETUP_PROJECT = 'auth-setup';

/** Suffix distinguishing an authenticated execution variant from its plain matrix counterpart. */
export const AUTH_REUSE_PROJECT_SUFFIX = '-authenticated';

/** Where the setup project writes storage state. Gitignored, and classified A3-secret. */
export const AUTH_STATE_DIR = 'artifacts/.auth';

export function storageStatePath(environmentName: string): string {
  return `${AUTH_STATE_DIR}/${environmentName}.storageState.json`;
}

/**
 * Storage state is credential-equivalent, so the artifact policy forbids it wherever real user data
 * exists. This mirrors `configuration/artifacts.ts` rather than restating it loosely.
 */
export function assertStorageStateAllowed(config: QaConfig): void {
  if (config.artifactPolicy.storageState === 'forbidden') {
    throw new ConfigurationError(
      `storage state may not be created for environment "${config.environmentName}": the artifact policy ` +
        `(${config.artifactPolicy.name}) forbids credential-equivalent evidence there`,
    );
  }
}

/**
 * Whether the auth-reuse plumbing is offered for a target environment.
 *
 * `local` always is: it points at the QA Lab's own placeholder server, so the session state is
 * harness-owned placeholder plumbing rather than authentication. Every other environment needs the
 * real Cohabit login flow, and that flow only counts once it is implemented
 * (REAL_LOGIN_IMPLEMENTED) AND the operator has opted in via COHABIT_AUTH_REUSE=true. An explicit
 * opt-in still cannot unlock a non-local environment today, because the implementation does not
 * exist; refusing loudly is the point. The whole contract is pinned by INFRA-009.
 */
export function isAuthReuseAvailable(environmentName: EnvironmentName, authReuseOptIn: boolean): boolean {
  if (environmentName === 'local') return true;
  return authReuseOptIn && REAL_LOGIN_IMPLEMENTED;
}

/** Whether the setup project can establish a session for the current target. */
export function canEstablishSession(config: QaConfig): boolean {
  return isAuthReuseAvailable(config.environmentName, config.authReuseOptIn);
}
