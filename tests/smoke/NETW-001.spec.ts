/**
 * NETW-001 — network conditioning shapes traffic deterministically, only against the local harness.
 *
 * A future resilience suite needs a named, reproducible way to make the harness network slow down or
 * drop out, and that mechanism must be proven before failure evidence produced through it can be
 * trusted. The same three properties as INFRA-017 are pinned here, because both helpers have the
 * same guarded relationship to the production claim: nothing, ever, against a real environment.
 *
 *   - DETERMINISM — a named profile always means the same numbers, with a stable thumbprint, and an
 *     unknown name throws loudly;
 *   - CONFINEMENT — conditioning is refused unless the run is calibrated to the QA Lab placeholder
 *     origin, and each routed request is re-checked against it;
 *   - OBSERVABILITY — applied conditioning has observable consequences (offline aborts a navigation;
 *     a latency profile actually delays the request, and the receipt records what was applied).
 *
 * Latency is the one real-time measurement in this project, and it is guarded to match the project's
 * determinism value: the assertion is a floor with generous headroom, never a ceiling, and the
 * receipt — the record of what the handler actually did — is asserted exactly.
 */

import { test, expect } from '../../fixtures/test.ts';
import { PLACEHOLDER_ORIGIN } from '../../configuration/environments.ts';
import {
  NETWORK_PROFILES,
  applyNetworkConditioning,
  conditioningMayTarget,
  isNetworkConditioningAllowed,
  networkProfile,
  profileThumbprint,
} from '../../helpers/network-conditioning.ts';

const FOREIGN_ORIGIN = 'http://127.0.0.1:4179';
const CONFUSABLE_PORT = 'http://127.0.0.1:41730';
/** Generous floor: proves the latency wait happened on a machine slower than the profile, not one that skipped it. */
const LATENCY_FLOOR_MS = 200;
/** Timer measurements may land 1 ms below the configured delay at the scheduling boundary. */
const LATENCY_TIMER_TOLERANCE_MS = 1;

