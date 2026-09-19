/**
 * INFRA-013 — production-safety invariant enforces productionSafe for read-only entries.
 *
 * The catalog verifier and runtime guard enforce that a read-only test declared
 * for production must have productionSafe=true, and a productionSafe=true entry
 * must declare production in its environments. This invariant prevents
 * inconsistent catalog declarations that would allow unsafe tests into production.
 *
 * Pure logic — no browser fixtures needed, like DATA-001.
 */

import { test, expect } from '../../fixtures/test.ts';
import { TEST_CATALOG } from '../../test-cases/index.ts';
import { isAutomated } from '../../test-cases/types.ts';
import { ConfigurationError, loadConfig, TEST_ENVIRONMENT_ENV_VAR } from '../../configuration/env.ts';
import {
  ALLOWED_HOSTS_ENV_VAR,
  BASE_URL_OVERRIDE_ENV_VAR,
  PLACEHOLDER_ORIGIN,
  PRODUCTION_ACK_ENV_VAR,
  PRODUCTION_ACK_VALUE,
} from '../../configuration/environments.ts';
import { buildRunPlan } from '../../configuration/plan.ts';
import { placeholderServerFor } from '../../configuration/web-server.ts';

test(
  'production-safety invariant: productionSafe for read-only entries in production',
  { tag: ['@INFRA-013', '@smoke', '@read-only', '@reporting', '@phase15'] },
  async () => {
    // Forward direction: read-only + production in environments => productionSafe=true
    for (const entry of TEST_CATALOG.filter(isAutomated)) {
      const hasProduction = entry.environments.includes('production');
      const isReadOnly = entry.riskClass === 'read-only';
      const isNoSideEffect = entry.expectedSideEffects === 'none';
      const isProductionSafe = entry.productionSafe === true;

      if (hasProduction && isReadOnly && isNoSideEffect) {
        expect(isProductionSafe).toBe(true);
      }
    }

    // Reverse direction: productionSafe=true => declares production in environments
    for (const entry of TEST_CATALOG.filter(isAutomated)) {
      if (entry.productionSafe === true) {
        expect(entry.environments.includes('production')).toBe(true);
      }
    }

    // Verify the current catalog satisfies the invariant
    const violations = TEST_CATALOG.filter(
      (e) =>
        isAutomated(e) &&
        e.environments.includes('production') &&
        e.riskClass === 'read-only' &&
        e.expectedSideEffects === 'none' &&
        e.productionSafe !== true,
    );
    expect(violations).toHaveLength(0);
  },
);

test(
  'production run plan contains exactly the read-only health suite and nothing else',
  { tag: ['@INFRA-013', '@smoke', '@read-only', '@reporting', '@phase15'] },
  async () => {
    const productionEnv: NodeJS.ProcessEnv = {
      [TEST_ENVIRONMENT_ENV_VAR]: 'production',
      [BASE_URL_OVERRIDE_ENV_VAR]: 'http://127.0.0.1:4173',
      [ALLOWED_HOSTS_ENV_VAR]: '127.0.0.1:4173',
      [PRODUCTION_ACK_ENV_VAR]: PRODUCTION_ACK_VALUE,
    };
    const config = loadConfig(productionEnv);
    const plan = buildRunPlan(config, TEST_CATALOG);

    const plannedIds = plan.planned.map((entry) => entry.testCase.id).sort();
    expect(plannedIds).toEqual(['HEALTH-001', 'HEALTH-002', 'HEALTH-003']);

    // Members of the health suite are only there because they are productionSafe; a read-only
    // check that is merely automation must be excluded by policy and its refusal must be explicit.
    expect(plan.planned.every((entry) => entry.testCase.productionSafe)).toBe(true);

    const secEntry = TEST_CATALOG.find((entry) => entry.id === 'SEC-001');
    expect(secEntry, 'SEC-001 must remain in the catalog for the regression pin').toBeDefined();
    const secPlan = plan.excludedByPolicy.find((entry) => entry.testCase.id === 'SEC-001');
    expect(secPlan, 'SEC-001 must be excluded from the production plan, not silently absent').toBeDefined();
    expect(secPlan?.decision.eligible).toBe(false);
    expect(secPlan?.decision.reason).toContain('productionSafe');
  },
);

