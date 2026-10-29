/**
 * Environment loading and validation — the ONLY module in this repository that reads
 * process.env for QA configuration.
 *
 * Tests never read the environment directly; they receive resolved values through fixtures.
 * Validation is fail-fast and names the missing or invalid key, because a silently wrong
 * target (or a silently missing one) is more dangerous than a crash.
 */

import { randomUUID } from 'node:crypto';
import {
  ALLOW_DESTRUCTIVE_ENV_VAR,
  ALLOWED_HOSTS_ENV_VAR,
  AUTH_REUSE_ENV_VAR,
  BASE_URL_OVERRIDE_ENV_VAR,
  ENVIRONMENTS,
  ENVIRONMENT_NAMES,
  PRODUCTION_ACK_ENV_VAR,
  PRODUCTION_ACK_VALUE,
  RUN_ID_ENV_VAR,
  RUN_SEED_ENV_VAR,
  TEST_ENVIRONMENT_ENV_VAR,
  isEnvironmentName,
  type EnvironmentDefinition,
  type EnvironmentName,
} from './environments.ts';
import { REAL_LOGIN_IMPLEMENTED } from '../helpers/cohabit/auth-adapter.ts';
import {
  ARTIFACT_POLICIES,
  assertPolicyCoherent,
  type ArtifactPolicy,
} from './artifacts.ts';
import type { EligibilityOptions } from './risk.ts';
import { isPlaceholderOrigin } from '../helpers/origin.ts';

// Re-exported so existing importers can keep loading it from here without change.
export { TEST_ENVIRONMENT_ENV_VAR, RUN_ID_ENV_VAR };

/**
 * Default deterministic run seed, used whenever COHABIT_QA_RUN_SEED is unset or blank so
 * that every default run of a given environment produces the same synthetic dataset.
 */
export const DEFAULT_QA_RUN_SEED = 'phase-1-5-default-run';

export interface QaConfig {
  environment: EnvironmentDefinition;
  environmentName: EnvironmentName;
  baseUrl: string;
  /** Host only — safe to log and to record in the run manifest. Credentials are stripped. */
  baseUrlHost: string;
  baseUrlSource: 'base-url-override' | 'environment-fallback';
  allowedHosts: string[] | null;
  /** Deterministic seed for the synthetic QA dataset. Blank input resolves to DEFAULT_QA_RUN_SEED. */
  runSeed: string;
  artifactPolicy: ArtifactPolicy;
  /** Whether rich evidence (trace/screenshot/console) is permitted for this environment. */
  permitsRichEvidence: boolean;
  riskOptions: EligibilityOptions;
  productionAcknowledged: boolean;
  /** Explicit opt-in to authenticated session reuse (COHABIT_AUTH_REUSE=true). No effect until the real login is implemented. */
  authReuseOptIn: boolean;
  /** Whether this looks like an automated pipeline run. Read here so specs and config files never touch process.env. */
  isCi: boolean;
  /**
   * Stable run identifier: the trimmed COHABIT_QA_RUN_ID when set, otherwise a generated
   * `${timestamp}-${pid}-${uuid}` value that stays collision-resistant across concurrent
   * processes, machines, and PID namespaces while keeping the timestamp as the
   * lexicographic prefix so run ordering remains chronological.
   */
  runId: string;
  /** Non-fatal configuration observations, surfaced in the run banner. */
  warnings: string[];
}

export class ConfigurationError extends Error {
  override readonly name = 'ConfigurationError';
}

/**
 * Strips userinfo from a URL so a base URL with embedded credentials never reaches a log,
 * report, or manifest.
 */
export function stripCredentials(rawUrl: string): { url: string; host: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ConfigurationError(`base URL is not a valid URL: ${JSON.stringify(rawUrl)}`);
  }
  if (parsed.username !== '' || parsed.password !== '') {
    parsed.username = '';
    parsed.password = '';
  }
  return { url: parsed.toString().replace(/\/$/, ''), host: parsed.host };
}