test(
  'the network profile catalogue is deterministic and loud on unknown names',
  { tag: ['@NETW-001', '@smoke', '@read-only', '@network', '@phase3'] },
  async () => {
    expect(NETWORK_PROFILES.length, 'at least one profile must exist for the catalogue to be meaningful').toBeGreaterThan(0);

    for (const profile of NETWORK_PROFILES) {
      expect(profile.name.trim()).not.toBe('');
      expect(profile.description.trim()).not.toBe('');
      expect(profile.latencyMs, `${profile.name} latency must never be negative`).toBeGreaterThanOrEqual(0);
      expect(networkProfile(profile.name)).toEqual(profile);
    }

    // Determinism: resolving the same name twice and hashing twice both produce identical values.
    const slow = networkProfile('slow-3g');
    expect(networkProfile('slow-3g')).toEqual(slow);
    expect(profileThumbprint(slow)).toBe(profileThumbprint(networkProfile('slow-3g')));

    // Distinct profiles hash distinct: a conflated identity would make evidence ambiguous.
    const thumbprints = new Set(NETWORK_PROFILES.map((profile) => profileThumbprint(profile)));
    expect(thumbprints.size, 'each profile must have its own thumbprint').toBe(NETWORK_PROFILES.length);

    // Expected profile numbers are part of the contract, so drift is a failure, not a surprise.
    expect(networkProfile('offline').offline).toBe(true);
    expect(networkProfile('slow-3g').latencyMs).toBe(400);
    expect(networkProfile('fast-3g').latencyMs).toBe(100);
    expect(networkProfile('unconditioned').latencyMs).toBe(0);

    // Loud failure: a typo must not silently drop the conditioning.
    let message = '';
    try {
      networkProfile('does-not-exist');
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('unknown network profile');
    expect(message).toContain('offline');
  },
);

test(
  'network conditioning is confined to the QA Lab placeholder origin',
  { tag: ['@NETW-001', '@smoke', '@read-only', '@network', '@phase3'] },
  async ({ page, qaConfig }) => {
    expect(isNetworkConditioningAllowed(PLACEHOLDER_ORIGIN)).toBe(true);
    expect(isNetworkConditioningAllowed(FOREIGN_ORIGIN)).toBe(false);
    expect(isNetworkConditioningAllowed('https://app.cohabit.example.invalid')).toBe(false);

    expect(conditioningMayTarget(PLACEHOLDER_ORIGIN, `${PLACEHOLDER_ORIGIN}/qa-lab-x.html`)).toBe(true);
    expect(conditioningMayTarget(PLACEHOLDER_ORIGIN, `${FOREIGN_ORIGIN}/qa-lab-x.html`)).toBe(false);
    expect(conditioningMayTarget(PLACEHOLDER_ORIGIN, `${CONFUSABLE_PORT}/qa-lab-x.html`)).toBe(false);

    let message = '';
    try {
      await applyNetworkConditioning(page, 'https://app.cohabit.example.invalid', 'slow-3g', '**/*');
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('refused');

    // The calibrated base URL of this run is the placeholder, so a route install succeeds there.
    const handle = await applyNetworkConditioning(page, qaConfig.baseUrl, 'unconditioned', '**/qa-lab-network-never-requested.html');
    expect(handle.receipt().profileName).toBe('unconditioned');
  },
);

test(
  'the offline profile aborts a navigation deterministically',
  { tag: ['@NETW-001', '@smoke', '@read-only', '@network', '@phase3'] },
  async ({ page, qaConfig }) => {
    const handle = await applyNetworkConditioning(page, qaConfig.baseUrl, 'offline', '**/qa-lab-network-offline.html');

    let navigationFailed = false;
    await page.goto('/qa-lab-network-offline.html').catch(() => {
      navigationFailed = true;
    });
    expect(navigationFailed, 'an offline-conditioned navigation throws rather than resolving').toBe(true);

    const receipt = handle.receipt();
    expect(receipt.applied, 'the handler must have routed the navigation it aborted').toBeGreaterThanOrEqual(1);
    expect(receipt.profileName).toBe('offline');
  },
);

test(
  'a latency profile actually delays the request, and the receipt records it',
  { tag: ['@NETW-001', '@smoke', '@read-only', '@network', '@phase3'] },
  async ({ page, qaConfig }) => {
    const handle = await applyNetworkConditioning(page, qaConfig.baseUrl, 'slow-3g', '**/qa-lab-network-latency.html');

    const started = Date.now();
    const response = await page.goto('/qa-lab-network-latency.html');
    const elapsed = Date.now() - started;

    expect(response, 'a conditioned-but-not-offline navigation resolves').not.toBeNull();

    const receipt = handle.receipt();
    expect(receipt.profileName).toBe('slow-3g');
    expect(receipt.applied, 'the handler must have routed the latency-shaped request').toBeGreaterThanOrEqual(1);
    expect(receipt.totalAppliedLatencyMs, 'the handler must have waited at least the profile delay minus timer tolerance').toBeGreaterThanOrEqual(
      networkProfile('slow-3g').latencyMs - LATENCY_TIMER_TOLERANCE_MS,
    );
    expect(elapsed, `the document response must arrive no sooner than the delay floor (${LATENCY_FLOOR_MS} ms)`).toBeGreaterThanOrEqual(
      LATENCY_FLOOR_MS,
    );
  },
);

test(
  'the unconditioned control keeps the harness itself inert',
  { tag: ['@NETW-001', '@smoke', '@read-only', '@network', '@phase3'] },
  async ({ page, qaConfig }) => {
    const handle = await applyNetworkConditioning(page, qaConfig.baseUrl, 'unconditioned', '**/qa-lab-network-pass-through.html');

    const response = await page.goto('/qa-lab-network-pass-through.html');
    expect(response, 'an unconditioned navigation resolves normally').not.toBeNull();

    const receipt = handle.receipt();
    expect(receipt.profileName).toBe('unconditioned');
    expect(receipt.applied, 'the control must still route the request to prove the handler saw it').toBeGreaterThanOrEqual(1);
    expect(receipt.totalAppliedLatencyMs, 'the unconditioned control must never introduce latency').toBe(0);
  },
);