test(
  'placeholder target forbids existing-server reuse on its port',
  { tag: ['@INFRA-013', '@smoke', '@read-only', '@reporting', '@phase15'] },
  async () => {
    const placeholderConfig = loadConfig({
      [TEST_ENVIRONMENT_ENV_VAR]: 'local',
      [BASE_URL_OVERRIDE_ENV_VAR]: PLACEHOLDER_ORIGIN,
    });
    const server = placeholderServerFor(placeholderConfig);
    expect(server, 'the placeholder target must be served by the repo-owned placeholder server').not.toBeNull();
    expect(server?.url).toBe(PLACEHOLDER_ORIGIN);
    // Playwright's readiness gate proves only that *a* server answers the URL, never that it is the
    // harness placeholder. Anything else already occupying the port must fail loudly, never be adopted.
    expect(server?.reuseExistingServer).toBe(false);
  },
);

test(
  'a non-placeholder target configures no placeholder webServer',
  { tag: ['@INFRA-013', '@smoke', '@read-only', '@reporting', '@phase15'] },
  async () => {
    // "target.example.test" stands in for a real external target. The decision must depend only on
    // whether the aimed-at origin is the placeholder origin, never on which external system it is.
    const realTargetConfig = loadConfig({
      [TEST_ENVIRONMENT_ENV_VAR]: 'test',
      [BASE_URL_OVERRIDE_ENV_VAR]: 'https://target.example.test',
      [ALLOWED_HOSTS_ENV_VAR]: 'target.example.test',
    });
    expect(placeholderServerFor(realTargetConfig)).toBeUndefined();
  },
);

test(
  'local host-allowlist exemption applies only at the QA Lab placeholder origin',
  { tag: ['@INFRA-013', '@smoke', '@read-only', '@reporting', '@phase15'] },
  async () => {
    // Preserved contract: local aimed at the repo-owned placeholder origin still tolerates a missing
    // allowlist and a mismatched one (reported as a warning), exactly as before.
    const placeholderTarget: NodeJS.ProcessEnv = {
      [TEST_ENVIRONMENT_ENV_VAR]: 'local',
      [BASE_URL_OVERRIDE_ENV_VAR]: PLACEHOLDER_ORIGIN,
    };
    expect(loadConfig(placeholderTarget).allowedHosts).toBeNull();
    const placeholderMismatch = loadConfig({
      ...placeholderTarget,
      [ALLOWED_HOSTS_ENV_VAR]: 'somewhere-else.example',
    });
    expect(placeholderMismatch.allowedHosts).toEqual(['somewhere-else.example']);
    expect(placeholderMismatch.warnings.some((warning) => warning.includes('not in'))).toBe(true);

    // Narrowed contract: local aimed at a real, non-placeholder host cannot bypass the allowlist.
    // "target.example.test" stands in for a real external target; "local" must not relax the guard there.
    const foreignTarget: NodeJS.ProcessEnv = {
      [TEST_ENVIRONMENT_ENV_VAR]: 'local',
      [BASE_URL_OVERRIDE_ENV_VAR]: 'https://target.example.test',
    };
    expect(() => loadConfig(foreignTarget), 'missing allowlist outside the placeholder must refuse').toThrow(
      ConfigurationError,
    );
    expect(
      () => loadConfig({ ...foreignTarget, [ALLOWED_HOSTS_ENV_VAR]: 'somewhere-else.example' }),
      'mismatched allowlist outside the placeholder must refuse',
    ).toThrow(ConfigurationError);

    // An explicit matching allowlist makes the foreign host a permitted target under local too.
    const foreignMatched = loadConfig({ ...foreignTarget, [ALLOWED_HOSTS_ENV_VAR]: 'target.example.test' });
    expect(foreignMatched.allowedHosts).toEqual(['target.example.test']);
  },
);