export function parseAllowedHosts(raw: string | undefined): string[] | null {
  if (raw === undefined || raw.trim() === '') return null;
  const hosts = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  return hosts.length > 0 ? hosts : null;
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): QaConfig {
  const warnings: string[] = [];

  // An unset CI variable commonly expands to an empty string rather than being absent, so empty and
  // whitespace-only values are treated as unset. Without this, a pipeline that deliberately leaves
  // TEST_ENVIRONMENT undefined would fail configuration validation instead of defaulting to local.
  const rawEnvironmentValue = source[TEST_ENVIRONMENT_ENV_VAR];
  const rawEnvironment =
    rawEnvironmentValue === undefined || rawEnvironmentValue.trim() === '' ? 'local' : rawEnvironmentValue.trim();
  if (!isEnvironmentName(rawEnvironment)) {
    throw new ConfigurationError(
      `${TEST_ENVIRONMENT_ENV_VAR} must be one of ${ENVIRONMENT_NAMES.join(' | ')}; received ${JSON.stringify(rawEnvironment)}`,
    );
  }
  const environment = ENVIRONMENTS[rawEnvironment];

  // --- Production: acknowledgement, explicit URL, and a host allowlist are all mandatory.
  const ackValue = source[PRODUCTION_ACK_ENV_VAR];
  const productionAcknowledged = ackValue === PRODUCTION_ACK_VALUE;
  if (environment.safetyClass === 'production') {
    if (!productionAcknowledged) {
      throw new ConfigurationError(
        `refusing to target production without ${PRODUCTION_ACK_ENV_VAR}=${PRODUCTION_ACK_VALUE}. ` +
          'Production runs are limited to the read-only health suite; automated tests never mutate production.',
      );
    }
  } else if (ackValue !== undefined && ackValue !== '') {
    warnings.push(
      `${PRODUCTION_ACK_ENV_VAR} is set but the target environment is "${environment.name}"; it has no effect here and no effect anywhere mutation is concerned.`,
    );
  }

  // --- Base URL: override wins; otherwise the environment's documented fallback.
  const override = source[BASE_URL_OVERRIDE_ENV_VAR];
  let rawBaseUrl: string;
  let baseUrlSource: QaConfig['baseUrlSource'];
  if (override !== undefined && override.trim() !== '') {
    rawBaseUrl = override.trim();
    baseUrlSource = 'base-url-override';
  } else if (environment.baseUrl.fallback !== null) {
    rawBaseUrl = environment.baseUrl.fallback;
    baseUrlSource = 'environment-fallback';
    warnings.push(
      `no ${BASE_URL_OVERRIDE_ENV_VAR} supplied; using the ${environment.name} fallback ${rawBaseUrl} (the QA Lab placeholder server, not Cohabit)`,
    );
  } else {
    throw new ConfigurationError(
      `environment "${environment.name}" requires ${BASE_URL_OVERRIDE_ENV_VAR} to be set; no URL is hard-coded for it`,
    );
  }
  const { url: baseUrl, host: baseUrlHost } = stripCredentials(rawBaseUrl);

  // --- Host allowlist: mandatory for every non-local environment and for any local run
  //     aimed at a non-placeholder host, fail-closed. Only `local` targeted at the QA Lab
  //     placeholder origin tolerates a missing or mismatching allowlist (a wrong value at that
  //     origin cannot reach a real system), and even then it reports the mismatch as a warning.
  const localPlaceholderTarget = environment.name === 'local' && isPlaceholderOrigin(baseUrl);
  const allowedHosts = parseAllowedHosts(source[ALLOWED_HOSTS_ENV_VAR]);
  if (allowedHosts === null) {
    if (!localPlaceholderTarget) {
      throw new ConfigurationError(
        `environment "${environment.name}" requires ${ALLOWED_HOSTS_ENV_VAR} (comma-separated) so a mistyped base URL cannot aim the suite at an unintended host`,
      );
    }
  } else if (!allowedHosts.includes(baseUrlHost)) {
    if (!localPlaceholderTarget) {
      throw new ConfigurationError(
        `base URL host ${baseUrlHost} is not in ${ALLOWED_HOSTS_ENV_VAR} (${allowedHosts.join(', ')})`,
      );
    }
    warnings.push(`base URL host ${baseUrlHost} is not in ${ALLOWED_HOSTS_ENV_VAR} (${allowedHosts.join(', ')})`);
  }

  // --- Deterministic run seed: blank/absent resolves to the documented default.
  const rawRunSeed = source[RUN_SEED_ENV_VAR];
  const runSeed = rawRunSeed === undefined || rawRunSeed.trim() === '' ? DEFAULT_QA_RUN_SEED : rawRunSeed.trim();
  const rawRunId = source[RUN_ID_ENV_VAR];
  // Explicit override wins; the generated fallback keeps the timestamp first so lexicographic
  // run ordering stays chronological, then PID and a UUID so concurrent runs on the same host,
  // across machines, or inside recycled PID namespaces cannot collide. Never written back to
  // process.env: generation happens here, once, per configuration load.
  const runId =
    rawRunId !== undefined && rawRunId.trim() !== ''
      ? rawRunId.trim()
      : `${new Date().toISOString().replace(/[-:.TZ]/g, '')}-${process.pid}-${randomUUID()}`;

  // --- Artifact policy follows the safety class, and is validated for coherence.
  const permitsRichEvidence = environment.safetyClass === 'mutable';
  const artifactPolicy = permitsRichEvidence ? ARTIFACT_POLICIES.rich : ARTIFACT_POLICIES.restricted;
  assertPolicyCoherent(artifactPolicy, permitsRichEvidence);

  // --- Destructive opt-in is meaningless in production and must never appear to work there.
  const allowDestructive = source[ALLOW_DESTRUCTIVE_ENV_VAR] === 'true';
  if (allowDestructive && !permitsRichEvidence) {
    warnings.push(
      `${ALLOW_DESTRUCTIVE_ENV_VAR} is set, but destructive tests are never eligible in production; the flag cannot change that.`,
    );
  }
  if (allowDestructive && environment.name === 'beta') {
    warnings.push('destructive tests are enabled for beta, which may contain real user data — reconsider this.');
  }
  if (environment.name === 'beta') {
    warnings.push('beta is production-adjacent: avoid destructive tests and treat all data as real.');
  }

  // --- Auth reuse is an explicit future opt-in, never implied by the non-local environment.
  const authReuseRaw = source[AUTH_REUSE_ENV_VAR];
  const authReuseOptIn = authReuseRaw === 'true';
  if (authReuseRaw !== undefined && authReuseRaw.trim() !== '') {
    if (!authReuseOptIn) {
      warnings.push(
        `${AUTH_REUSE_ENV_VAR} must be exactly "true" to count as an opt-in; found ${JSON.stringify(authReuseRaw)} — treated as unset.`,
      );
    } else if (environment.name === 'local') {
      warnings.push(
        `${AUTH_REUSE_ENV_VAR} is set, but "local" already uses placeholder session reuse unconditionally; the flag is a no-op here.`,
      );
    } else if (!REAL_LOGIN_IMPLEMENTED) {
      warnings.push(
        `${AUTH_REUSE_ENV_VAR} is set, but session reuse is unavailable for "${environment.name}": the real Cohabit login flow ` +
          'has not been supplied (REAL_LOGIN_IMPLEMENTED is false in helpers/cohabit/auth-adapter.ts).',
      );
    }
  }

  return {
    environment,
    environmentName: environment.name,
    isCi: source.CI !== undefined && source.CI !== '' && source.CI !== 'false',
    baseUrl,
    baseUrlHost,
    baseUrlSource,
    allowedHosts,
    runSeed,
    artifactPolicy,
    permitsRichEvidence,
    riskOptions: { allowDestructive },
    productionAcknowledged,
    authReuseOptIn,
    runId,
    warnings,
  };
}

/**
 * Resolved configuration for this process. Importing this module outside a configured
 * context throws — which is the intended fail-fast behaviour.
 */
export const qaConfig: QaConfig = loadConfig();
