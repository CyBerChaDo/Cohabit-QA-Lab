/**
 * Deterministic, descriptive fault injection, confined to the QA Lab's own harness.
 *
 * Future suites (network resilience, degradation behaviour) need a way to make a page misbehave on
 * purpose and to *prove* that the injected fault is what caused the observed effect. That mechanism
 * is infrastructure, so it lives in INFRA-017 with the same two-way discipline as health-probe.ts:
 * the recipes are namespaced and deterministic, and the confinement is enforced at the route
 * handler, per request, not assumed.
 *
 * THE CONFINEMENT GUARANTEE
 *
 * Injection is only legal against the repository's own placeholder origin. Two checks back the
 * claim that a fault can never reach a real environment:
 *
 *   - `applyFault` refuses to install a route at all unless the calibrated origin IS the
 *     placeholder (fail-closed at configuration time), and
 *   - every routed request is re-checked against that origin before any fault is applied, so even a
 *     deliberately broad pattern cannot touch a request aimed at a foreign host.
 *
 * Determinism matters for the same reason it matters everywhere in this project: a failure you
 * cannot reproduce is a failure you cannot investigate. A named recipe always describes the same
 * fault, and `recipeThumbprint` collapses it to a stable value that evidence can cite.
 */

import type { Page, Route } from '@playwright/test';
import { isPlaceholderOrigin, sameOrigin } from './origin.ts';

export type FaultKind = 'abort' | 'http-status' | 'inline-console-error';

export interface FaultRecipe {
  /** Stable, referenced name. Never changes meaning once a spec cites it. */
  name: string;
  kind: FaultKind;
  /** Human description, for traces and for the catalog record. */
  description: string;
}

export const FAULT_RECIPES: readonly FaultRecipe[] = [
  {
    name: 'abort',
    kind: 'abort',
    description: 'Aborts the matched request entirely, so the navigation or resource fails deterministically.',
  },
  {
    name: 'service-unavailable',
    kind: 'http-status',
    description: 'Answers the matched request with HTTP 503, describing an unavailable backend.',
  },
  {
    name: 'inline-console-error',
    kind: 'inline-console-error',
    description: 'Serves a script that emits a console error, so diagnostic and evidence capture can be exercised.',
  },
];

/** Resolves a recipe by name; loud on unknown names so a typo cannot silently inject the wrong fault. */
export function faultRecipe(name: string): FaultRecipe {
  const found = FAULT_RECIPES.find((recipe) => recipe.name === name);
  if (found === undefined) {
    throw new Error(
      `unknown fault recipe "${name}"; available recipes: ${FAULT_RECIPES.map((recipe) => recipe.name).join(', ')}`,
    );
  }
  return { ...found };
}

/** FNV-1a — the same stable hash used by the synthetic data factory, so evidence stays portable. */
function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Deterministic identity of a recipe: the same recipe always produces the same thumbprint. */
export function recipeThumbprint(recipe: FaultRecipe): string {
  return stableHash(`fault:${recipe.kind}:${recipe.name}`);
}

/** A request may carry a fault only when it stays inside the QA Lab's own placeholder origin. */
export function faultMayTarget(expectedOrigin: string, requestUrl: string): boolean {
  return isPlaceholderOrigin(expectedOrigin) && sameOrigin(expectedOrigin, requestUrl);
}

/** Injection is only permitted when the whole run is calibrated to the placeholder origin. */
export function isFaultInjectionAllowed(expectedOrigin: string): boolean {
  return isPlaceholderOrigin(expectedOrigin);
}

export interface AppliedFault {
  name: string;
  kind: FaultKind;
  thumbprint: string;
}

/**
 * Installs a route that applies the named fault to matching requests, and refuses to do so unless
 * the calibrated origin is the placeholder. The per-request origin guard runs even when the caller
 * passed a broad glob, so `applyFault(page, origin, 'abort', 'ALL')` still cannot reach a foreign
 * host — every request is re-checked inside the handler.
 */
export async function applyFault(
  page: Page,
  expectedOrigin: string,
  recipeName: string,
  urlPattern: string,
): Promise<AppliedFault> {
  const recipe = faultRecipe(recipeName);
  if (!isFaultInjectionAllowed(expectedOrigin)) {
    throw new Error(`fault injection refused: ${expectedOrigin} is not the QA Lab placeholder origin`);
  }
  await page.route(urlPattern, async (route: Route, request) => {
    if (!faultMayTarget(expectedOrigin, request.url())) {
      await route.continue();
      return;
    }
    switch (recipe.kind) {
      case 'abort':
        await route.abort();
        return;
      case 'http-status':
        await route.fulfill({ status: 503, contentType: 'text/plain; charset=utf-8', body: 'injected HTTP 503 by fault-injection' });
        return;
      case 'inline-console-error':
        await route.fulfill({
          status: 200,
          contentType: 'application/javascript; charset=utf-8',
          body: "console.error('injected console error by fault-injection');",
        });
        return;
    }
  });
  return { name: recipe.name, kind: recipe.kind, thumbprint: recipeThumbprint(recipe) };
}