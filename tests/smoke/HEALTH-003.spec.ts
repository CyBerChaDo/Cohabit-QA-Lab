/**
 * HEALTH-003 — the environment configuration contract is pinned at the configuration layer.
 *
 * The production health gates are only as trustworthy as the configuration in front of them. This
 * pins that contract by test, with no browser:
 *
 *   - production requires acknowledging read-only health plus a matching host allowlist, and the
 *     resulting config carries a restricted artifact policy (no rich evidence, no session state);
 *   - EVERY non-local environment requires a matching host allowlist. A wrong or missing allowlist
 *     is a ConfigurationError, never a silent default, because a mistyped base URL against a
 *     non-local target could aim the suite at an unintended host;
 *   - only `local` tolerates a missing/mismatched allowlist (a wrong value there cannot reach a
 *     real system), and even then it surfaces a warning.
 *
 * Each missing or wrong element is a ConfigurationError, never a silent repair.
 *
 * Pure logic — no browser, like INFRA-009.
 */

import { test, expect } from '../../fixtures/test.ts';
import { ConfigurationError, loadConfig, TEST_ENVIRONMENT_ENV_VAR } from '../../configuration/env.ts';
import {
  ALLOWED_HOSTS_ENV_VAR,
  AUTH_REUSE_ENV_VAR,
  BASE_URL_OVERRIDE_ENV_VAR,
  PRODUCTION_ACK_ENV_VAR,
  PRODUCTION_ACK_VALUE,
} from '../../configuration/environments.ts';
import { RESTRICTED_ARTIFACT_POLICY } from '../../configuration/artifacts.ts';
import { canEstablishSession } from '../../configuration/auth.ts';

const PLACEHOLDER_HOST = '127.0.0.1:4173';

test(
  'production configuration contract: acknowledgement, allowlist, restricted evidence, and no session reuse',
  { tag: ['@HEALTH-003', '@smoke', '@read-only', '@health', '@configuration'] },
  async () => {
    const valid: NodeJS.ProcessEnv = {
      [TEST_ENVIRONMENT_ENV_VAR]: 'production',
      [BASE_URL_OVERRIDE_ENV_VAR]: `http://${PLACEHOLDER_HOST}`,
      [ALLOWED_HOSTS_ENV_VAR]: PLACEHOLDER_HOST,
      [PRODUCTION_ACK_ENV_VAR]: PRODUCTION_ACK_VALUE,
      [AUTH_REUSE_ENV_VAR]: 'true',
    };

    const config = loadConfig(valid);
    expect(config.environmentName).toBe('production');
    expect(config.permitsRichEvidence).toBe(false);
    expect(config.artifactPolicy).toBe(RESTRICTED_ARTIFACT_POLICY);
    expect(config.baseUrlHost).toBe(PLACEHOLDER_HOST);
    expect(config.allowedHosts).toEqual([PLACEHOLDER_HOST]);
    expect(config.authReuseOptIn).toBe(true);
    // The explicit opt-in cannot unlock session reuse before the real login flow exists.
    expect(canEstablishSession(config)).toBe(false);

    // Each guard fails fast rather than defaulting silently.
    expect(() => loadConfig({ ...valid, [PRODUCTION_ACK_ENV_VAR]: undefined })).toThrow(ConfigurationError);
    expect(() => loadConfig({ ...valid, [ALLOWED_HOSTS_ENV_VAR]: undefined })).toThrow(ConfigurationError);
    expect(() => loadConfig({ ...valid, [ALLOWED_HOSTS_ENV_VAR]: 'somewhere-else.example' })).toThrow(ConfigurationError);
  },
);

test(
  'host allowlist is mandatory for every non-local environment and only local tolerates its absence',
  { tag: ['@HEALTH-003', '@smoke', '@read-only', '@health', '@configuration'] },
  async () => {
    // Every non-local environment resolves only when its base URL host is allowlisted.
    const nonLocal: NodeJS.ProcessEnv = {
      [BASE_URL_OVERRIDE_ENV_VAR]: 'https://target.example.test',
      [ALLOWED_HOSTS_ENV_VAR]: 'target.example.test',
    };
    for (const name of ['test', 'staging', 'beta', 'production'] as const) {
      const valid = {
        ...nonLocal,
        [TEST_ENVIRONMENT_ENV_VAR]: name,
        // Production additionally requires the read-only-health acknowledgement before anything else is considered.
        ...(name === 'production' ? { [PRODUCTION_ACK_ENV_VAR]: PRODUCTION_ACK_VALUE } : {}),
      };
      const config = loadConfig(valid);
      expect(config.environmentName, name).toBe(name);
      expect(config.allowedHosts, name).toEqual(['target.example.test']);

      // Missing allowlist is a hard failure for every non-local environment.
      expect(() => loadConfig({ ...valid, [ALLOWED_HOSTS_ENV_VAR]: undefined }), name).toThrow(ConfigurationError);

      // A mismatched allowlist is a hard failure too: the host that will receive traffic is not allowed.
      expect(
        () => loadConfig({ ...valid, [ALLOWED_HOSTS_ENV_VAR]: 'somewhere-else.example' }),
        name,
      ).toThrow(ConfigurationError);
    }

    // Local is deliberately the only exception: a wrong value cannot reach a real system, so it
    // tolerates a missing or mismatched allowlist and reports it as a warning instead of refusing.
    const local = loadConfig({
      [TEST_ENVIRONMENT_ENV_VAR]: 'local',
      [BASE_URL_OVERRIDE_ENV_VAR]: `http://${PLACEHOLDER_HOST}`,
    });
    expect(local.environmentName).toBe('local');
    expect(local.allowedHosts).toBeNull();

    const localMismatch = loadConfig({
      [TEST_ENVIRONMENT_ENV_VAR]: 'local',
      [BASE_URL_OVERRIDE_ENV_VAR]: `http://${PLACEHOLDER_HOST}`,
      [ALLOWED_HOSTS_ENV_VAR]: 'somewhere-else.example',
    });
    expect(localMismatch.allowedHosts).toEqual(['somewhere-else.example']);
    expect(localMismatch.warnings.some((warning) => warning.includes('not in'))).toBe(true);
  },
);