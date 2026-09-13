/**
 * Environment loading and validation — the ONLY module in this repository that reads
 * process.env for QA configuration.
 *
 * Tests never read the environment directly; they receive resolved values through fixtures.
 * Validation is fail-fast and names the missing or invalid key, because a silently wrong
 * target (or a silently missing one) is more dangerous than a crash.
 */

import {
  ALLOW_DESTRUCTIVE_ENV_VAR,
  ALLOWED_HOSTS_ENV_VAR,
  BASE_URL_OVERRIDE_ENV_VAR,
  ENVIRONMENTS,
  ENVIRONMENT_NAMES,
  PRODUCTION_ACK_ENV_VAR,
  PRODUCTION_ACK_VALUE,
  isEnvironmentName,
  type EnvironmentDefinition,
  type EnvironmentName,
} from './environments.ts';
import {
  ARTIFACT_POLICIES,
  assertPolicyCoherent,
  type ArtifactPolicy,
} from './artifacts.ts';
import type { EligibilityOptions } from './risk.ts';

export const TEST_ENVIRONMENT_ENV_VAR = 'TEST_ENVIRONMENT';

export interface QaConfig {
  environment: EnvironmentDefinition;
  environmentName: EnvironmentName;
  baseUrl: string;
  /** Host only — safe to log and to record in the run manifest. Credentials are stripped. */
  baseUrlHost: string;
  baseUrlSource: 'base-url-override' | 'environment-fallback';
  allowedHosts: string[] | null;
  artifactPolicy: ArtifactPolicy;
  /** Whether rich evidence (trace/screenshot/console) is permitted for this environment. */
  permitsRichEvidence: boolean;
  riskOptions: EligibilityOptions;
  productionAcknowledged: boolean;
  /** Whether this looks like an automated pipeline run. Read here so specs and config files never touch process.env. */
  isCi: boolean;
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

function parseAllowedHosts(raw: string | undefined): string[] | null {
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

  // --- Host allowlist: mandatory for production, optional otherwise.
  const allowedHosts = parseAllowedHosts(source[ALLOWED_HOSTS_ENV_VAR]);
  if (environment.safetyClass === 'production') {
    if (allowedHosts === null) {
      throw new ConfigurationError(
        `production requires ${ALLOWED_HOSTS_ENV_VAR} (comma-separated) so a mistyped base URL cannot aim the suite at an unintended host`,
      );
    }
    if (!allowedHosts.includes(baseUrlHost)) {
      throw new ConfigurationError(
        `base URL host ${baseUrlHost} is not in ${ALLOWED_HOSTS_ENV_VAR} (${allowedHosts.join(', ')})`,
      );
    }
  } else if (allowedHosts !== null && !allowedHosts.includes(baseUrlHost)) {
    warnings.push(`base URL host ${baseUrlHost} is not in ${ALLOWED_HOSTS_ENV_VAR} (${allowedHosts.join(', ')})`);
  }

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

  return {
    environment,
    environmentName: environment.name,
    isCi: source.CI !== undefined && source.CI !== '' && source.CI !== 'false',
    baseUrl,
    baseUrlHost,
    baseUrlSource,
    allowedHosts,
    artifactPolicy,
    permitsRichEvidence,
    riskOptions: { allowDestructive },
    productionAcknowledged,
    warnings,
  };
}

/**
 * Resolved configuration for this process. Importing this module outside a configured
 * context throws — which is the intended fail-fast behaviour.
 */
export const qaConfig: QaConfig = loadConfig();
