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

/** Selects the target environment (local | test | staging | beta | production). */
export const TEST_ENVIRONMENT_ENV_VAR = 'TEST_ENVIRONMENT';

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

/** Host allowlist; mandatory for every non-local environment so a typo cannot aim the suite elsewhere. */
export const ALLOWED_HOSTS_ENV_VAR = 'COHABIT_ALLOWED_HOSTS';

/**
 * Deterministic run seed. Overrides the default QA dataset seed so that a run is
 * reproducibility bounded: the same seed in the same environment yields the same
 * synthetic dataset shape. Read and validated in configuration/env.ts.
 */
export const RUN_SEED_ENV_VAR = 'COHABIT_QA_RUN_SEED';

/**
 * Stable run identifier. When set, the run uses this trimmed value; otherwise one is
 * generated as `${timestamp}-${pid}-${uuid}`, keeping the timestamp as the lexicographic
 * prefix so run ordering stays chronological while PID plus UUID keep concurrent runs
 * collision-resistant across processes, machines, and PID namespaces. Read by the
 * manifest builder.
 */
export const RUN_ID_ENV_VAR = 'COHABIT_QA_RUN_ID';

/**
 * Future opt-in before authenticated session reuse is offered to any non-local environment.
 *
 * Today it can never unlock anything: the real Cohabit login flow has not been supplied, so
 * `local` (placeholder session plumbing) does not need it and every other environment refuses it
 * regardless. It exists so that the day a real flow is implemented the switch is already an
 * explicit, validated decision rather than a new behaviour appearing silently. Read and validated
 * in configuration/env.ts.
 */
export const AUTH_REUSE_ENV_VAR = 'COHABIT_AUTH_REUSE';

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
