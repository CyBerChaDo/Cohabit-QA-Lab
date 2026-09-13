/**
 * Environment definitions.
 *
 * A QA Lab run always targets exactly one environment, and that environment decides
 * three things: the base URL, whether mutation is permitted at all, and which
 * evidence artifacts may be collected.
 *
 * No Cohabit URL is hard-coded anywhere in this repository. Non-local environments
 * require their base URL to be supplied through the environment; a missing value is
 * a validation failure, not a silent default.
 */

export type EnvironmentName = 'local' | 'test' | 'staging' | 'beta' | 'production';

/** Production is not "a mutable environment with extra warnings" — it is a different class. */
export type SafetyClass = 'mutable' | 'production';

/** What kind of testing a run against this environment is permitted to do. */
export type TestScope = 'all' | 'read-only-health';

export interface BaseUrlSource {
  /** Environment variable that supplies the base URL. */
  envVar: string;
  /**
   * Fallback used only where a wrong value cannot reach a real system. `local` points at
   * the QA Lab's own placeholder server, never at Cohabit.
   */
  fallback: string | null;
}

export interface EnvironmentDefinition {
  name: EnvironmentName;
  safetyClass: SafetyClass;
  /** Mutation is derived from the safety class; it is never a user-toggled preference. */
  permitsMutation: boolean;
  testScope: TestScope;
  baseUrl: BaseUrlSource;
  /** Human-readable summary for the run banner. */
  summary: string;
}

/** Universal override; when set it wins for every environment. */
export const BASE_URL_OVERRIDE_ENV_VAR = 'COHABIT_BASE_URL';

/**
 * Production runs are limited to the read-only health suite, and enabling even that
 * requires this acknowledgement. It cannot unlock mutation: the catalog verifier
 * forbids any non-read-only test from being production-eligible, so there is no test
 * for such a switch to unlock.
 */
export const PRODUCTION_ACK_ENV_VAR = 'COHABIT_PRODUCTION_ACK';
export const PRODUCTION_ACK_VALUE = 'read-only-health';

/** Destructive tests (drop data, wipe state) additionally require this in mutable environments. */
export const ALLOW_DESTRUCTIVE_ENV_VAR = 'COHABIT_ALLOW_DESTRUCTIVE';

/** Optional host allowlist; mandatory for production so a typo cannot aim the suite elsewhere. */
export const ALLOWED_HOSTS_ENV_VAR = 'COHABIT_ALLOWED_HOSTS';

/** The QA Lab's own placeholder origin, used by harness smoke tests. Not Cohabit. */
export const PLACEHOLDER_ORIGIN = 'http://127.0.0.1:4173';

export const ENVIRONMENTS: Readonly<Record<EnvironmentName, EnvironmentDefinition>> = {
  local: {
    name: 'local',
    safetyClass: 'mutable',
    permitsMutation: true,
    testScope: 'all',
    baseUrl: { envVar: BASE_URL_OVERRIDE_ENV_VAR, fallback: PLACEHOLDER_ORIGIN },
    summary: 'Local development. Points at the QA Lab placeholder server unless a base URL is supplied.',
  },
  test: {
    name: 'test',
    safetyClass: 'mutable',
    permitsMutation: true,
    testScope: 'all',
    baseUrl: { envVar: BASE_URL_OVERRIDE_ENV_VAR, fallback: null },
    summary: 'Dedicated test environment. Base URL must be supplied; synthetic data only.',
  },
  staging: {
    name: 'staging',
    safetyClass: 'mutable',
    permitsMutation: true,
    testScope: 'all',
    baseUrl: { envVar: BASE_URL_OVERRIDE_ENV_VAR, fallback: null },
    summary: 'Staging. The preferred environment for rich debugging evidence.',
  },
  beta: {
    name: 'beta',
    safetyClass: 'mutable',
    permitsMutation: true,
    testScope: 'all',
    baseUrl: { envVar: BASE_URL_OVERRIDE_ENV_VAR, fallback: null },
    summary: 'Beta. Treat as production-adjacent: expect real user data to be present, so avoid destructive tests.',
  },
  production: {
    name: 'production',
    safetyClass: 'production',
    permitsMutation: false,
    testScope: 'read-only-health',
    baseUrl: { envVar: BASE_URL_OVERRIDE_ENV_VAR, fallback: null },
    summary: 'PRODUCTION. Read-only health checks only. No mutation, no rich evidence artifacts.',
  },
};

export const ENVIRONMENT_NAMES = Object.keys(ENVIRONMENTS) as EnvironmentName[];

export function isEnvironmentName(value: string): value is EnvironmentName {
  return (ENVIRONMENT_NAMES as string[]).includes(value);
}
