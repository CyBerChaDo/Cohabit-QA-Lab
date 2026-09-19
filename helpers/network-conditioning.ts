/**
 * Deterministic network conditioning, confined to the QA Lab's own harness.
 *
 * Where fault-injection (helpers/fault-injection.ts) makes a request fail, conditioning shapes HOW
 * traffic behaves: link latency, throughput or outright unavailability. It exists so a future
 * suite can answer "does the product survive a degraded link" with a named, reproducible profile
 * instead of a shared belief about what "slow" means.
 *
 * The same confinement discipline as fault injection applies, for the same reason: a conditioning
 * route must never be aimed at a real environment, so the calibrated origin is checked when the
 * route is installed AND per request. Determinism is identical too: a named profile always means the
 * same numbers, and the receipt records what was actually applied so evidence cites the mechanism.
 *
 * Latency is realisation-dependent: the environment decides how close to the requested delay it
 * lands. The *contract* is that every matched request is routed through the named profile and that
 * the applied delay is at least what the profile declares as its floor — never silently skipped.
 */

import type { Page, Route } from '@playwright/test';
import { isPlaceholderOrigin, sameOrigin } from './origin.ts';

export type NetworkProfileName = 'offline' | 'slow-3g' | 'fast-3g' | 'unconditioned';

export interface NetworkProfile {
  name: NetworkProfileName;
  /** Synthetic per-request latency floor, in milliseconds. Zero for unconditioned. */
  latencyMs: number;
  /** Whether the profile makes matched requests fail outright. */
  offline: boolean;
  /** Human description, for traces and for the catalog record. */
  description: string;
}

export const NETWORK_PROFILES: readonly NetworkProfile[] = [
  {
    name: 'offline',
    latencyMs: 0,
    offline: true,
    description: 'Matches requests are aborted outright, simulating an unreachable network.',
  },
  {
    name: 'slow-3g',
    latencyMs: 400,
    offline: false,
    description: 'Per-request latency floor of 400 ms, modelling a weak mobile link.',
  },
  {
    name: 'fast-3g',
    latencyMs: 100,
    offline: false,
    description: 'Per-request latency floor of 100 ms, modelling a workable mobile link.',
  },
  {
    name: 'unconditioned',
    latencyMs: 0,
    offline: false,
    description: 'Pass-through control: requests continue untouched, proving the harness itself is inert.',
  },
];

/** Resolves a profile by name; loud on unknown names so a typo cannot silently drop the conditioning. */
export function networkProfile(name: string): NetworkProfile {
  const found = NETWORK_PROFILES.find((profile) => profile.name === name);
  if (found === undefined) {
    throw new Error(
      `unknown network profile "${name}"; available profiles: ${NETWORK_PROFILES.map((profile) => profile.name).join(', ')}`,
    );
  }
  return { ...found };
}

/** FNV-1a — the same stable hash used by the synthetic data factory, so evidence stays portable. */
function stableHash(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Deterministic identity of a profile: the same profile always produces the same thumbprint. */
export function profileThumbprint(profile: NetworkProfile): string {
  return stableHash(`network:${profile.name}:${String(profile.latencyMs)}:${String(profile.offline)}`).toString(16).padStart(8, '0');
}

/** A request may be conditioned only when it stays inside the QA Lab's own placeholder origin. */
export function conditioningMayTarget(expectedOrigin: string, requestUrl: string): boolean {
  return isPlaceholderOrigin(expectedOrigin) && sameOrigin(expectedOrigin, requestUrl);
}

/** Conditioning is only permitted when the whole run is calibrated to the placeholder origin. */
export function isNetworkConditioningAllowed(expectedOrigin: string): boolean {
  return isPlaceholderOrigin(expectedOrigin);
}

/** What a conditioning route actually applied — evidence records the mechanism, not the intent. */
export interface ConditioningReceipt {
  profileName: string;
  profileThumbprint: string;
  /** Requests routed through the conditioning handler. */
  applied: number;
  /** Total latency the handler actually waited, in milliseconds. */
  totalAppliedLatencyMs: number;
}

export interface NetworkConditioningHandle {
  receipt(): ConditioningReceipt;
}

/**
 * Installs a route that shapes matching requests according to the named profile, and refuses to do
 * so unless the calibrated origin is the placeholder. The per-request origin guard runs even when
 * the caller passed a broad glob: every request is re-checked inside the handler.
 */
export async function applyNetworkConditioning(
  page: Page,
  expectedOrigin: string,
  profileName: string,
  urlPattern: string,
): Promise<NetworkConditioningHandle> {
  const profile = networkProfile(profileName);
  if (!isNetworkConditioningAllowed(expectedOrigin)) {
    throw new Error(`network conditioning refused: ${expectedOrigin} is not the QA Lab placeholder origin`);
  }

  let applied = 0;
  let totalLatencyMs = 0;

  await page.route(urlPattern, async (route: Route, request) => {
    if (!conditioningMayTarget(expectedOrigin, request.url())) {
      await route.continue();
      return;
    }
    applied += 1;
    if (profile.offline) {
      await route.abort();
      return;
    }
    if (profile.latencyMs > 0) {
      const started = Date.now();
      await new Promise((resolve) => setTimeout(resolve, profile.latencyMs));
      totalLatencyMs += Date.now() - started;
    }
    await route.continue();
  });

  return {
    receipt: () => ({ profileName: profile.name, profileThumbprint: profileThumbprint(profile), applied, totalAppliedLatencyMs: totalLatencyMs }),
  };
}